import { contextBridge, ipcRenderer } from 'electron';
import type { IpcChannel } from '../shared/ipc-channels';
import type { IpcResponse } from '../shared/types/envelope';

/**
 * Typed invoke wrapper: strictly forbids exposing raw ipcRenderer or arbitrary SQL channels (Rules 2-4).
 * Uses type-only imports + literal IpcChannel strings so the compiled preload has NO local require()
 * calls and runs cleanly with Electron `sandbox: true` (Rule 46).
 */
function invoke<T>(channel: IpcChannel, payload?: unknown): Promise<IpcResponse<T>> {
  return ipcRenderer.invoke(channel, payload) as Promise<IpcResponse<T>>;
}

const api = {
  auth: {
    login: (input: unknown) => invoke('api:auth:login', input),
    logout: () => invoke('api:auth:logout'),
    getSession: () => invoke('api:auth:getSession'),
    changePassword: (input: unknown) => invoke('api:auth:changePassword', input)
  },
  users: {
    create: (input: unknown) => invoke('api:user:create', input),
    update: (input: unknown) => invoke('api:user:update', input),
    deactivate: (userId: number) => invoke('api:user:deactivate', userId),
    assignRoles: (input: unknown) => invoke('api:user:assignRoles', input),
    list: () => invoke('api:user:list'),
    listRoles: () => invoke('api:role:list')
  },
  reference: {
    createCurrency: (input: unknown) => invoke('api:currency:create', input),
    updateCurrency: (input: unknown) => invoke('api:currency:update', input),
    deactivateCurrency: (id: number) => invoke('api:currency:deactivate', id),
    listCurrencies: (includeInactive = false) => invoke('api:currency:list', includeInactive),
    recordExchangeRate: (input: unknown) => invoke('api:exchangeRate:record', input),
    getLatestExchangeRate: (input: unknown) => invoke('api:exchangeRate:latest', input),
    listExchangeRates: (filters?: unknown) => invoke('api:exchangeRate:list', filters),
    createCategory: (input: unknown) => invoke('api:category:create', input),
    updateCategory: (input: unknown) => invoke('api:category:update', input),
    deactivateCategory: (id: number) => invoke('api:category:deactivate', id),
    listCategories: (filters?: unknown) => invoke('api:category:list', filters),
    listTransferStatuses: () => invoke('api:transferStatus:list'),
    listShipmentStatuses: () => invoke('api:shipmentStatus:list')
  },
  customers: {
    create: (input: unknown) => invoke('api:customer:create', input),
    update: (input: unknown) => invoke('api:customer:update', input),
    deactivate: (id: number) => invoke('api:customer:deactivate', id),
    getById: (id: number) => invoke('api:customer:getById', id),
    search: (filters?: unknown) => invoke('api:customer:search', filters)
  },
  partners: {
    create: (input: unknown) => invoke('api:partner:create', input),
    update: (input: unknown) => invoke('api:partner:update', input),
    deactivate: (id: number) => invoke('api:partner:deactivate', id),
    getById: (id: number) => invoke('api:partner:getById', id),
    list: (filters?: unknown) => invoke('api:partner:list', filters),
    openAccount: (input: unknown) => invoke('api:partner:openAccount', input),
    recordMovement: (input: unknown) => invoke('api:partner:recordMovement', input),
    reverseMovement: (input: unknown) => invoke('api:partner:reverseMovement', input),
    getBalances: (partnerId: number) => invoke('api:partner:getBalances', partnerId),
    getStatement: (partnerAccountId: number, filters?: unknown) =>
      invoke('api:partner:getStatement', { id: partnerAccountId, filters }),
    createFeeRule: (input: unknown) => invoke('api:partnerFeeRule:create', input),
    deactivateFeeRule: (id: number) => invoke('api:partnerFeeRule:deactivate', id),
    listFeeRules: (partnerId: number, includeInactive = false) =>
      invoke('api:partnerFeeRule:list', { partnerId, includeInactive })
  },
  cashboxes: {
    create: (input: unknown) => invoke('api:cashbox:create', input),
    update: (input: unknown) => invoke('api:cashbox:update', input),
    deactivate: (id: number) => invoke('api:cashbox:deactivate', id),
    list: (includeInactive = false) => invoke('api:cashbox:list', includeInactive),
    getBalance: (cashboxId: number) => invoke('api:cashbox:getBalance', cashboxId),
    recordMovement: (input: unknown) => invoke('api:cashbox:recordMovement', input),
    transfer: (input: unknown) => invoke('api:cashbox:transfer', input),
    reverseMovement: (input: unknown) => invoke('api:cashbox:reverseMovement', input),
    getStatement: (cashboxId: number, filters?: unknown) =>
      invoke('api:cashbox:getStatement', { id: cashboxId, filters })
  },
  transfers: {
    create: (input: unknown) => invoke('api:transfer:create', input),
    getById: (id: number) => invoke('api:transfer:getById', id),
    search: (filters?: unknown) => invoke('api:transfer:search', filters),
    transitionStatus: (input: unknown) => invoke('api:transfer:transitionStatus', input),
    cancel: (input: unknown) => invoke('api:transfer:cancel', input),
    addCharge: (input: unknown) => invoke('api:transfer:addCharge', input),
    deliver: (input: unknown) => invoke('api:transfer:deliver', input)
  },
  shipments: {
    create: (input: unknown) => invoke('api:shipment:create', input),
    getById: (id: number) => invoke('api:shipment:getById', id),
    search: (filters?: unknown) => invoke('api:shipment:search', filters),
    updateStatus: (input: unknown) => invoke('api:shipment:updateStatus', input)
  },
  invoices: {
    create: (input: unknown) => invoke('api:invoice:create', input),
    cancel: (input: unknown) => invoke('api:invoice:cancel', input),
    getById: (id: number) => invoke('api:invoice:getById', id),
    search: (filters?: unknown) => invoke('api:invoice:search', filters)
  },
  system: {
    reconcile: () => invoke('api:system:reconcile'),
    getDashboardSummary: () => invoke('api:report:dashboardSummary'),
    createBackup: (targetPath?: string) => invoke('api:system:backupCreate', targetPath ? { targetPath } : undefined),
    verifyBackup: (backupPath?: string) => invoke('api:system:backupVerify', backupPath ? { backupPath } : undefined),
    restoreBackup: (backupPath?: string) => invoke('api:system:backupRestore', backupPath ? { backupPath } : undefined),
    listAuditLogs: (filters?: unknown) => invoke('api:audit:list', filters),
    listNotifications: (unreadOnly = false) => invoke('api:notification:list', unreadOnly),
    markNotificationRead: (id: number) => invoke('api:notification:markRead', id)
  },
  sync: {
    getStatus: () => invoke('api:sync:getStatus'),
    setEdition: (input: unknown) => invoke('api:sync:setEdition', input),
    push: (input?: unknown) => invoke('api:sync:push', input),
    pull: (input?: unknown) => invoke('api:sync:pull', input),
    listConflicts: (onlyOpen = true) => invoke('api:sync:listConflicts', onlyOpen),
    resolveConflict: (input: unknown) => invoke('api:sync:resolveConflict', input)
  }
} as const;

export type MoneyLinkApi = typeof api;

contextBridge.exposeInMainWorld('api', api);
