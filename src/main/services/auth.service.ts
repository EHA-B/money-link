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

  private normalizeUsername(username: string): string {
    return username.trim().toLowerCase();
  }

  private async assertNotLockedPersistent(usernameKey: string): Promise<void> {
    const nowMs = Date.now();
    const row = await this.userRepo.getLoginAttempt(usernameKey);
    if (row?.locked_until) {
      const lockedMs = new Date(row.locked_until).getTime();
      if (Number.isFinite(lockedMs) && lockedMs > nowMs) {
        const retryAfterSeconds = Math.ceil((lockedMs - nowMs) / 1000);
        throw new AppError(
          'ACCOUNT_LOCKED',
          'Account temporarily locked due to too many failed login attempts',
          { retryAfterSeconds }
        );
      }
      await this.userRepo.clearLoginAttempt(usernameKey);
    }
  }

  private async recordFailedLoginPersistent(usernameKey: string): Promise<void> {
    await withWriteTransaction(this.db, async (trx) => {
      const nowMs = Date.now();
      const row = await this.userRepo.getLoginAttempt(usernameKey, trx);
      const isExpiredLock = row?.locked_until ? new Date(row.locked_until).getTime() <= nowMs : false;
      const baseAttempts = isExpiredLock ? 0 : (row?.failed_attempts ?? 0);
      const failedAttempts = baseAttempts + 1;
      const lockedUntil =
        failedAttempts >= this.session.maxAttempts
          ? new Date(nowMs + this.session.lockoutMs).toISOString()
          : null;
      await this.userRepo.upsertLoginAttempt(
        { usernameKey, failedAttempts, lockedUntil },
        trx
      );
    });
  }

  private async assertCanGrantRoles(
    current: UserDto,
    targetRoleIds: number[],
    trx: Knex.Transaction
  ): Promise<string[]> {
    const roleNames = await this.userRepo.getRoleNamesByIds(targetRoleIds, trx);
    const actingIsAdmin = current.roles.includes('ADMIN');
    if (roleNames.includes('ADMIN') && !actingIsAdmin) {
      throw new AppError('UNAUTHORIZED', 'Only ADMIN users can assign the ADMIN role');
    }
    if (!actingIsAdmin) {
      const requestedPerms = await this.userRepo.getPermissionCodesForRoles(targetRoleIds, trx);
      const actingPerms = new Set(current.permissions);
      const escalations = requestedPerms.filter((p) => !actingPerms.has(p));
      if (escalations.length > 0) {
        throw new AppError(
          'UNAUTHORIZED',
          `Cannot assign roles granting permissions you do not hold: ${escalations.join(', ')}`
        );
      }
    }
    return roleNames;
  }

  async login(input: unknown): Promise<SessionDto> {
    const parsed = loginSchema.parse(input);
    const usernameKey = this.normalizeUsername(parsed.username);

    await this.assertNotLockedPersistent(usernameKey);

    const rawUser = await this.userRepo.findRawByUsername(usernameKey);
    if (!rawUser) {
      await this.recordFailedLoginPersistent(usernameKey);
      throw new AppError('INVALID_CREDENTIALS', 'Invalid username or password');
    }

    if (Number(rawUser.is_active) !== 1) {
      throw new AppError('ACCOUNT_INACTIVE', 'User account is deactivated');
    }

    const valid = await verifyPassword(parsed.password, rawUser.password_hash);
    if (!valid) {
      await this.recordFailedLoginPersistent(usernameKey);
      throw new AppError('INVALID_CREDENTIALS', 'Invalid username or password');
    }

    await withWriteTransaction(this.db, async (trx) => {
      await this.userRepo.clearLoginAttempt(usernameKey, trx);
    });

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
      await this.userRepo.updateUser(
        current.id,
        { password_hash: newHash, must_change_password: 0 },
        trx
      );
      const updated = await this.userRepo.getUserDtoById(current.id, trx);
      if (updated) {
        this.session.updateCurrentUser(updated);
      }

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
      const usernameKey = this.normalizeUsername(parsed.username);
      const existing = await this.userRepo.findRawByUsername(usernameKey, trx);
      if (existing) {
        throw new AppError('DUPLICATE_ENTRY', 'Username already exists');
      }

      const uniqueRoleIds = [...new Set(parsed.roleIds)];
      const foundCount = await this.userRepo.countRolesByIds(uniqueRoleIds, trx);
      if (foundCount !== uniqueRoleIds.length) {
        throw new AppError('VALIDATION_ERROR', 'One or more role IDs are invalid');
      }

      // Prevent privilege escalation
      await this.assertCanGrantRoles(current, uniqueRoleIds, trx);

      const deviceId = await this.refRepo.getSetting('device_id', trx);
      const passwordHash = await hashPassword(parsed.password);
      const userId = await this.userRepo.insertUser(
        {
          uuid: generateUuid(),
          deviceId,
          username: usernameKey,
          passwordHash,
          fullName: parsed.fullName,
          phone: parsed.phone ?? null,
          mustChangePassword: false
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

      const targetIsAdmin = oldDto.roles.includes('ADMIN');
      if (targetIsAdmin && !current.roles.includes('ADMIN')) {
        throw new AppError('UNAUTHORIZED', 'Only ADMIN users can modify an ADMIN account');
      }

      if (parsed.isActive === false) {
        if (parsed.userId === current.id) {
          throw new AppError('VALIDATION_ERROR', 'You cannot deactivate your own active account');
        }
        if (targetIsAdmin) {
          const activeAdmins = await this.userRepo.countActiveAdmins(trx);
          if (activeAdmins <= 1) {
            throw new AppError('VALIDATION_ERROR', 'Cannot deactivate the last active ADMIN user');
          }
        }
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

      if (!newDto.isActive) {
        this.session.invalidateUser(parsed.userId);
      } else {
        this.session.updateCurrentUser(newDto);
      }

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

      const targetWasAdmin = oldDto.roles.includes('ADMIN');
      if (targetWasAdmin && !current.roles.includes('ADMIN')) {
        throw new AppError('UNAUTHORIZED', 'Only ADMIN users can modify roles of an ADMIN user');
      }

      const uniqueRoleIds = [...new Set(parsed.roleIds)];
      const foundCount = await this.userRepo.countRolesByIds(uniqueRoleIds, trx);
      if (foundCount !== uniqueRoleIds.length) {
        throw new AppError('VALIDATION_ERROR', 'One or more role IDs are invalid');
      }

      const newRoleNames = await this.assertCanGrantRoles(current, uniqueRoleIds, trx);

      // Protect against removing ADMIN from the last active administrator
      if (targetWasAdmin && oldDto.isActive && !newRoleNames.includes('ADMIN')) {
        const activeAdmins = await this.userRepo.countActiveAdmins(trx);
        if (activeAdmins <= 1) {
          throw new AppError('VALIDATION_ERROR', 'Cannot remove ADMIN role from the last active ADMIN user');
        }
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
