import type { Knex } from 'knex';
import { ReferenceRepository } from '../../repositories/reference.repository';
import { SyncRepository } from '../../repositories/sync.repository';
import { generateUuid } from '../../utils/uuid';

export interface OutboxEnqueueInput {
  entityTable: string;
  entityUuid: string;
  operation: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
}

/**
 * Transactional Outbox writer (never performs network I/O inside a DB transaction — Rule 30).
 */
export class SyncOutboxService {
  constructor(
    private readonly syncRepo: SyncRepository,
    private readonly refRepo: ReferenceRepository
  ) {}

  async enqueue(trx: Knex.Transaction, input: OutboxEnqueueInput): Promise<boolean> {
    const enabled = await this.refRepo.getSetting('sync_outbox_enabled', trx);
    if (enabled !== 'true') {
      return false;
    }

    const outboxUuid = generateUuid();
    await this.syncRepo.insertOutbox(
      {
        uuid: outboxUuid,
        entityTable: input.entityTable,
        entityUuid: input.entityUuid,
        operation: input.operation,
        payload: input.payload,
        idempotencyKey: input.idempotencyKey ?? `${input.entityTable}:${input.entityUuid}:${input.operation}:${outboxUuid}`
      },
      trx
    );
    return true;
  }
}
