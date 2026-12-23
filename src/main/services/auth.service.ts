import type { Knex } from 'knex';
import { AppError } from '../../shared/errors';
import type { RoleDto, SessionDto, UserDto } from '../../shared/types/auth.types';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { hashPassword, verifyPassword } from '../auth/password';
import { SessionService } from '../auth/session.service';
import { withWriteTransaction } from '../db/dialect';
import { ReferenceRepository } from '../repositories/reference.repository';
import { UserRepository } from '../repositories/user.repository';
import { generateUuid } from '../utils/uuid';
import {
  assignRolesSchema,
  changePasswordSchema,
  createUserSchema,
  loginSchema,
  updateUserSchema
} from '../validators/auth.validator';

export class AuthService {
  constructor(
    private readonly db: Knex,
    private readonly userRepo: UserRepository,
    private readonly refRepo: ReferenceRepository,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService
  ) {}

  async login(input: unknown): Promise<SessionDto> {
    const parsed = loginSchema.parse(input);
    this.session.assertNotLocked(parsed.username);

    const rawUser = await this.userRepo.findRawByUsername(parsed.username);
    if (!rawUser) {
      this.session.recordFailedLogin(parsed.username);
      throw new AppError('INVALID_CREDENTIALS', 'Invalid username or password');
    }

    if (Number(rawUser.is_active) !== 1) {
      throw new AppError('ACCOUNT_INACTIVE', 'User account is deactivated');
    }

    const valid = await verifyPassword(parsed.password, rawUser.password_hash);
    if (!valid) {
      this.session.recordFailedLogin(parsed.username);
      throw new AppError('INVALID_CREDENTIALS', 'Invalid username or password');
    }

    this.session.clearFailedLogins(parsed.username);
    const userDto = await this.userRepo.hydrateUserDto(rawUser);
    const sessionDto = this.session.setCurrentUser(userDto);

    await this.audit.record(this.db, {
      userId: userDto.id,
      tableName: 'users',
      recordId: userDto.id,
      action: 'LOGIN',
      newValues: { username: userDto.username }
    });

    return sessionDto;
  }

  async logout(): Promise<{ loggedOut: true }> {
    const current = this.session.getCurrentUser();
    if (current) {
      await this.audit.record(this.db, {
        userId: current.id,
        tableName: 'users',
        recordId: current.id,
        action: 'LOGOUT'
      });
    }
    this.session.clearSession();
    return { loggedOut: true };
  }

  getCurrentSession(): SessionDto | null {
    return this.session.getSession();
  }

  async changePassword(input: unknown): Promise<{ changed: true }> {
    const current = this.session.requireCurrentUser();
    const parsed = changePasswordSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const rawUser = await this.userRepo.findRawById(current.id, trx);
      if (!rawUser) {
        throw new AppError('NOT_FOUND', 'User not found');
      }

      const valid = await verifyPassword(parsed.currentPassword, rawUser.password_hash);
      if (!valid) {
        throw new AppError('INVALID_CREDENTIALS', 'Current password is incorrect');
      }

      const newHash = await hashPassword(parsed.newPassword);
      await this.userRepo.updateUser(current.id, { password_hash: newHash }, trx);
      await this.audit.record(trx, {
        userId: current.id,
        tableName: 'users',
        recordId: current.id,
        action: 'CHANGE_PASSWORD'
      });

      return { changed: true as const };
    });
  }

  async createUser(input: unknown): Promise<UserDto> {
    const current = this.session.requireCurrentUser();
    this.authz.requirePermission(current, 'USER_MANAGE');
    const parsed = createUserSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const existing = await this.userRepo.findRawByUsername(parsed.username, trx);
      if (existing) {
        throw new AppError('DUPLICATE_ENTRY', 'Username already exists');
      }

      const uniqueRoleIds = [...new Set(parsed.roleIds)];
      const foundCount = await this.userRepo.countRolesByIds(uniqueRoleIds, trx);
      if (foundCount !== uniqueRoleIds.length) {
        throw new AppError('VALIDATION_ERROR', 'One or more role IDs are invalid');
      }

      const deviceId = await this.refRepo.getSetting('device_id', trx);
      const passwordHash = await hashPassword(parsed.password);
      const userId = await this.userRepo.insertUser(
        {
          uuid: generateUuid(),
          deviceId,
          username: parsed.username,
          passwordHash,
          fullName: parsed.fullName,
          phone: parsed.phone ?? null
        },
        trx
      );
      await this.userRepo.replaceUserRoles(userId, uniqueRoleIds, trx);

      const dto = await this.userRepo.getUserDtoById(userId, trx);
      if (!dto) throw new AppError('INTERNAL_ERROR', 'Failed to load created user');

      await this.audit.record(trx, {
        userId: current.id,
        tableName: 'users',
        recordId: userId,
        action: 'CREATE',
        newValues: dto
      });

      return dto;
    });
  }

  async updateUser(input: unknown): Promise<UserDto> {
    const current = this.session.requireCurrentUser();
    this.authz.requirePermission(current, 'USER_MANAGE');
    const parsed = updateUserSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const oldDto = await this.userRepo.getUserDtoById(parsed.userId, trx);
      if (!oldDto) {
        throw new AppError('NOT_FOUND', 'User not found');
      }

      await this.userRepo.updateUser(
        parsed.userId,
        {
          ...(parsed.fullName !== undefined ? { full_name: parsed.fullName } : {}),
          ...(parsed.phone !== undefined ? { phone: parsed.phone } : {}),
          ...(parsed.isActive !== undefined ? { is_active: parsed.isActive ? 1 : 0 } : {})
        },
        trx
      );

      const newDto = await this.userRepo.getUserDtoById(parsed.userId, trx);
      if (!newDto) throw new AppError('NOT_FOUND', 'User not found');

      await this.audit.record(trx, {
        userId: current.id,
        tableName: 'users',
        recordId: parsed.userId,
        action: 'UPDATE',
        oldValues: oldDto,
        newValues: newDto
      });

      this.session.updateCurrentUser(newDto);
      return newDto;
    });
  }

  async deactivateUser(userId: number): Promise<UserDto> {
    return this.updateUser({ userId, isActive: false });
  }

  async assignRoles(input: unknown): Promise<UserDto> {
    const current = this.session.requireCurrentUser();
    this.authz.requirePermission(current, 'USER_MANAGE');
    const parsed = assignRolesSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const oldDto = await this.userRepo.getUserDtoById(parsed.userId, trx);
      if (!oldDto) {
        throw new AppError('NOT_FOUND', 'User not found');
      }

      const uniqueRoleIds = [...new Set(parsed.roleIds)];
      const foundCount = await this.userRepo.countRolesByIds(uniqueRoleIds, trx);
      if (foundCount !== uniqueRoleIds.length) {
        throw new AppError('VALIDATION_ERROR', 'One or more role IDs are invalid');
      }

      await this.userRepo.replaceUserRoles(parsed.userId, uniqueRoleIds, trx);
      const newDto = await this.userRepo.getUserDtoById(parsed.userId, trx);
      if (!newDto) throw new AppError('NOT_FOUND', 'User not found');

      await this.audit.record(trx, {
        userId: current.id,
        tableName: 'users',
        recordId: parsed.userId,
        action: 'ASSIGN_ROLES',
        oldValues: { roles: oldDto.roles },
        newValues: { roles: newDto.roles }
      });

      this.session.updateCurrentUser(newDto);
      return newDto;
    });
  }

  async listUsers(): Promise<UserDto[]> {
    const current = this.session.requireCurrentUser();
    this.authz.requirePermission(current, 'USER_MANAGE');
    return this.userRepo.listUsers();
  }

  async listRoles(): Promise<RoleDto[]> {
    const current = this.session.requireCurrentUser();
    this.authz.requirePermission(current, 'USER_MANAGE');
    return this.userRepo.listRoles();
  }
}
