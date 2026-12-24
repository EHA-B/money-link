import React, { useEffect, useState } from 'react';
import {
  ShieldCheck, HardDrive, Cloud, WifiOff, RefreshCw, Bell, FileClock, AlertTriangle
} from 'lucide-react';
import { EmptyState, MetaLabel, StatusBadge } from '../components/ui';
import { api } from '../services/api';
import { formatApiError } from '../lib/errorMessages';
import { formatDateTime } from '../lib/format';
import type {
  AppEdition, AppLocale, AuditLogDto, NotificationDto, ReconciliationReportDto, SyncConflictDto, SyncStatusDto
} from '../types/api';

export function SystemPage({
  locale,
  reconcile,
  syncStatus,
  onRefreshAll,
  onToast
}: {
  locale: AppLocale;
  reconcile: ReconciliationReportDto | null;
  syncStatus: SyncStatusDto | null;
  onRefreshAll: () => Promise<void>;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAr = locale === 'ar';
  const [audits, setAudits] = useState<AuditLogDto[]>([]);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflictDto[]>([]);
  const [backupPath, setBackupPath] = useState('D:\\backups\\teacher-money-snapshot.db');
  const [edition, setEdition] = useState<AppEdition>(syncStatus?.edition ?? 'OFFLINE');
  const [syncUrl, setSyncUrl] = useState(syncStatus?.syncApiUrl ?? '');
  const [tenantId, setTenantId] = useState(syncStatus?.tenantId ?? '');

  async function loadSystemData() {
    try {
      const [a, n, c] = await Promise.all([
        api.system.listAuditLogs({ pageSize: 25 }),
        api.system.listNotifications(false),
        api.sync.listConflicts(true)
      ]);
      setAudits(a.rows);
      setNotifications(n);
      setConflicts(c);
    } catch {
      /* role permissions may restrict audit logs */
    }
  }

  useEffect(() => {
    void loadSystemData();
  }, []);

  useEffect(() => {
    if (syncStatus) {
      setEdition(syncStatus.edition);
      setSyncUrl(syncStatus.syncApiUrl ?? '');
      setTenantId(syncStatus.tenantId ?? '');
    }
  }, [syncStatus]);

  async function handleRunReconcile() {
    try {
      await onRefreshAll();
      onToast(
        'success',
        isAr ? 'تم فحص المطابقة الأساسية لقاعدة البيانات' : 'Baseline integrity & reconciliation check completed'
      );
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleBackup(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.system.createBackup(backupPath);
      onToast(
        'success',
        isAr
          ? `تم إنشاء النسخة (${Math.round(res.sizeBytes / 1024)} KB) — الفحص: ${res.integrityCheck}`
          : `Backup created (${res.integrityCheck})`
      );
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleVerifyBackup() {
    try {
      const res = await api.system.verifyBackup(backupPath);
      onToast(
        res.valid ? 'success' : 'error',
        res.valid
          ? (isAr ? 'النسخة الاحتياطية سليمة' : 'Backup verified valid')
          : (isAr ? 'النسخة الاحتياطية تحتوي أخطاء' : 'Backup verification failed')
      );
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleUpdateEdition(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.sync.setEdition({
        edition,
        ...(syncUrl.trim() ? { syncApiUrl: syncUrl.trim() } : {}),
        ...(tenantId.trim() ? { tenantId: tenantId.trim() } : {})
      });
      await onRefreshAll();
      onToast('success', isAr ? `تم تحديث وضع النظام إلى ${edition}` : `Edition updated to ${edition}`);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-b pb-4"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <h1 className="text-[22px] font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>
          {isAr ? 'الأمان والمزامنة' : 'System & Sync'}
        </h1>
        <button type="button" onClick={handleRunReconcile} className="tm-btn-primary flex items-center gap-1.5">
          <RefreshCw className="h-4 w-4" />
          <span>{isAr ? 'فحص المطابقة' : 'Reconcile'}</span>
        </button>
      </div>

      {/* Top Row: Integrity + Backup + Sync Edition */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Integrity Sheet */}
        <div className="tm-sheet flex flex-col justify-between p-4">
          <div>
            <div className="flex items-center justify-between gap-2 border-b pb-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
              <h2 className="flex items-center gap-2 text-[14px] font-bold">
                <ShieldCheck className="h-4 w-4" style={{ color: 'var(--brand-ink)' }} />
                <span>{isAr ? 'سلامة القيود المحاسبية' : 'Financial Integrity'}</span>
              </h2>
              <StatusBadge
                label={!reconcile ? (isAr ? 'لم يُفحص' : 'Unchecked') : reconcile.healthy ? (isAr ? 'سليم مبدئياً' : 'Nominal') : (isAr ? 'يحتاج مراجعة' : 'Issues')}
                tone={!reconcile ? 'neutral' : reconcile.healthy ? 'success' : 'danger'}
              />
            </div>

            {reconcile ? (
              <div className="mt-3 divide-y text-[12px]" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="flex justify-between py-2">
                  <span style={{ color: 'var(--text-muted)' }}>SQLite PRAGMA</span>
                  <span className="tm-code font-bold">{reconcile.sqliteIntegrity}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span style={{ color: 'var(--text-muted)' }}>{isAr ? 'انتهاكات المفاتيح الأجنبية' : 'FK Violations'}</span>
                  <span className="tm-code font-bold">{reconcile.foreignKeyViolations}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span style={{ color: 'var(--text-muted)' }}>{isAr ? 'صناديق تمت مطابقتها' : 'Cashboxes Checked'}</span>
                  <span className="tm-code font-bold">{reconcile.cashboxes.length}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span style={{ color: 'var(--text-muted)' }}>{isAr ? 'حسابات شركاء مطابقة' : 'Partner Accounts'}</span>
                  <span className="tm-code font-bold">{reconcile.partners.length}</span>
                </div>
                <div className="flex justify-between py-2">
                  <span style={{ color: 'var(--text-muted)' }}>{isAr ? 'ملاحظات الحوالات' : 'Transfer Issues'}</span>
                  <span className="tm-code font-bold">{reconcile.transferIssues.length}</span>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {isAr ? 'لم يتم جلب تقرير المطابقة بعد.' : 'No reconciliation report loaded yet.'}
              </p>
            )}
          </div>

          <div
            className="mt-3 border-t pt-2.5 text-[12px]"
            style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
          >
            {isAr ? 'فحص أساسي فقط (راجع PDF للتفاصيل).' : 'Baseline check only (see audit PDF).'}
          </div>
        </div>

        {/* Backup Sheet */}
        <form onSubmit={handleBackup} className="tm-sheet flex flex-col justify-between p-4">
          <div>
            <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
              <h2 className="flex items-center gap-2 text-[14px] font-bold">
                <HardDrive className="h-4 w-4" style={{ color: 'var(--brand-ink)' }} />
                <span>{isAr ? 'النسخ الاحتياطي (SQLite)' : 'SQLite Backup'}</span>
              </h2>
              <MetaLabel label="VACUUM INTO" />
            </div>
            <label className="mt-3 block space-y-1 text-[12px]">
              <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                {isAr ? 'مسار الحفظ الكامل' : 'Destination Path'}
              </span>
              <input
                className="tm-input tm-code w-full text-[12px]"
                value={backupPath}
                onChange={(e) => setBackupPath(e.target.value)}
                required
              />
            </label>
            <div className="mt-2.5 flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--state-warning)' }}>
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{isAr ? 'مسار يدوي غير مقيّد في الخادم.' : 'Unconfined manual path.'}</span>
            </div>
          </div>
          <div className="mt-4 flex gap-2">
            <button type="submit" className="tm-btn-primary flex-1 text-[12px]">
              {isAr ? 'إنشاء نسخة الآن' : 'Create Backup'}
            </button>
            <button type="button" onClick={handleVerifyBackup} className="tm-btn-secondary flex-1 text-[12px]">
              {isAr ? 'فحص النسخة' : 'Verify'}
            </button>
          </div>
        </form>

        {/* Dual Edition Sync Sheet */}
        <form onSubmit={handleUpdateEdition} className="tm-sheet flex flex-col justify-between p-4">
          <div>
            <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
              <h2 className="flex items-center gap-2 text-[14px] font-bold">
                {edition === 'ONLINE_SYNC'
                  ? <Cloud className="h-4 w-4" style={{ color: 'var(--state-info)' }} />
                  : <WifiOff className="h-4 w-4" style={{ color: 'var(--state-success)' }} />}
                <span>{isAr ? 'وضع النسخة والمزامنة' : 'Sync Edition'}</span>
              </h2>
              <StatusBadge
                label={syncStatus?.edition ?? 'OFFLINE'}
                tone={syncStatus?.edition === 'ONLINE_SYNC' ? 'info' : 'neutral'}
              />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              {(['OFFLINE', 'ONLINE_SYNC'] as AppEdition[]).map((ed) => {
                const active = edition === ed;
                return (
                  <button
                    key={ed}
                    type="button"
                    onClick={() => setEdition(ed)}
                    className="border py-2 text-[12px] font-semibold transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--brand-soft)' : 'var(--bg-surface)',
                      borderColor: active ? 'var(--brand-fill)' : 'var(--border-control)',
                      color: active ? 'var(--brand-ink)' : 'var(--text-secondary)',
                      borderRadius: 'var(--radius-control)'
                    }}
                  >
                    {ed === 'OFFLINE' ? (isAr ? 'محلي OFFLINE' : 'Offline') : (isAr ? 'سحابي SYNC' : 'Online Sync')}
                  </button>
                );
              })}
            </div>

            {edition === 'ONLINE_SYNC' && (
              <div className="mt-2.5 space-y-2">
                <input
                  className="tm-input tm-code w-full text-[12px]"
                  placeholder="https://sync.example.com"
                  value={syncUrl}
                  onChange={(e) => setSyncUrl(e.target.value)}
                />
                <input
                  className="tm-input tm-code w-full text-[12px]"
                  placeholder="Tenant UUID"
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                />
                <p className="text-[12px]" style={{ color: 'var(--state-warning)' }}>
                  {isAr ? 'غير جاهز للإنتاج متعدد الفروع حالياً.' : 'Not production-ready yet.'}
                </p>
              </div>
            )}
          </div>

          <div className="mt-4 flex gap-2">
            <button type="submit" className="tm-btn-primary flex-1 text-[12px]">
              {isAr ? 'حفظ الوضع' : 'Save Mode'}
            </button>
            {syncStatus?.edition === 'ONLINE_SYNC' && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await api.sync.push();
                    onToast('success', isAr ? 'تمت محاولة رفع التعديلات' : 'Push triggered');
                  } catch (err) {
                    onToast('error', formatApiError(err, locale));
                  }
                }}
                className="tm-btn-secondary px-3 text-[12px]"
              >
                Push
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Sync Conflicts */}
      {conflicts.length > 0 && (
        <div
          className="tm-sheet p-4"
          style={{
            borderColor: 'var(--state-danger-border)',
            borderInlineStartWidth: '3px',
            borderInlineStartColor: 'var(--state-danger)'
          }}
        >
          <div className="flex items-center gap-2 text-[14px] font-bold" style={{ color: 'var(--state-danger)' }}>
            <AlertTriangle className="h-4 w-4" />
            <span>{isAr ? `تعارضات مزامنة مفتوحة (${conflicts.length})` : `Open Sync Conflicts (${conflicts.length})`}</span>
          </div>
          <div className="mt-2 divide-y text-[12px]" style={{ borderColor: 'var(--border-hairline)' }}>
            {conflicts.map((cf) => (
              <div key={cf.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="tm-code font-semibold">{cf.entityTable} · {cf.entityUuid}</span>
                <MetaLabel label={cf.resolutionStatus} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bottom Split: Audit Trail + Notifications */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="tm-sheet p-4 lg:col-span-8">
          <div className="mb-3 flex items-center justify-between border-b pb-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
            <h2 className="flex items-center gap-2 text-[14px] font-bold">
              <FileClock className="h-4 w-4" style={{ color: 'var(--brand-ink)' }} />
              <span>{isAr ? 'سجل التدقيق المالي (Audit Log)' : 'Audit Trail'}</span>
            </h2>
            <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {isAr ? `آخر ${audits.length} حدث` : `Latest ${audits.length}`}
            </span>
          </div>

          {audits.length === 0 ? (
            <EmptyState
              title={isAr ? 'لا توجد قيود تدقيق متاحة' : 'No audit logs available'}
              description={isAr ? 'قد يتطلب عرض سجل التدقيق صلاحية REPORT_VIEW.' : 'Viewing the audit trail may require REPORT_VIEW.'}
            />
          ) : (
            <div className="max-h-[400px] divide-y overflow-y-auto" style={{ borderColor: 'var(--border-hairline)' }}>
              {audits.map((log) => (
                <div key={log.id} className="py-3 text-[12px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <StatusBadge
                        label={log.action}
                        tone={log.action === 'CANCEL' || log.action === 'REVERSAL' ? 'danger' : 'info'}
                      />
                      <span className="tm-code font-bold">{log.tableName}#{log.recordId ?? '—'}</span>
                    </div>
                    <span style={{ color: 'var(--text-muted)' }}>{formatDateTime(log.createdAt, locale)}</span>
                  </div>
                  {(log.oldValues || log.newValues) && (
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {log.oldValues && (
                        <pre
                          className="tm-code whitespace-pre-wrap break-all border p-2 text-[11px]"
                          style={{
                            backgroundColor: 'var(--state-danger-bg)',
                            borderColor: 'var(--state-danger-border)',
                            borderRadius: 'var(--radius-control)',
                            color: 'var(--text-primary)'
                          }}
                        >
                          OLD: {JSON.stringify(log.oldValues)}
                        </pre>
                      )}
                      {log.newValues && (
                        <pre
                          className="tm-code whitespace-pre-wrap break-all border p-2 text-[11px]"
                          style={{
                            backgroundColor: 'var(--state-success-bg)',
                            borderColor: 'var(--state-success-border)',
                            borderRadius: 'var(--radius-control)',
                            color: 'var(--text-primary)'
                          }}
                        >
                          NEW: {JSON.stringify(log.newValues)}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="tm-sheet p-4 lg:col-span-4">
          <div className="mb-3 flex items-center justify-between border-b pb-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
            <h2 className="flex items-center gap-2 text-[14px] font-bold">
              <Bell className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
              <span>{isAr ? 'الإشعارات' : 'Notifications'}</span>
            </h2>
            <MetaLabel label={isAr ? `${notifications.filter((n) => !n.isRead).length} غير مقروء` : `${notifications.filter((n) => !n.isRead).length} unread`} />
          </div>

          {notifications.length === 0 ? (
            <EmptyState
              title={isAr ? 'لا توجد إشعارات حالياً' : 'No notifications'}
              description={isAr ? 'لا يرسل الخادم حالياً تنبيهات تلقائية عند تغيير حالات الحوالات.' : 'Backend does not yet emit automatic workflow notifications.'}
            />
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className="py-3 text-[12px]"
                  style={{
                    backgroundColor: n.isRead ? 'transparent' : 'var(--brand-soft)',
                    paddingInline: n.isRead ? '0' : '10px'
                  }}
                >
                  <div className="font-bold" style={{ color: 'var(--text-primary)' }}>{n.title}</div>
                  <p className="mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{n.message}</p>
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.system.markNotificationRead(n.id);
                        await loadSystemData();
                      }}
                      className="mt-1.5 text-[12px] font-semibold underline"
                      style={{ color: 'var(--brand-ink)' }}
                    >
                      {isAr ? 'تمييز كمقروء' : 'Mark read'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
