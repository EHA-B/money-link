import { AppError } from '../../shared/errors';
import type { UserDto } from '../../shared/types/auth.types';

export class AuthorizationService {
  hasPermission(user: UserDto, permissionCode: string): boolean {
    return user.permissions.includes(permissionCode);
  }

  requirePermission(user: UserDto, permissionCode: string): void {
    if (!this.hasPermission(user, permissionCode)) {
      throw new AppError(
        'UNAUTHORIZED',
        `Missing required permission: ${permissionCode}`,
        { requiredPermission: permissionCode }
      );
    }
  }

  requireAnyPermission(user: UserDto, permissionCodes: ReadonlyArray<string>): void {
    const allowed = permissionCodes.some((code) => user.permissions.includes(code));
    if (!allowed) {
      throw new AppError(
        'UNAUTHORIZED',
        'You do not have permission to perform this action',
        { requiredAnyOf: [...permissionCodes] }
      );
    }
  }
}
