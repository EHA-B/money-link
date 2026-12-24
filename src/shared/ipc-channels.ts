export const IPC_CHANNELS = {
  // Auth & Users
  AUTH_LOGIN: 'api:auth:login',
  AUTH_LOGOUT: 'api:auth:logout',
  AUTH_GET_SESSION: 'api:auth:getSession',
  AUTH_CHANGE_PASSWORD: 'api:auth:changePassword',
  USER_CREATE: 'api:user:create',
  USER_UPDATE: 'api:user:update',
  USER_DEACTIVATE: 'api:user:deactivate',
  USER_ASSIGN_ROLES: 'api:user:assignRoles',
  USER_LIST: 'api:user:list',
  ROLE_LIST: 'api:role:list',

  // Reference data
  CURRENCY_CREATE: 'api:currency:create',
  CURRENCY_UPDATE: 'api:currency:update',
  CURRENCY_DEACTIVATE: 'api:currency:deactivate',
  CURRENCY_LIST: 'api:currency:list',
  EXCHANGE_RATE_RECORD: 'api:exchangeRate:record',
  EXCHANGE_RATE_LATEST: 'api:exchangeRate:latest',
  EXCHANGE_RATE_LIST: 'api:exchangeRate:list',
  CATEGORY_CREATE: 'api:category:create',
  CATEGORY_UPDATE: 'api:category:update',
  CATEGORY_DEACTIVATE: 'api:category:deactivate',
  CATEGORY_LIST: 'api:category:list',
  TRANSFER_STATUS_LIST: 'api:transferStatus:list',
  SHIPMENT_STATUS_LIST: 'api:shipmentStatus:list',

  // Customers
  CUSTOMER_CREATE: 'api:customer:create',
  CUSTOMER_UPDATE: 'api:customer:update',
  CUSTOMER_DEACTIVATE: 'api:customer:deactivate',
  CUSTOMER_GET_BY_ID: 'api:customer:getById',
  CUSTOMER_SEARCH: 'api:customer:search',

  // External partners & accounts
  PARTNER_CREATE: 'api:partner:create',
  PARTNER_UPDATE: 'api:partner:update',
  PARTNER_DEACTIVATE: 'api:partner:deactivate',
  PARTNER_GET_BY_ID: 'api:partner:getById',
  PARTNER_LIST: 'api:partner:list',
  PARTNER_OPEN_ACCOUNT: 'api:partner:openAccount',
  PARTNER_RECORD_MOVEMENT: 'api:partner:recordMovement',
  PARTNER_REVERSE_MOVEMENT: 'api:partner:reverseMovement',
  PARTNER_GET_BALANCES: 'api:partner:getBalances',
  PARTNER_GET_STATEMENT: 'api:partner:getStatement',
  PARTNER_FEE_RULE_CREATE: 'api:partnerFeeRule:create',
  PARTNER_FEE_RULE_DEACTIVATE: 'api:partnerFeeRule:deactivate',
  PARTNER_FEE_RULE_LIST: 'api:partnerFeeRule:list',

  // Cashboxes
  CASHBOX_CREATE: 'api:cashbox:create',
  CASHBOX_UPDATE: 'api:cashbox:update',
  CASHBOX_DEACTIVATE: 'api:cashbox:deactivate',
  CASHBOX_LIST: 'api:cashbox:list',
  CASHBOX_GET_BALANCE: 'api:cashbox:getBalance',
  CASHBOX_RECORD_MOVEMENT: 'api:cashbox:recordMovement',
  CASHBOX_TRANSFER: 'api:cashbox:transfer',
  CASHBOX_REVERSE_MOVEMENT: 'api:cashbox:reverseMovement',
  CASHBOX_GET_STATEMENT: 'api:cashbox:getStatement',

  // Transfers & deliveries
  TRANSFER_CREATE: 'api:transfer:create',
  TRANSFER_GET_BY_ID: 'api:transfer:getById',
  TRANSFER_SEARCH: 'api:transfer:search',
  TRANSFER_TRANSITION_STATUS: 'api:transfer:transitionStatus',
  TRANSFER_CANCEL: 'api:transfer:cancel',
  TRANSFER_ADD_CHARGE: 'api:transfer:addCharge',
  TRANSFER_DELIVER: 'api:transfer:deliver',

  // Shipments
  SHIPMENT_CREATE: 'api:shipment:create',
  SHIPMENT_GET_BY_ID: 'api:shipment:getById',
  SHIPMENT_SEARCH: 'api:shipment:search',
  SHIPMENT_UPDATE_STATUS: 'api:shipment:updateStatus',

  // Invoices
  INVOICE_CREATE: 'api:invoice:create',
  INVOICE_CANCEL: 'api:invoice:cancel',
  INVOICE_GET_BY_ID: 'api:invoice:getById',
  INVOICE_SEARCH: 'api:invoice:search',

  // System: reconciliation, reports, backup, audit, notifications, sync
  SYSTEM_RECONCILE: 'api:system:reconcile',
  REPORT_DASHBOARD_SUMMARY: 'api:report:dashboardSummary',
  SYSTEM_BACKUP_CREATE: 'api:system:backupCreate',
  SYSTEM_BACKUP_VERIFY: 'api:system:backupVerify',
  SYSTEM_BACKUP_RESTORE: 'api:system:backupRestore',
  AUDIT_LIST: 'api:audit:list',
  NOTIFICATION_LIST: 'api:notification:list',
  NOTIFICATION_MARK_READ: 'api:notification:markRead',
  SYNC_GET_STATUS: 'api:sync:getStatus',
  SYNC_SET_EDITION: 'api:sync:setEdition',
  SYNC_PUSH: 'api:sync:push',
  SYNC_PULL: 'api:sync:pull',
  SYNC_LIST_CONFLICTS: 'api:sync:listConflicts',
  SYNC_RESOLVE_CONFLICT: 'api:sync:resolveConflict'
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
