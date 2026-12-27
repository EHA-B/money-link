import type { Knex } from 'knex';
import type { PermissionDto, RoleDto, UserDto } from '../../shared/types/auth.types';
import { extractInsertId, type DbOrTrx } from './base.repository';

export interface UserRow {
  id: number;
  uuid: string | null;
  username: string;
  password_hash: string;
  full_name: string;
  phone: string | null;
  is_active: number;
  must_change_password?: number;
  created_at: string;
  updated_at: string;
}

interface RoleRow {
  id: number;
  name: string;
  description: string | null;
  created_at: string;
}

interface PermissionRow {
  id: number;
  code: string;
  name: string;
  description: string | null;
}

export interface LoginAttemptRow {
  username_key: string;
  failed_attempts: number;
  locked_until: string | null;
  updated_at: string;
}

export class UserRepository {
  constructor(private readonly db: Knex) {}

  private conn(trx?: DbOrTrx): DbOrTrx {
    return trx ?? this.db;
  }

  async findRawByUsername(username: string, trx?: DbOrTrx): Promise<UserRow | undefined> {
    const normalized = username.trim().toLowerCase();
    return this.conn(trx)<UserRow>('users')
      .whereRaw('LOWER(TRIM(username)) = ?', [normalized])
      .first();
  }

  async findRawById(id: number, trx?: DbOrTrx): Promise<UserRow | undefined> {
    return this.conn(trx)<UserRow>('users').where({ id }).first();
  }

  async getUserDtoById(id: number, trx?: DbOrTrx): Promise<UserDto | null> {
    const row = await this.findRawById(id, trx);
    if (!row) return null;
    return this.hydrateUserDto(row, trx);
  }

  async hydrateUserDto(row: UserRow, trx?: DbOrTrx): Promise<UserDto> {
    const conn = this.conn(trx);
    const roleRows = await conn<RoleRow>('roles')
      .join('user_roles', 'roles.id', 'user_roles.role_id')
      .where('user_roles.user_id', row.id)
      .select('roles.id', 'roles.name');

    const roleIds = roleRows.map((r) => r.id);
    const permRows = roleIds.length > 0
      ? await conn<PermissionRow>('permissions')
          .join('role_permissions', 'permissions.id', 'role_permissions.permission_id')
          .whereIn('role_permissions.role_id', roleIds)
          .distinct('permissions.code')
          .select('permissions.code')
      : [];

    // password_hash is NEVER exposed in DTOs
    return {
      id: row.id,
      uuid: row.uuid,
      username: row.username,
      fullName: row.full_name,
      phone: row.phone,
      isActive: Number(row.is_active) === 1,
      mustChangePassword: Number(row.must_change_password ?? 0) === 1,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      roles: roleRows.map((r) => r.name),
      permissions: permRows.map((p) => p.code)
    };
  }

  async listUsers(trx?: DbOrTrx): Promise<UserDto[]> {
    const rows = await this.conn(trx)<UserRow>('users').orderBy('id', 'asc');
    return Promise.all(rows.map((r) => this.hydrateUserDto(r, trx)));
  }

  async listRoles(trx?: DbOrTrx): Promise<RoleDto[]> {
    const conn = this.conn(trx);
    const roles = await conn<RoleRow>('roles').orderBy('id', 'asc');
    const result: RoleDto[] = [];
    for (const r of roles) {
      const perms = await conn<PermissionRow>('permissions')
        .join('role_permissions', 'permissions.id', 'role_permissions.permission_id')
        .where('role_permissions.role_id', r.id)
        .select('permissions.id', 'permissions.code', 'permissions.name', 'permissions.description')
        .orderBy('permissions.code', 'asc');
      result.push({
        id: r.id,
        name: r.name,
        description: r.description,
        createdAt: String(r.created_at),
        permissions: perms as PermissionDto[]
      });
    }
    return result;
  }

  async getRoleNamesByIds(roleIds: number[], trx?: DbOrTrx): Promise<string[]> {
    if (roleIds.length === 0) return [];
    const rows = await this.conn(trx)<RoleRow>('roles').whereIn('id', roleIds).select('name');
    return rows.map((r) => r.name);
  }

  async getPermissionCodesForRoles(roleIds: number[], trx?: DbOrTrx): Promise<string[]> {
    if (roleIds.length === 0) return [];
    const rows = await this.conn(trx)<PermissionRow>('permissions')
      .join('role_permissions', 'permissions.id', 'role_permissions.permission_id')
      .whereIn('role_permissions.role_id', roleIds)
      .distinct('permissions.code')
      .select('permissions.code');
    return rows.map((r) => r.code);
  }

  async listActiveUserIdsByPermissions(permissionCodes: string[], trx?: DbOrTrx): Promise<number[]> {
    if (permissionCodes.length === 0) return [];
    const conn = this.conn(trx);
    const rows = await conn('users')
      .join('user_roles', 'users.id', 'user_roles.user_id')
      .join('roles', 'user_roles.role_id', 'roles.id')
      .leftJoin('role_permissions', 'roles.id', 'role_permissions.role_id')
      .leftJoin('permissions', 'role_permissions.permission_id', 'permissions.id')
      .where('users.is_active', 1)
      .andWhere((qb) => {
        qb.where('roles.name', 'ADMIN').orWhereIn('permissions.code', permissionCodes);
      })
      .distinct('users.id')
      .select<{ id: number }[]>('users.id');
    return rows.map((r) => Number(r.id));
  }

  async countActiveAdmins(trx?: DbOrTrx): Promise<number> {
    const row = await this.conn(trx)('users')
      .join('user_roles', 'users.id', 'user_roles.user_id')
      .join('roles', 'user_roles.role_id', 'roles.id')
      .where('users.is_active', 1)
      .andWhere('roles.name', 'ADMIN')
      .countDistinct<{ cnt: string | number }>('users.id as cnt')
      .first();
    return Number(row?.cnt ?? 0);
  }

  async countRolesByIds(roleIds: number[], trx?: DbOrTrx): Promise<number> {
    const row = await this.conn(trx)('roles')
      .whereIn('id', roleIds)
      .count<{ cnt: string | number }>('* as cnt')
      .first();
    return Number(row?.cnt ?? 0);
  }

  async insertUser(
    data: {
      uuid: string;
      deviceId: string | null;
      username: string;
      passwordHash: string;
      fullName: string;
      phone: string | null;
      mustChangePassword?: boolean;
    },
    trx?: DbOrTrx
  ): Promise<number> {
    const nowIso = new Date().toISOString();
    const res = await this.conn(trx)('users')
      .insert({
        uuid: data.uuid,
        device_id: data.deviceId,
        username: data.username.trim().toLowerCase(),
        password_hash: data.passwordHash,
        full_name: data.fullName,
        phone: data.phone,
        is_active: 1,
        must_change_password: data.mustChangePassword ? 1 : 0,
        sync_version: 1,
        created_at: nowIso,
        updated_at: nowIso
      })
      .returning('id');
    return extractInsertId(res);
  }

  async updateUser(
    id: number,
    patch: {
      full_name?: string;
      phone?: string | null;
      is_active?: number;
      password_hash?: string;
      must_change_password?: number;
    },
    trx?: DbOrTrx
  ): Promise<void> {
    await this.conn(trx)('users')
      .where({ id })
      .update({
        ...patch,
        updated_at: new Date().toISOString()
      });
  }

  async replaceUserRoles(userId: number, roleIds: number[], trx?: DbOrTrx): Promise<void> {
    const conn = this.conn(trx);
    await conn('user_roles').where({ user_id: userId }).delete();
    for (const roleId of [...new Set(roleIds)]) {
      await conn('user_roles').insert({ user_id: userId, role_id: roleId });
    }
  }

  // DB-persisted login attempt lockout
  async getLoginAttempt(usernameKey: string, trx?: DbOrTrx): Promise<LoginAttemptRow | undefined> {
    return this.conn(trx)<LoginAttemptRow>('login_attempts')
      .where({ username_key: usernameKey })
      .first();
  }

  async upsertLoginAttempt(
    data: { usernameKey: string; failedAttempts: number; lockedUntil: string | null },
    trx?: DbOrTrx
  ): Promise<void> {
    const nowIso = new Date().toISOString();
    await this.conn(trx)('login_attempts')
      .insert({
        username_key: data.usernameKey,
        failed_attempts: data.failedAttempts,
        locked_until: data.lockedUntil,
        updated_at: nowIso
      })
      .onConflict('username_key')
      .merge({
        failed_attempts: data.failedAttempts,
        locked_until: data.lockedUntil,
        updated_at: nowIso
      });
  }

  async clearLoginAttempt(usernameKey: string, trx?: DbOrTrx): Promise<void> {
    await this.conn(trx)('login_attempts').where({ username_key: usernameKey }).delete();
  }
}
