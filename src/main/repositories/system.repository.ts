import type { Knex } from 'knex';
import type { AuditLogDto, NotificationDto } from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { extractInsertId, paginateQuery, type DbOrTrx } from './base.repository';

interface NotificationRow {
  id: number;
  user_id: number;
  title: string;
  message: string;
  notification_type: string | null;
  transfer_id: number | null;
  shipment_id: number | null;
  is_read: number;
  created_at: string;
}

interface AuditRow {
  id: number;
  user_id: number | null;
  username?: string | null;
  user_full_name?: string | null;
  table_name: string;
  record_id: number | null;
  action: string;
  old_values: string | null;
  new_values: string | null;
  created_at: string;
}

const mapNotification = (r: NotificationRow): NotificationDto => ({
  id: r.id,
  userId: r.user_id,
  title: r.title,
  message: r.message,
  notificationType: r.notification_type,
  transferId: r.transfer_id,
  shipmentId: r.shipment_id,
  isRead: Number(r.is_read) === 1,
  createdAt: String(r.created_at)
});

const safeParseJson = (raw: string | null): Record<string, unknown> | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
};

const mapAudit = (r: AuditRow): AuditLogDto => ({
  id: r.id,
  userId: r.user_id,
  username: r.username ?? null,
  userFullName: r.user_full_name ?? null,
  tableName: r.table_name,
  recordId: r.record_id,
  action: r.action,
  oldValues: safeParseJson(r.old_values),
  newValues: safeParseJson(r.new_values),
  createdAt: String(r.created_at)
});

export class NotificationRepository {
  constructor(private readonly db: Knex) {}

  private conn(trx?: DbOrTrx): DbOrTrx {
    return trx ?? this.db;
  }

  async insert(
    data: {
      userId: number;
      title: string;
      message: string;
      notificationType?: string | null;
      transferId?: number | null;
      shipmentId?: number | null;
    },
    trx?: DbOrTrx
  ): Promise<number> {
    const res = await this.conn(trx)('notifications')
      .insert({
        user_id: data.userId,
        title: data.title,
        message: data.message,
        notification_type: data.notificationType ?? null,
        transfer_id: data.transferId ?? null,
        shipment_id: data.shipmentId ?? null,
        is_read: 0,
        created_at: new Date().toISOString()
      })
      .returning('id');
    return extractInsertId(res);
  }

  async listForUser(userId: number, unreadOnly = false, trx?: DbOrTrx): Promise<NotificationDto[]> {
    const q = this.conn(trx)<NotificationRow>('notifications')
      .where({ user_id: userId })
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc');
    if (unreadOnly) q.where({ is_read: 0 });
    return (await q).map(mapNotification);
  }

  async markRead(notificationId: number, userId: number, trx?: DbOrTrx): Promise<number> {
    return this.conn(trx)('notifications')
      .where({ id: notificationId, user_id: userId })
      .update({ is_read: 1 });
  }
}

export class AuditRepository {
  constructor(private readonly db: Knex) {}

  private conn(trx?: DbOrTrx): DbOrTrx {
    return trx ?? this.db;
  }

  async list(
    filters: { tableName?: string; recordId?: number; userId?: number; action?: string; page: number; pageSize: number },
    trx?: DbOrTrx
  ): Promise<PaginatedResult<AuditLogDto>> {
    const q = this.conn(trx)('audit_logs')
      .leftJoin('users', 'audit_logs.user_id', 'users.id')
      .select(
        'audit_logs.*',
        'users.username as username',
        'users.full_name as user_full_name'
      )
      .orderBy('audit_logs.created_at', 'desc')
      .orderBy('audit_logs.id', 'desc');
    if (filters.tableName) q.where('audit_logs.table_name', filters.tableName);
    if (filters.recordId) q.where('audit_logs.record_id', filters.recordId);
    if (filters.userId) q.where('audit_logs.user_id', filters.userId);
    if (filters.action) q.where('audit_logs.action', filters.action);
    return paginateQuery<AuditRow, AuditLogDto>(q, filters.page, filters.pageSize, mapAudit);
  }
}
