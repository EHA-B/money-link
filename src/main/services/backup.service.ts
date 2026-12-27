import crypto from 'node:crypto';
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
import { backupCreateSchema, backupRestoreSchema, backupVerifySchema } from '../validators/system.validator';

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

export interface BackupVerificationResult {
  valid: boolean;
  integrityCheck: string;
  foreignKeyViolations: number;
  missingTables: string[];
  sha256: string;
}

export interface BackupServiceOptions {
  dbFilePath?: string;
  backupDir?: string;
}

export interface RestoreBackupHooks {
  closeCurrentDb?: () => Promise<void>;
  reopenDb?: (dbFilePath: string) => Promise<void>;
}

/**
 * Hardened online-safe SQLite backup, read-only verification, and safe restore.
 * - Rejects UNC/network paths (\\host\share), null bytes, symlinks, and active DB / sidecar targets.
 * - Never deletes an existing backup before writing and verifying the new snapshot.
 * - Writes to a sibling `.tmp` file -> verifies strictly READONLY -> computes SHA-256 -> atomic rename.
 */
export class BackupService {
  private readonly dbFilePath?: string;
  private readonly backupDir?: string;

  constructor(
    private readonly db: Knex,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    options: BackupServiceOptions = {}
  ) {
    this.dbFilePath =
      options.dbFilePath && options.dbFilePath !== ':memory:'
        ? path.resolve(options.dbFilePath)
        : undefined;
    this.backupDir = options.backupDir ? path.resolve(options.backupDir) : undefined;
  }

  private assertSafePath(rawPath: string, opts?: { mustExist?: boolean; allowActiveDbCheck?: boolean }): string {
    if (!rawPath || rawPath.includes('\0')) {
      throw new AppError('VALIDATION_ERROR', 'Invalid backup file path');
    }
    const trimmed = rawPath.trim();
    // Block Windows UNC / network paths (NTLM credential leak risk) and device paths
    if (/^(\\\\|\/\/)/.test(trimmed)) {
      throw new AppError('VALIDATION_ERROR', 'Network/UNC paths are not permitted for backups');
    }

    const resolved = path.resolve(trimmed);

    // Reject symlinks on the target file itself if it already exists
    if (fs.existsSync(resolved)) {
      const lstat = fs.lstatSync(resolved);
      if (lstat.isSymbolicLink()) {
        throw new AppError('VALIDATION_ERROR', 'Symbolic links are not permitted for backup paths');
      }
      if (!lstat.isFile()) {
        throw new AppError('VALIDATION_ERROR', 'Backup path must point to a regular file');
      }
    } else if (opts?.mustExist) {
      throw new AppError('NOT_FOUND', 'Backup file not found');
    }

    // Reject symlinks in existing parent directory
    const parentDir = path.dirname(resolved);
    if (fs.existsSync(parentDir)) {
      const parentStat = fs.lstatSync(parentDir);
      if (parentStat.isSymbolicLink()) {
        throw new AppError('VALIDATION_ERROR', 'Backup directory must not be a symbolic link');
      }
    }

    // Block targeting active DB file or its WAL/SHM/journal sidecars
    if (opts?.allowActiveDbCheck !== false && this.dbFilePath) {
      const activeLower = this.dbFilePath.toLowerCase();
      const targetLower = resolved.toLowerCase();
      const forbidden = [
        activeLower,
        `${activeLower}-wal`,
        `${activeLower}-shm`,
        `${activeLower}-journal`
      ];
      if (forbidden.includes(targetLower)) {
        throw new AppError('VALIDATION_ERROR', 'Backup target cannot be the active database file or its sidecar files');
      }
    }

    return resolved;
  }

  private computeSha256(filePath: string): string {
    const hash = crypto.createHash('sha256');
    const data = fs.readFileSync(filePath);
    hash.update(data);
    return hash.digest('hex');
  }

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

    const resolvedTarget = this.assertSafePath(parsed.targetPath, { mustExist: false, allowActiveDbCheck: true });
    fs.mkdirSync(path.dirname(resolvedTarget), { recursive: true });

    const tmpTarget = `${resolvedTarget}.${process.pid}.${Date.now()}.tmp`;

    try {
      await this.db.raw('VACUUM INTO ?', [tmpTarget]);
      const verification = await this.inspectBackupFile(tmpTarget);
      if (!verification.valid) {
        throw new AppError(
          'INTERNAL_ERROR',
          'Backup snapshot failed integrity verification; original file was preserved',
          {
            integrityCheck: verification.integrityCheck,
            foreignKeyViolations: verification.foreignKeyViolations,
            missingTables: verification.missingTables
          }
        );
      }

      const stats = fs.statSync(tmpTarget);
      // Atomic replace after verification passes
      fs.renameSync(tmpTarget, resolvedTarget);

      await this.audit.record(this.db, {
        userId: user.id,
        tableName: 'backups',
        recordId: null,
        action: 'CREATE_BACKUP',
        newValues: {
          backupPath: path.basename(resolvedTarget),
          sizeBytes: stats.size,
          integrityCheck: verification.integrityCheck,
          sha256: verification.sha256
        }
      });

      return {
        backupPath: resolvedTarget,
        sizeBytes: stats.size,
        createdAt: new Date().toISOString(),
        integrityCheck: verification.integrityCheck,
        sha256: verification.sha256
      };
    } catch (err) {
      if (fs.existsSync(tmpTarget)) {
        try {
          fs.unlinkSync(tmpTarget);
        } catch {
          // ignore cleanup failure
        }
      }
      throw err;
    }
  }

  async verifyBackup(input: unknown): Promise<BackupVerificationResult> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['BACKUP_MANAGE', 'SETTINGS_MANAGE']);
    const parsed = backupVerifySchema.parse(input);
    const resolvedPath = this.assertSafePath(parsed.backupPath, { mustExist: true, allowActiveDbCheck: false });

    return this.inspectBackupFile(resolvedPath);
  }

  /**
   * Restores a verified SQLite backup safely:
   * 1. Validates path safety and verifies the candidate backup strictly READONLY.
   * 2. Creates a pre-restore safety snapshot of the active database.
   * 3. Closes active DB (via hook when provided), replaces DB file atomically, clears stale -wal/-shm.
   * 4. Verifies the restored file read-only; rolls back to safety snapshot on failure.
   * 5. Reopens active DB (via hook when provided).
   */
  async restoreBackup(
    input: unknown,
    hooks?: RestoreBackupHooks
  ): Promise<{ restoredFrom: string; safetyBackupPath: string; sha256: string; restoredAt: string }> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['BACKUP_MANAGE', 'SETTINGS_MANAGE']);
    const parsed = backupRestoreSchema.parse(input);

    if (!isSqlite(this.db)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Local file restore applies to SQLite only; use pg_restore for PostgreSQL'
      );
    }
    if (!this.dbFilePath) {
      throw new AppError('VALIDATION_ERROR', 'Restore requires a file-based SQLite database');
    }

    const candidatePath = this.assertSafePath(parsed.backupPath, { mustExist: true, allowActiveDbCheck: true });
    const verification = await this.inspectBackupFile(candidatePath);
    if (!verification.valid) {
      throw new AppError('VALIDATION_ERROR', 'Candidate backup failed integrity verification', {
        integrityCheck: verification.integrityCheck,
        foreignKeyViolations: verification.foreignKeyViolations,
        missingTables: verification.missingTables
      });
    }

    const safetyDir = this.backupDir ?? path.dirname(this.dbFilePath);
    fs.mkdirSync(safetyDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safetyBackupPath = path.join(safetyDir, `pre-restore-${stamp}.db`);
    await this.db.raw('VACUUM INTO ?', [safetyBackupPath]);

    await this.audit.record(this.db, {
      userId: user.id,
      tableName: 'backups',
      recordId: null,
      action: 'RESTORE_BACKUP_INITIATED',
      newValues: {
        backupFile: path.basename(candidatePath),
        safetyBackupFile: path.basename(safetyBackupPath),
        sha256: verification.sha256
      }
    });

    const stagingPath = `${this.dbFilePath}.restore.${Date.now()}.tmp`;
    fs.copyFileSync(candidatePath, stagingPath);

    try {
      if (hooks?.closeCurrentDb) {
        await hooks.closeCurrentDb();
      } else {
        await this.db.destroy();
      }

      // Remove stale WAL/SHM sidecars before swapping
      for (const suffix of ['-wal', '-shm', '-journal']) {
        const sidecar = `${this.dbFilePath}${suffix}`;
        if (fs.existsSync(sidecar)) {
          fs.unlinkSync(sidecar);
        }
      }

      fs.renameSync(stagingPath, this.dbFilePath);

      const postCheck = await this.inspectBackupFile(this.dbFilePath);
      if (!postCheck.valid) {
        // Roll back to safety snapshot and recover live DB connection
        fs.copyFileSync(safetyBackupPath, this.dbFilePath);
        if (hooks?.reopenDb) {
          await hooks.reopenDb(this.dbFilePath);
        }
        throw new AppError('INTERNAL_ERROR', 'Restored database failed verification; rolled back to safety backup');
      }

      if (hooks?.reopenDb) {
        await hooks.reopenDb(this.dbFilePath);
      }

      return {
        restoredFrom: candidatePath,
        safetyBackupPath,
        sha256: verification.sha256,
        restoredAt: new Date().toISOString()
      };
    } catch (err) {
      if (fs.existsSync(stagingPath)) {
        try {
          fs.unlinkSync(stagingPath);
        } catch {
          // ignore
        }
      }
      throw err;
    }
  }

  private async inspectBackupFile(filePath: string): Promise<BackupVerificationResult> {
    const tempKnex = createSqliteKnex(filePath, { readonly: true });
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

      const sha256 = this.computeSha256(filePath);
      return {
        valid: integrityCheck === 'ok' && foreignKeyViolations === 0 && missingTables.length === 0,
        integrityCheck,
        foreignKeyViolations,
        missingTables,
        sha256
      };
    } finally {
      await tempKnex.destroy();
    }
  }
}
