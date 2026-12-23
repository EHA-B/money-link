import type { Knex } from 'knex';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../../shared/errors';
import type { BackupResultDto } from '../../shared/types/domain.types';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { SessionService } from '../auth/session.service';
import { isSqlite } from '../db/dialect';
import { createSqliteKnex } from '../db/knex';
import { backupCreateSchema, backupVerifySchema } from '../validators/system.validator';

const REQUIRED_CORE_TABLES = [
  'users',
  'transfers',
  'transfer_deliveries',
  'cashboxes',
  'cashbox_transactions',
  'partner_accounts',
  'partner_account_transactions',
  'audit_logs'
];

/**
 * Online-safe SQLite backup & restore verification (Rules 42 & 43).
 * Uses SQLite `VACUUM INTO` so snapshots remain consistent even under WAL mode.
 */
export class BackupService {
  constructor(
    private readonly db: Knex,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService
  ) {}

  async createBackup(input: unknown): Promise<BackupResultDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['BACKUP_MANAGE', 'SETTINGS_MANAGE']);
    const parsed = backupCreateSchema.parse(input);

    if (!isSqlite(this.db)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Local VACUUM INTO backup applies to SQLite only; use pg_dump for server PostgreSQL backups'
      );
    }

    const resolvedTarget = path.resolve(parsed.targetPath);
    fs.mkdirSync(path.dirname(resolvedTarget), { recursive: true });
    if (fs.existsSync(resolvedTarget)) {
      fs.unlinkSync(resolvedTarget);
    }

    await this.db.raw('VACUUM INTO ?', [resolvedTarget]);
    const verification = await this.inspectBackupFile(resolvedTarget);
    const stats = fs.statSync(resolvedTarget);

    await this.audit.record(this.db, {
      userId: user.id,
      tableName: 'backups',
      recordId: null,
      action: 'CREATE_BACKUP',
      newValues: {
        backupPath: path.basename(resolvedTarget),
        sizeBytes: stats.size,
        integrityCheck: verification.integrityCheck
      }
    });

    return {
      backupPath: resolvedTarget,
      sizeBytes: stats.size,
      createdAt: new Date().toISOString(),
      integrityCheck: verification.integrityCheck
    };
  }

  async verifyBackup(input: unknown): Promise<{
    valid: boolean;
    integrityCheck: string;
    foreignKeyViolations: number;
    missingTables: string[];
  }> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['BACKUP_MANAGE', 'SETTINGS_MANAGE']);
    const parsed = backupVerifySchema.parse(input);
    const resolvedPath = path.resolve(parsed.backupPath);

    if (!fs.existsSync(resolvedPath)) {
      throw new AppError('NOT_FOUND', 'Backup file not found');
    }

    return this.inspectBackupFile(resolvedPath);
  }

  private async inspectBackupFile(filePath: string): Promise<{
    valid: boolean;
    integrityCheck: string;
    foreignKeyViolations: number;
    missingTables: string[];
  }> {
    const tempKnex = createSqliteKnex(filePath);
    try {
      const intRes = await tempKnex.raw('PRAGMA integrity_check;');
      const intRow = Array.isArray(intRes) ? intRes[0] : intRes?.rows?.[0];
      const integrityCheck = String(intRow?.integrity_check ?? 'unknown');

      const fkRes = await tempKnex.raw('PRAGMA foreign_key_check;');
      const fkRows = Array.isArray(fkRes) ? fkRes : (fkRes?.rows ?? []);
      const foreignKeyViolations = fkRows.length;

      const missingTables: string[] = [];
      for (const table of REQUIRED_CORE_TABLES) {
        const exists = await tempKnex.schema.hasTable(table);
        if (!exists) missingTables.push(table);
      }

      return {
        valid: integrityCheck === 'ok' && foreignKeyViolations === 0 && missingTables.length === 0,
        integrityCheck,
        foreignKeyViolations,
        missingTables
      };
    } finally {
      await tempKnex.destroy();
    }
  }
}
