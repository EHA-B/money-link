import type { Knex } from 'knex';
import { stripSecretsForAudit } from '../utils/logger';

export interface RecordAuditInput {
  userId: number | null;
  tableName: string;
  recordId: number | null;
  action: string;
  oldValues?: unknown;
  newValues?: unknown;
}

/**
 * Immutable audit trail writer (Rule 33).
 * Always strips password hashes/secrets and masks national IDs before serialization.
 */
export class AuditService {
  async record(trx: Knex | Knex.Transaction, input: RecordAuditInput): Promise<number> {
    const oldClean = stripSecretsForAudit(input.oldValues);
    const newClean = stripSecretsForAudit(input.newValues);

    const payload = {
      user_id: input.userId,
      table_name: input.tableName,
      record_id: input.recordId,
      action: input.action,
      old_values: oldClean ? JSON.stringify(oldClean) : null,
      new_values: newClean ? JSON.stringify(newClean) : null,
      created_at: new Date().toISOString()
    };

    const inserted = await trx('audit_logs').insert(payload).returning('id');
    const first = inserted[0];
    if (typeof first === 'number') return first;
    if (typeof first === 'object' && first !== null && 'id' in first) {
      return Number((first as { id: number | string }).id);
    }
    return 0;
  }
}
