import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck, HardDrive, Cloud, WifiOff, RefreshCw, Bell, FileClock, AlertTriangle,
  Upload, Download, RotateCcw, ChevronLeft, ChevronRight
} from 'lucide-react';
import { EmptyState, MetaLabel, Modal, StatusBadge } from '../components/ui';
import { api, isElectronBridge } from '../services/api';
import { formatApiError } from '../lib/errorMessages';
import { formatDateTime } from '../lib/format';
import type {
  AppEdition, AppLocale, AuditLogDto, BackupResultDto, BackupVerificationResultDto,
  NotificationDto, ReconciliationReportDto, SyncConflictDto, SyncStatusDto, UserDto
} from '../types/api';

const AUDIT_PAGE_SIZE = 20;

export function SystemPage({
  locale,
  user,
  reconcile,
  syncStatus,
  onRefreshAll,
  onDatabaseRestored,
  onToast
}: {
  locale: AppLocale;
  user: UserDto;
  reconcile: ReconciliationReportDto | null;
  syncStatus: SyncStatusDto | null;
  onRefreshAll: () => Promise<void>;
  onDatabaseRestored: () => void;
  onToast: (tone: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAr = locale === 'ar';
  const liveBridge = isElectronBridge();
  const perms = useMemo(() => new Set(user.permissions ?? []), [user.permissions]);
  const isAdmin = user.roles.includes('ADMIN');
  const canAudit = isAdmin || perms.has('AUDIT_VIEW');
  const canBackup = isAdmin || perms.has('BACKUP_MANAGE') || perms.has('SETTINGS_MANAGE');
  const canSync = isAdmin || perms.has('SYNC_MANAGE') || perms.has('SETTINGS_MANAGE');

  // Audit logs state
  const [audits, setAudits] = useState<AuditLogDto[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditTotalPages, setAuditTotalPages] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTableFilter, setAuditTableFilter] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditRecordFilter, setAuditRecordFilter] = useState('');
  const [auditUserFilter, setAuditUserFilter] = useState('');

  // Notifications state
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadOnly, setUnreadOnly] = useState(false);

  // Sync state
  const [conflicts, setConflicts] = useState<SyncConflictDto[]>([]);
  const [onlyOpenConflicts, setOnlyOpenConflicts] = useState(true);
  const [expandedConflictId, setExpandedConflictId] = useState<number | null>(null);
  const [edition, setEdition] = useState<AppEdition>(syncStatus?.edition ?? 'OFFLINE');
  const [syncUrl, setSyncUrl] = useState(syncStatus?.syncApiUrl ?? '');
  const [tenantId, setTenantId] = useState(syncStatus?.tenantId ?? '');
  const [bearerToken, setBearerToken] = useState('');
  const [batchSize, setBatchSize] = useState('50');
  const [syncBusy, setSyncBusy] = useState(false);

  // Backup state
  const [backupPath, setBackupPath] = useState('D:\\backups\\teacher-money-snapshot.db');
  const [lastBackupResult, setLastBackupResult] = useState<BackupResultDto | null>(null);
  const [lastVerifyResult, setLastVerifyResult] = useState<BackupVerificationResultDto | null>(null);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);

  const loadAuditLogs = useCallback(async () => {
    if (!canAudit) return;
    try {
      const res = await api.system.listAuditLogs({
        ...(auditTableFilter.trim() ? { tableName: auditTableFilter.trim() } : {}),
        ...(auditActionFilter.trim() ? { action: auditActionFilter.trim() } : {}),
        ...(auditRecordFilter.trim() ? { recordId: Number(auditRecordFilter) } : {}),
        ...(auditUserFilter.trim() ? { userId: Number(auditUserFilter) } : {}),
        page: auditPage,
        pageSize: AUDIT_PAGE_SIZE
      });
      setAudits(res.rows);
      setAuditTotal(res.total);
      setAuditTotalPages(res.totalPages);
    } catch {
      /* ignore unauthorized */
    }
  }, [canAudit, auditTableFilter, auditActionFilter, auditRecordFilter, auditUserFilter, auditPage]);

  const loadNotifications = useCallback(async () => {
    try {
      setNotifications(await api.system.listNotifications(unreadOnly));
    } catch {
      /* ignore */
    }
  }, [unreadOnly]);

  const loadConflicts = useCallback(async () => {
    if (!canSync) return;
    try {
      setConflicts(await api.sync.listConflicts(onlyOpenConflicts));
    } catch {
      /* ignore */
    }
  }, [canSync, onlyOpenConflicts]);

  useEffect(() => {
    void loadAuditLogs();
  }, [loadAuditLogs]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    void loadConflicts();
  }, [loadConflicts]);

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
        isAr ? 'تم فحص المطابقة الكاملة وسلامة القيود بنجاح' : 'Full integrity & reconciliation check completed'
      );
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleCreateBackup(e: React.FormEvent) {
    e.preventDefault();
    setBackupBusy(true);
    try {
      const res = await api.system.createBackup(liveBridge ? undefined : backupPath);
      setLastBackupResult(res);
      onToast(
        'success',
        isAr
          ? `تم إنشاء النسخة (${Math.round(res.sizeBytes / 1024)} KB) — الفحص: ${res.integrityCheck}`
          : `Backup created (${Math.round(res.sizeBytes / 1024)} KB — ${res.integrityCheck})`
      );
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleVerifyBackup() {
    setBackupBusy(true);
    try {
      const res = await api.system.verifyBackup(liveBridge ? undefined : backupPath);
      setLastVerifyResult(res);
      onToast(
        res.valid ? 'success' : 'error',
        res.valid
          ? (isAr ? 'النسخة الاحتياطية سليمة' : 'Backup verified valid')
          : (isAr ? 'النسخة الاحتياطية تحتوي أخطاء' : 'Backup verification failed')
      );
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleConfirmRestore() {
    setBackupBusy(true);
    try {
      await api.system.restoreBackup(liveBridge ? undefined : backupPath);
      setRestoreConfirmOpen(false);
      onDatabaseRestored();
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleUpdateEdition(e: React.FormEvent) {
    e.preventDefault();
    setSyncBusy(true);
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
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleSyncPush() {
    setSyncBusy(true);
    try {
      const res = await api.sync.push({
        batchSize: Math.min(200, Math.max(1, Number(batchSize) || 50)),
        ...(bearerToken.trim() ? { bearerToken: bearerToken.trim() } : {})
      });
      await Promise.all([onRefreshAll(), loadConflicts()]);
      onToast(
        res.failed > 0 || res.conflicts > 0 ? 'info' : 'success',
        isAr
          ? `رفع المزامنة: ${res.synced} متزامن · ${res.conflicts} تعارض · ${res.failed} فشل (من ${res.attempted})`
          : `Push: ${res.synced} synced, ${res.conflicts} conflicts, ${res.failed} failed (of ${res.attempted})`
      );
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleSyncPull() {
    setSyncBusy(true);
    try {
      const res = await api.sync.pull(bearerToken.trim() ? { bearerToken: bearerToken.trim() } : undefined);
      await Promise.all([onRefreshAll(), loadConflicts()]);
      onToast(
        'success',
        isAr
          ? `سحب المزامنة: تم جلب ${res.records.length} سجل (المؤشر: ${res.nextCursor})`
          : `Pull: fetched ${res.records.length} record(s) (cursor: ${res.nextCursor})`
      );
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleResolveConflict(conflictId: number, resolution: 'RESOLVED_LOCAL' | 'RESOLVED_SERVER' | 'DISMISSED') {
    try {
      await api.sync.resolveConflict({ conflictId, resolution });
      await Promise.all([loadConflicts(), onRefreshAll()]);
      onToast('success', isAr ? `تم حل التعارض: ${resolution}` : `Conflict resolved: ${resolution}`);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  async function handleMarkNotificationRead(id: number) {
    try {
      await api.system.markNotificationRead(id);
      await Promise.all([loadNotifications(), onRefreshAll()]);
    } catch (err) {
      onToast('error', formatApiError(err, locale));
    }
  }

  // Collect all detailed reconciliation issues
  const allReconIssues = useMemo(() => {
    if (!reconcile) return [];
    const list: string[] = [];
    for (const s of reconcile.systemIssues ?? []) list.push(`[SYSTEM] ${s}`);
    for (const cb of reconcile.cashboxes) {
      for (const iss of cb.issues) list.push(`[Cashbox: ${cb.name}] ${iss}`);
    }
    for (const p of reconcile.partners) {
      for (const iss of p.issues) list.push(`[Partner Account #${p.partnerAccountId}] ${iss}`);
    }
    for (const tr of reconcile.transferIssues) {
      for (const iss of tr.issues) list.push(`[Transfer: ${tr.transferNumber}] ${iss}`);
    }
    return list;
  }, [reconcile]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4" style={{ borderColor: 'var(--border-hairline)' }}>
        <h1 className="text-[22px] font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>
          {isAr ? 'الأمان والمزامنة' : 'System & Sync'}
        </h1>
        {canAudit && (
          <button type="button" onClick={handleRunReconcile} className="tm-btn-primary flex items-center gap-1.5">
            <RefreshCw className="h-4 w-4" />
            <span>{isAr ? 'فحص المطابقة' : 'Reconcile'}</span>
          </button>
        )}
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
                label={!reconcile ? (isAr ? 'لم يُفحص' : 'Unchecked') : reconcile.healthy ? (isAr ? 'سليم ومتزن' : 'Healthy') : (isAr ? 'يحتاج مراجعة' : 'Issues')}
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
                  <span style={{ color: 'var(--text-muted)' }}>{isAr ? 'إجمالي الملاحظات' : 'Total Issues'}</span>
                  <span className="tm-code font-bold" style={{ color: allReconIssues.length > 0 ? 'var(--state-danger)' : 'var(--state-success)' }}>
                    {allReconIssues.length}
                  </span>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {isAr ? 'لم يتم جلب تقرير المطابقة بعد.' : 'No reconciliation report loaded yet.'}
              </p>
            )}
          </div>
          {reconcile && (
            <div className="mt-3 border-t pt-2 text-[11px]" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
              {isAr ? 'آخر فحص:' : 'Last checked:'} {formatDateTime(reconcile.checkedAt, locale)}
            </div>
          )}
        </div>

        {/* Backup & Restore Sheet */}
        <form onSubmit={handleCreateBackup} className="tm-sheet flex flex-col justify-between p-4">
          <div>
            <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
              <h2 className="flex items-center gap-2 text-[14px] font-bold">
                <HardDrive className="h-4 w-4" style={{ color: 'var(--brand-ink)' }} />
                <span>{isAr ? 'النسخ الاحتياطي والاستعادة' : 'Backup & Restore'}</span>
              </h2>
              <MetaLabel label="VACUUM INTO" />
            </div>

            {liveBridge ? (
              <p className="mt-3 text-[12px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {isAr
                  ? 'يتم اختيار مسار النسخة الاحتياطية بأمان عبر نافذة النظام الأصلية (Save/Open Dialog)، مع تحقق SHA-256 وفحص سلامة تلقائي.'
                  : 'Backup paths are selected safely via native OS Save/Open dialogs with automatic SHA-256 and integrity checks.'}
              </p>
            ) : (
              <label className="mt-3 block space-y-1 text-[12px]">
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {isAr ? 'مسار المعاينة (Demo)' : 'Preview Path (Demo)'}
                </span>
                <input className="tm-input tm-code w-full text-[12px]" value={backupPath} onChange={(e) => setBackupPath(e.target.value)} required />
              </label>
            )}

            {lastBackupResult && (
              <div className="mt-3 border p-2.5 text-[11px]" style={{ backgroundColor: 'var(--state-success-bg)', borderColor: 'var(--state-success-border)', borderRadius: 'var(--radius-control)' }}>
                <div className="font-bold" style={{ color: 'var(--state-success)' }}>{isAr ? 'آخر نسخة منشأة:' : 'Last Backup:'} {Math.round(lastBackupResult.sizeBytes / 1024)} KB ({lastBackupResult.integrityCheck})</div>
                {lastBackupResult.sha256 && <div className="tm-code mt-0.5 truncate" title={lastBackupResult.sha256}>SHA-256: {lastBackupResult.sha256}</div>}
              </div>
            )}

            {lastVerifyResult && (
              <div
                className="mt-2 border p-2.5 text-[11px]"
                style={{
                  backgroundColor: lastVerifyResult.valid ? 'var(--state-success-bg)' : 'var(--state-danger-bg)',
                  borderColor: lastVerifyResult.valid ? 'var(--state-success-border)' : 'var(--state-danger-border)',
                  borderRadius: 'var(--radius-control)'
                }}
              >
                <div className="font-bold">{lastVerifyResult.valid ? (isAr ? 'فحص سليم' : 'Valid') : (isAr ? 'فحص فاشل' : 'Invalid')} ({lastVerifyResult.integrityCheck}, FK: {lastVerifyResult.foreignKeyViolations})</div>
                {lastVerifyResult.sha256 && <div className="tm-code mt-0.5 truncate">SHA-256: {lastVerifyResult.sha256}</div>}
              </div>
            )}
          </div>

          {canBackup && (
            <div className="mt-4 space-y-2">
              <div className="flex gap-2">
                <button type="submit" disabled={backupBusy} className="tm-btn-primary flex-1 text-[12px]">
                  {isAr ? 'إنشاء نسخة' : 'Create'}
                </button>
                <button type="button" disabled={backupBusy} onClick={() => void handleVerifyBackup()} className="tm-btn-secondary flex-1 text-[12px]">
                  {isAr ? 'فحص نسخة' : 'Verify'}
                </button>
              </div>
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => setRestoreConfirmOpen(true)}
                className="tm-btn-secondary flex w-full items-center justify-center gap-1.5 text-[12px]"
                style={{ borderColor: 'var(--state-danger-border)', color: 'var(--state-danger)' }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{isAr ? 'استعادة من نسخة احتياطية' : 'Restore from Backup'}</span>
              </button>
            </div>
          )}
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
              <StatusBadge label={syncStatus?.edition ?? 'OFFLINE'} tone={syncStatus?.edition === 'ONLINE_SYNC' ? 'info' : 'neutral'} />
            </div>

            {syncStatus && (
              <div className="mt-2.5 grid grid-cols-3 gap-1.5 border p-2 text-center text-[11px]" style={{ backgroundColor: 'var(--bg-surface-subtle)', borderColor: 'var(--border-hairline)', borderRadius: 'var(--radius-control)' }}>
                <div>
                  <div style={{ color: 'var(--text-muted)' }}>{isAr ? 'معلّق' : 'Pending'}</div>
                  <div className="tm-code font-bold">{syncStatus.pendingCount}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)' }}>{isAr ? 'فاشل' : 'Failed'}</div>
                  <div className="tm-code font-bold" style={{ color: syncStatus.failedCount > 0 ? 'var(--state-danger)' : undefined }}>{syncStatus.failedCount}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)' }}>{isAr ? 'تعارض' : 'Conflicts'}</div>
                  <div className="tm-code font-bold" style={{ color: syncStatus.openConflictCount > 0 ? 'var(--state-warning)' : undefined }}>{syncStatus.openConflictCount}</div>
                </div>
              </div>
            )}

            {syncStatus && (
              <div className="mt-2 space-y-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <div className="tm-code truncate" title={syncStatus.deviceId}>Device: {syncStatus.deviceId}</div>
                <div>{isAr ? 'آخر رفع:' : 'Last Push:'} {syncStatus.lastPushedAt ? formatDateTime(syncStatus.lastPushedAt, locale) : '—'}</div>
                <div>{isAr ? 'آخر سحب:' : 'Last Pull:'} {syncStatus.lastPulledAt ? formatDateTime(syncStatus.lastPulledAt, locale) : '—'}</div>
                {syncStatus.lastError && <div style={{ color: 'var(--state-danger)' }}>{syncStatus.lastError}</div>}
              </div>
            )}

            {canSync && (
              <>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {(['OFFLINE', 'ONLINE_SYNC'] as AppEdition[]).map((ed) => {
                    const active = edition === ed;
                    return (
                      <button
                        key={ed}
                        type="button"
                        onClick={() => setEdition(ed)}
                        className="border py-1.5 text-[12px] font-semibold transition-colors"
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
                  <div className="mt-2 space-y-1.5">
                    <input className="tm-input tm-code w-full text-[12px]" style={{ minHeight: '34px' }} placeholder="https://sync.example.com" value={syncUrl} onChange={(e) => setSyncUrl(e.target.value)} />
                    <input className="tm-input tm-code w-full text-[12px]" style={{ minHeight: '34px' }} placeholder="Tenant UUID" value={tenantId} onChange={(e) => setTenantId(e.target.value)} />
                    <div className="grid grid-cols-3 gap-1.5">
                      <input className="tm-input tm-code col-span-2 text-[12px]" style={{ minHeight: '34px' }} type="password" placeholder={isAr ? 'Bearer Token (اختياري)' : 'Bearer token'} value={bearerToken} onChange={(e) => setBearerToken(e.target.value)} />
                      <input className="tm-input tm-code text-[12px]" style={{ minHeight: '34px' }} type="number" min={1} max={200} placeholder="50" value={batchSize} onChange={(e) => setBatchSize(e.target.value)} title="Batch Size" />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {canSync && (
            <div className="mt-3 space-y-2">
              <button type="submit" disabled={syncBusy} className="tm-btn-primary w-full text-[12px]">
                {isAr ? 'حفظ الوضع' : 'Save Mode'}
              </button>
              {syncStatus?.edition === 'ONLINE_SYNC' && (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" disabled={syncBusy} onClick={() => void handleSyncPush()} className="tm-btn-secondary flex items-center justify-center gap-1 text-[12px]">
                    <Upload className="h-3.5 w-3.5" /> Push
                  </button>
                  <button type="button" disabled={syncBusy} onClick={() => void handleSyncPull()} className="tm-btn-secondary flex items-center justify-center gap-1 text-[12px]">
                    <Download className="h-3.5 w-3.5" /> Pull
                  </button>
                </div>
              )}
            </div>
          )}
        </form>
      </div>

      {/* Detailed Reconciliation Issues (shown when unhealthy) */}
      {allReconIssues.length > 0 && (
        <div className="tm-sheet p-4" style={{ borderColor: 'var(--state-danger-border)', borderInlineStartWidth: '3px', borderInlineStartColor: 'var(--state-danger)' }}>
          <div className="flex items-center gap-2 text-[14px] font-bold" style={{ color: 'var(--state-danger)' }}>
            <AlertTriangle className="h-4 w-4" />
            <span>{isAr ? `ملاحظات المطابقة (${allReconIssues.length})` : `Reconciliation Issues (${allReconIssues.length})`}</span>
          </div>
          <ul className="mt-2 list-disc space-y-1 ps-5 text-[12px]" style={{ color: 'var(--text-primary)' }}>
            {allReconIssues.map((iss, idx) => (
              <li key={idx} className="tm-code">{iss}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Sync Conflicts */}
      {canSync && (
        <div className="tm-sheet p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[14px] font-bold" style={{ color: conflicts.length > 0 ? 'var(--state-danger)' : 'var(--text-primary)' }}>
              <AlertTriangle className="h-4 w-4" />
              <span>{isAr ? `تعارضات المزامنة (${conflicts.length})` : `Sync Conflicts (${conflicts.length})`}</span>
            </div>
            <label className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              <input type="checkbox" checked={onlyOpenConflicts} onChange={(e) => setOnlyOpenConflicts(e.target.checked)} />
              <span>{isAr ? 'المفتوحة فقط' : 'Open only'}</span>
            </label>
          </div>
          {conflicts.length === 0 ? (
            <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {isAr ? 'لا توجد تعارضات مزامنة حالياً.' : 'No sync conflicts.'}
            </div>
          ) : (
            <div className="divide-y text-[12px]" style={{ borderColor: 'var(--border-hairline)' }}>
              {conflicts.map((cf) => {
                const expanded = expandedConflictId === cf.id;
                return (
                  <div key={cf.id} className="space-y-2 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button type="button" onClick={() => setExpandedConflictId(expanded ? null : cf.id)} className="tm-code font-semibold underline">
                        {cf.entityTable} · {cf.entityUuid}
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <MetaLabel label={cf.resolutionStatus} />
                        {cf.resolutionStatus === 'OPEN' && (
                          <>
                            <button type="button" onClick={() => void handleResolveConflict(cf.id, 'RESOLVED_LOCAL')} className="tm-btn-secondary px-2 text-[11px]" style={{ minHeight: '28px' }}>
                              {isAr ? 'اعتماد المحلي' : 'Use Local'}
                            </button>
                            <button type="button" onClick={() => void handleResolveConflict(cf.id, 'RESOLVED_SERVER')} className="tm-btn-secondary px-2 text-[11px]" style={{ minHeight: '28px' }}>
                              {isAr ? 'اعتماد الخادم' : 'Use Server'}
                            </button>
                            <button type="button" onClick={() => void handleResolveConflict(cf.id, 'DISMISSED')} className="tm-btn-secondary px-2 text-[11px]" style={{ minHeight: '28px' }}>
                              {isAr ? 'تجاهل' : 'Dismiss'}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {expanded && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <pre className="tm-code whitespace-pre-wrap break-all border p-2 text-[11px]" style={{ backgroundColor: 'var(--state-info-bg)', borderColor: 'var(--state-info-border)', borderRadius: 'var(--radius-control)' }}>
                          LOCAL: {JSON.stringify(cf.localPayload, null, 2)}
                        </pre>
                        <pre className="tm-code whitespace-pre-wrap break-all border p-2 text-[11px]" style={{ backgroundColor: 'var(--state-warning-bg)', borderColor: 'var(--state-warning-border)', borderRadius: 'var(--radius-control)' }}>
                          SERVER: {JSON.stringify(cf.serverPayload, null, 2)}
                        </pre>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Bottom Split: Audit Trail + Notifications */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="tm-sheet p-4 lg:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b pb-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
            <h2 className="flex items-center gap-2 text-[14px] font-bold">
              <FileClock className="h-4 w-4" style={{ color: 'var(--brand-ink)' }} />
              <span>{isAr ? 'سجل التدقيق المالي (Audit Log)' : 'Audit Trail'}</span>
            </h2>
            <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              {isAr ? `${auditTotal} حدث` : `${auditTotal} total`}
            </span>
          </div>

          {canAudit && (
            <div className="mb-3 grid gap-2 sm:grid-cols-4">
              <input className="tm-input tm-code text-[12px]" style={{ minHeight: '34px' }} placeholder={isAr ? 'الجدول (transfers...)' : 'Table'} value={auditTableFilter} onChange={(e) => { setAuditTableFilter(e.target.value); setAuditPage(1); }} />
              <input className="tm-input tm-code text-[12px]" style={{ minHeight: '34px' }} placeholder={isAr ? 'الإجراء (CREATE...)' : 'Action'} value={auditActionFilter} onChange={(e) => { setAuditActionFilter(e.target.value); setAuditPage(1); }} />
              <input className="tm-input tm-code text-[12px]" style={{ minHeight: '34px' }} type="number" placeholder={isAr ? 'رقم السجل' : 'Record ID'} value={auditRecordFilter} onChange={(e) => { setAuditRecordFilter(e.target.value); setAuditPage(1); }} />
              <input className="tm-input tm-code text-[12px]" style={{ minHeight: '34px' }} type="number" placeholder={isAr ? 'معرّف المستخدم' : 'User ID'} value={auditUserFilter} onChange={(e) => { setAuditUserFilter(e.target.value); setAuditPage(1); }} />
            </div>
          )}

          {audits.length === 0 ? (
            <EmptyState
              title={isAr ? 'لا توجد قيود تدقيق متاحة' : 'No audit logs available'}
              description={isAr ? 'يتطلب عرض سجل التدقيق صلاحية AUDIT_VIEW.' : 'Viewing the audit trail requires AUDIT_VIEW.'}
            />
          ) : (
            <>
              <div className="max-h-[420px] divide-y overflow-y-auto" style={{ borderColor: 'var(--border-hairline)' }}>
                {audits.map((log) => (
                  <div key={log.id} className="py-3 text-[12px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge label={log.action} tone={log.action === 'CANCEL' || log.action === 'REVERSAL' ? 'danger' : 'info'} />
                        <span className="tm-code font-bold">{log.tableName}#{log.recordId ?? '—'}</span>
                        {(log.userFullName || log.username) && (
                          <span style={{ color: 'var(--text-secondary)' }}>· {log.userFullName ?? log.username}</span>
                        )}
                      </div>
                      <span style={{ color: 'var(--text-muted)' }}>{formatDateTime(log.createdAt, locale)}</span>
                    </div>
                    {(log.oldValues || log.newValues) && (
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        {log.oldValues && (
                          <pre className="tm-code whitespace-pre-wrap break-all border p-2 text-[11px]" style={{ backgroundColor: 'var(--state-danger-bg)', borderColor: 'var(--state-danger-border)', borderRadius: 'var(--radius-control)', color: 'var(--text-primary)' }}>
                            OLD: {JSON.stringify(log.oldValues)}
                          </pre>
                        )}
                        {log.newValues && (
                          <pre className="tm-code whitespace-pre-wrap break-all border p-2 text-[11px]" style={{ backgroundColor: 'var(--state-success-bg)', borderColor: 'var(--state-success-border)', borderRadius: 'var(--radius-control)', color: 'var(--text-primary)' }}>
                            NEW: {JSON.stringify(log.newValues)}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {auditTotalPages > 1 && (
                <div className="mt-3 flex items-center justify-between border-t pt-2.5 text-[12px]" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                  <span>{isAr ? `صفحة ${auditPage} من ${auditTotalPages}` : `Page ${auditPage} of ${auditTotalPages}`}</span>
                  <div className="flex gap-1.5">
                    <button type="button" disabled={auditPage <= 1} onClick={() => setAuditPage((p) => p - 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                    <button type="button" disabled={auditPage >= auditTotalPages} onClick={() => setAuditPage((p) => p + 1)} className="tm-btn-secondary flex h-8 w-8 items-center justify-center px-0 disabled:opacity-40" style={{ minHeight: '32px' }}>
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="tm-sheet p-4 lg:col-span-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b pb-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
            <h2 className="flex items-center gap-2 text-[14px] font-bold">
              <Bell className="h-4 w-4" style={{ color: 'var(--accent-text)' }} />
              <span>{isAr ? 'الإشعارات' : 'Notifications'}</span>
            </h2>
            <label className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
              <span>{isAr ? 'غير المقروء فقط' : 'Unread only'}</span>
            </label>
          </div>

          {notifications.length === 0 ? (
            <EmptyState
              title={isAr ? 'لا توجد إشعارات حالياً' : 'No notifications'}
              description={isAr ? 'ستظهر هنا التنبيهات التلقائية عند تحديث حالات الحوالات والشحنات.' : 'Automatic transfer and shipment alerts appear here.'}
            />
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
              {notifications.map((n) => (
                <div key={n.id} className="py-3 text-[12px]" style={{ backgroundColor: n.isRead ? 'transparent' : 'var(--brand-soft)', paddingInline: n.isRead ? '0' : '10px' }}>
                  <div className="font-bold" style={{ color: 'var(--text-primary)' }}>{n.title}</div>
                  <p className="mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{n.message}</p>
                  <div className="mt-1 flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    <span>{formatDateTime(n.createdAt, locale)}</span>
                    {!n.isRead && (
                      <button type="button" onClick={() => void handleMarkNotificationRead(n.id)} className="font-semibold underline" style={{ color: 'var(--brand-ink)' }}>
                        {isAr ? 'تمييز كمقروء' : 'Mark read'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Restore Backup Danger Confirmation Modal */}
      <Modal
        open={restoreConfirmOpen}
        onClose={() => setRestoreConfirmOpen(false)}
        title={isAr ? 'استعادة قاعدة البيانات من نسخة احتياطية' : 'Restore Database from Backup'}
        tone="danger"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="border p-3 text-[12px]" style={{ backgroundColor: 'var(--state-danger-bg)', borderColor: 'var(--state-danger-border)', color: 'var(--state-danger)', borderRadius: 'var(--radius-control)' }}>
            {isAr
              ? 'سيقوم النظام بأخذ نسخة أمان تلقائية للقاعدة الحالية قبل الاستبدال، ثم التحقق من سلامة النسخة المختارة، وإعادة فتح الجلسة لتسجيل الدخول من جديد.'
              : 'A safety snapshot of the active database is created before swapping. You will be signed out after restore.'}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus onClick={() => setRestoreConfirmOpen(false)} className="tm-btn-secondary">{isAr ? 'تراجع' : 'Cancel'}</button>
            <button type="button" disabled={backupBusy} onClick={() => void handleConfirmRestore()} className="tm-btn-danger">
              {backupBusy ? (isAr ? 'جارٍ الاستعادة...' : 'Restoring...') : (isAr ? 'اختيار الملف والاستعادة' : 'Select File & Restore')}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
