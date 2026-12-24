import { z } from 'zod';
import { paginationSchema, positiveIntSchema } from './common.validator';

export const backupCreateSchema = z.object({
  targetPath: z.string().trim().min(1).max(500)
});

export const backupVerifySchema = z.object({
  backupPath: z.string().trim().min(1).max(500)
});

export const backupRestoreSchema = z.object({
  backupPath: z.string().trim().min(1).max(500)
});

export const auditListSchema = paginationSchema.extend({
  tableName: z.string().trim().max(100).optional(),
  recordId: positiveIntSchema.optional(),
  userId: positiveIntSchema.optional(),
  action: z.string().trim().max(60).optional()
});

export const setEditionSchema = z.object({
  edition: z.enum(['OFFLINE', 'ONLINE_SYNC']),
  syncApiUrl: z.string().trim().url().optional(),
  tenantId: z.string().trim().min(1).max(64).optional()
});

export const resolveConflictSchema = z.object({
  conflictId: positiveIntSchema,
  resolution: z.enum(['RESOLVED_LOCAL', 'RESOLVED_SERVER', 'DISMISSED'])
});
