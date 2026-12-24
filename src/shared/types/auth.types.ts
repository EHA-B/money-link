export interface PermissionDto {
  id: number;
  code: string;
  name: string;
  description: string | null;
}

export interface RoleDto {
  id: number;
  name: string;
  description: string | null;
  createdAt: string;
  permissions?: PermissionDto[];
}

export interface UserDto {
  id: number;
  uuid: string | null;
  username: string;
  fullName: string;
  phone: string | null;
  isActive: boolean;
  mustChangePassword?: boolean;
  createdAt: string;
  updatedAt: string;
  roles: string[];
  permissions: string[];
}

export interface SessionDto {
  user: UserDto;
  authenticatedAt: string;
}

export interface LoginInput {
  username: string;
  password: string;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

export interface CreateUserInput {
  username: string;
  password: string;
  fullName: string;
  phone?: string | null;
  roleIds: number[];
}

export interface UpdateUserInput {
  userId: number;
  fullName?: string;
  phone?: string | null;
  isActive?: boolean;
}

export interface AssignRolesInput {
  userId: number;
  roleIds: number[];
}
