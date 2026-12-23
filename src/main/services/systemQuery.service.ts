import type { AuditLogDto, NotificationDto } from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { AuthorizationService } from '../auth/authorization.service';
import { SessionService } from '../auth/session.service';
import { AuditRepository, NotificationRepository } from '../repositories/system.repository';
import { auditListSchema } from '../validators/system.validator';

export class SystemQueryService {
  constructor(
    private readonly auditRepo: AuditRepository,
    private readonly notificationRepo: NotificationRepository,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService
  ) {}

  async listAuditLogs(input: unknown): Promise<PaginatedResult<AuditLogDto>> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['AUDIT_VIEW', 'REPORT_VIEW', 'SETTINGS_MANAGE']);
    const parsed = auditListSchema.parse(input ?? {});
    return this.auditRepo.list(parsed);
  }

  async listMyNotifications(unreadOnly = false): Promise<NotificationDto[]> {
    const user = this.session.requireCurrentUser();
    return this.notificationRepo.listForUser(user.id, unreadOnly);
  }

  async markNotificationRead(notificationId: number): Promise<{ updated: boolean }> {
    const user = this.session.requireCurrentUser();
    const count = await this.notificationRepo.markRead(notificationId, user.id);
    return { updated: count > 0 };
  }
}
