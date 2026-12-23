import { z } from 'zod';
import { positiveIntSchema } from './common.validator';

export const loginSchema = z.object({
  username: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(256)
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(8).max(256)
});

export const createUserSchema = z.object({
  username: z.string().trim().min(3).max(120).regex(/^[a-zA-Z0-9_.-]+$/),
  password: z.string().min(8).max(256),
  fullName: z.string().trim().min(2).max(200),
  phone: z.string().trim().max(50).nullable().optional(),
  roleIds: z.array(positiveIntSchema).min(1)
});

export const updateUserSchema = z.object({
  userId: positiveIntSchema,
  fullName: z.string().trim().min(2).max(200).optional(),
  phone: z.string().trim().max(50).nullable().optional(),
  isActive: z.boolean().optional()
});

export const assignRolesSchema = z.object({
  userId: positiveIntSchema,
  roleIds: z.array(positiveIntSchema).min(1)
});
