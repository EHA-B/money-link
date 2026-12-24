PRAGMA foreign_keys = ON;
BEGIN TRANSACTION;

CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
 full_name TEXT NOT NULL, phone TEXT, is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)),
 must_change_password INTEGER NOT NULL DEFAULT 0 CHECK(must_change_password IN(0,1)),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS roles (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE,description TEXT,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS permissions (id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT NOT NULL UNIQUE,name TEXT NOT NULL,description TEXT);
CREATE TABLE IF NOT EXISTS user_roles (user_id INTEGER NOT NULL,role_id INTEGER NOT NULL,PRIMARY KEY(user_id,role_id),FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY(role_id) REFERENCES roles(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS role_permissions (role_id INTEGER NOT NULL,permission_id INTEGER NOT NULL,PRIMARY KEY(role_id,permission_id),FOREIGN KEY(role_id) REFERENCES roles(id) ON DELETE CASCADE,FOREIGN KEY(permission_id) REFERENCES permissions(id) ON DELETE CASCADE);

CREATE TABLE IF NOT EXISTS customers (
 id INTEGER PRIMARY KEY AUTOINCREMENT,full_name TEXT NOT NULL,phone TEXT,national_id TEXT,address TEXT,notes TEXT,
 is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)),created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_national_id ON customers(national_id);

CREATE TABLE IF NOT EXISTS external_partners (
 id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,partner_type TEXT NOT NULL CHECK(partner_type IN('AGENT','OFFICE')),
 phone TEXT,country TEXT,city TEXT,address TEXT,notes TEXT,is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));

CREATE TABLE IF NOT EXISTS currencies (
 id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT NOT NULL UNIQUE,name TEXT NOT NULL,symbol TEXT,
 decimal_places INTEGER NOT NULL DEFAULT 2 CHECK(decimal_places>=0 AND decimal_places<=4),is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)),created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS exchange_rates (
 id INTEGER PRIMARY KEY AUTOINCREMENT,from_currency_id INTEGER NOT NULL,to_currency_id INTEGER NOT NULL,
 rate TEXT NOT NULL CHECK(typeof(rate)='text' AND length(rate)>0 AND rate NOT LIKE '-%' AND rate NOT GLOB '*[^0-9.]*' AND rate NOT GLOB '*.*.*' AND rate<>'.' AND CAST(rate AS REAL)>0),
 rate_type TEXT NOT NULL DEFAULT 'STANDARD',effective_at TEXT NOT NULL,created_by INTEGER,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(from_currency_id) REFERENCES currencies(id) ON DELETE RESTRICT,FOREIGN KEY(to_currency_id) REFERENCES currencies(id) ON DELETE RESTRICT,FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT,
 CHECK(from_currency_id<>to_currency_id));
CREATE INDEX IF NOT EXISTS idx_exchange_rates_pair_time ON exchange_rates(from_currency_id,to_currency_id,effective_at);

CREATE TABLE IF NOT EXISTS partner_accounts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,partner_id INTEGER NOT NULL,currency_id INTEGER NOT NULL,
 opening_balance TEXT NOT NULL DEFAULT '0' CHECK(typeof(opening_balance)='text' AND length(opening_balance)>0 AND ltrim(opening_balance,'-') NOT GLOB '*[^0-9.]*' AND ltrim(opening_balance,'-') NOT GLOB '*.*.*' AND length(ltrim(opening_balance,'-'))>0 AND ltrim(opening_balance,'-')<>'.'),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 UNIQUE(partner_id,currency_id),FOREIGN KEY(partner_id) REFERENCES external_partners(id) ON DELETE RESTRICT,FOREIGN KEY(currency_id) REFERENCES currencies(id) ON DELETE RESTRICT);

CREATE TABLE IF NOT EXISTS transfer_statuses (id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT NOT NULL UNIQUE,name TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS transfers (
 id INTEGER PRIMARY KEY AUTOINCREMENT,transfer_number TEXT NOT NULL UNIQUE,transfer_type TEXT NOT NULL DEFAULT 'LOCAL' CHECK(transfer_type IN('LOCAL','EXTERNAL')),
 sender_customer_id INTEGER,sender_partner_id INTEGER,on_behalf_of_customer_id INTEGER,receiver_customer_id INTEGER,
 source_currency_id INTEGER NOT NULL,destination_currency_id INTEGER NOT NULL,
 source_amount TEXT NOT NULL CHECK(typeof(source_amount)='text' AND length(source_amount)>0 AND source_amount NOT LIKE '-%' AND source_amount NOT GLOB '*[^0-9.]*' AND source_amount NOT GLOB '*.*.*' AND source_amount<>'.' AND CAST(source_amount AS REAL)>0),
 exchange_rate TEXT NOT NULL CHECK(typeof(exchange_rate)='text' AND length(exchange_rate)>0 AND exchange_rate NOT LIKE '-%' AND exchange_rate NOT GLOB '*[^0-9.]*' AND exchange_rate NOT GLOB '*.*.*' AND exchange_rate<>'.' AND CAST(exchange_rate AS REAL)>0),
 destination_amount TEXT NOT NULL CHECK(typeof(destination_amount)='text' AND length(destination_amount)>0 AND destination_amount NOT LIKE '-%' AND destination_amount NOT GLOB '*[^0-9.]*' AND destination_amount NOT GLOB '*.*.*' AND destination_amount<>'.' AND CAST(destination_amount AS REAL)>=0),
 fee_amount TEXT NOT NULL DEFAULT '0' CHECK(typeof(fee_amount)='text' AND length(fee_amount)>0 AND fee_amount NOT LIKE '-%' AND fee_amount NOT GLOB '*[^0-9.]*' AND fee_amount NOT GLOB '*.*.*' AND fee_amount<>'.' AND CAST(fee_amount AS REAL)>=0),
 status_id INTEGER NOT NULL,notes TEXT,created_by INTEGER,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(sender_customer_id) REFERENCES customers(id) ON DELETE RESTRICT,FOREIGN KEY(sender_partner_id) REFERENCES external_partners(id) ON DELETE RESTRICT,FOREIGN KEY(on_behalf_of_customer_id) REFERENCES customers(id) ON DELETE RESTRICT,FOREIGN KEY(receiver_customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
 FOREIGN KEY(source_currency_id) REFERENCES currencies(id) ON DELETE RESTRICT,FOREIGN KEY(destination_currency_id) REFERENCES currencies(id) ON DELETE RESTRICT,FOREIGN KEY(status_id) REFERENCES transfer_statuses(id) ON DELETE RESTRICT,FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT,
 CHECK((sender_customer_id IS NOT NULL AND sender_partner_id IS NULL) OR (sender_customer_id IS NULL AND sender_partner_id IS NOT NULL)));
CREATE INDEX IF NOT EXISTS idx_transfers_sender_customer ON transfers(sender_customer_id);
CREATE INDEX IF NOT EXISTS idx_transfers_sender_partner ON transfers(sender_partner_id);
CREATE INDEX IF NOT EXISTS idx_transfers_receiver ON transfers(receiver_customer_id);
CREATE INDEX IF NOT EXISTS idx_transfers_status ON transfers(status_id);
CREATE INDEX IF NOT EXISTS idx_transfers_created_at ON transfers(created_at);

CREATE TABLE IF NOT EXISTS transfer_status_history (
 id INTEGER PRIMARY KEY AUTOINCREMENT,transfer_id INTEGER NOT NULL,status_id INTEGER NOT NULL,notes TEXT,created_by INTEGER,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(transfer_id) REFERENCES transfers(id) ON DELETE RESTRICT,FOREIGN KEY(status_id) REFERENCES transfer_statuses(id) ON DELETE RESTRICT,FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT);
CREATE INDEX IF NOT EXISTS idx_transfer_status_history_transfer ON transfer_status_history(transfer_id,created_at);

CREATE TABLE IF NOT EXISTS transfer_deliveries (
 id INTEGER PRIMARY KEY AUTOINCREMENT,transfer_id INTEGER NOT NULL UNIQUE,delivery_partner_id INTEGER,receiver_customer_id INTEGER NOT NULL,
 transfer_amount TEXT NOT NULL CHECK(typeof(transfer_amount)='text' AND length(transfer_amount)>0 AND transfer_amount NOT LIKE '-%' AND transfer_amount NOT GLOB '*[^0-9.]*' AND transfer_amount NOT GLOB '*.*.*' AND transfer_amount<>'.' AND CAST(transfer_amount AS REAL)>=0),
 delivery_fee TEXT NOT NULL DEFAULT '0' CHECK(typeof(delivery_fee)='text' AND length(delivery_fee)>0 AND delivery_fee NOT LIKE '-%' AND delivery_fee NOT GLOB '*[^0-9.]*' AND delivery_fee NOT GLOB '*.*.*' AND delivery_fee<>'.' AND CAST(delivery_fee AS REAL)>=0),
 delivery_fee_currency_id INTEGER,
 fee_paid_by TEXT NOT NULL DEFAULT 'PARTNER' CHECK(fee_paid_by IN('RECEIVER','SENDER','PARTNER','CENTER')),
 amount_delivered TEXT NOT NULL CHECK(typeof(amount_delivered)='text' AND length(amount_delivered)>0 AND amount_delivered NOT LIKE '-%' AND amount_delivered NOT GLOB '*[^0-9.]*' AND amount_delivered NOT GLOB '*.*.*' AND amount_delivered<>'.' AND CAST(amount_delivered AS REAL)>=0),
 verified_name TEXT,verified_phone TEXT,verified_national_id TEXT,
 delivered_at TEXT,delivered_by INTEGER,notes TEXT,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(transfer_id) REFERENCES transfers(id) ON DELETE RESTRICT,FOREIGN KEY(delivery_partner_id) REFERENCES external_partners(id) ON DELETE RESTRICT,FOREIGN KEY(receiver_customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
 FOREIGN KEY(delivery_fee_currency_id) REFERENCES currencies(id) ON DELETE RESTRICT,FOREIGN KEY(delivered_by) REFERENCES users(id) ON DELETE RESTRICT,
 CHECK(CAST(delivery_fee AS REAL)=0 OR delivery_fee_currency_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS idx_transfer_deliveries_partner ON transfer_deliveries(delivery_partner_id);

CREATE TABLE IF NOT EXISTS financial_categories (
 id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,category_type TEXT NOT NULL CHECK(category_type IN('EXPENSE','REVENUE')),description TEXT,is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)));
CREATE TABLE IF NOT EXISTS cashboxes (
 id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,currency_id INTEGER NOT NULL,
 opening_balance TEXT NOT NULL DEFAULT '0' CHECK(typeof(opening_balance)='text' AND length(opening_balance)>0 AND ltrim(opening_balance,'-') NOT GLOB '*[^0-9.]*' AND ltrim(opening_balance,'-') NOT GLOB '*.*.*' AND length(ltrim(opening_balance,'-'))>0 AND ltrim(opening_balance,'-')<>'.'),
 is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)),created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 UNIQUE(name),FOREIGN KEY(currency_id) REFERENCES currencies(id) ON DELETE RESTRICT);
CREATE TABLE IF NOT EXISTS transfer_charges (
 id INTEGER PRIMARY KEY AUTOINCREMENT,transfer_id INTEGER NOT NULL,partner_id INTEGER,category_id INTEGER NOT NULL,charge_type TEXT NOT NULL CHECK(charge_type IN('EXPENSE','REVENUE')),
 amount TEXT NOT NULL CHECK(typeof(amount)='text' AND length(amount)>0 AND amount NOT LIKE '-%' AND amount NOT GLOB '*[^0-9.]*' AND amount NOT GLOB '*.*.*' AND amount<>'.' AND CAST(amount AS REAL)>=0),
 currency_id INTEGER NOT NULL,description TEXT,cashbox_id INTEGER,created_by INTEGER,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(transfer_id) REFERENCES transfers(id) ON DELETE RESTRICT,FOREIGN KEY(partner_id) REFERENCES external_partners(id) ON DELETE RESTRICT,FOREIGN KEY(category_id) REFERENCES financial_categories(id) ON DELETE RESTRICT,FOREIGN KEY(currency_id) REFERENCES currencies(id) ON DELETE RESTRICT,FOREIGN KEY(cashbox_id) REFERENCES cashboxes(id) ON DELETE RESTRICT,FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT);
CREATE INDEX IF NOT EXISTS idx_transfer_charges_transfer ON transfer_charges(transfer_id);

CREATE TABLE IF NOT EXISTS cashbox_transactions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,cashbox_id INTEGER NOT NULL,transfer_id INTEGER,charge_id INTEGER,partner_id INTEGER,
 transaction_type TEXT NOT NULL CHECK(transaction_type IN('OPENING_BALANCE','TRANSFER_IN','TRANSFER_OUT','EXPENSE','REVENUE','PARTNER_IN','PARTNER_OUT','ADJUSTMENT','REVERSAL')),
 direction TEXT NOT NULL DEFAULT 'IN' CHECK(direction IN('IN','OUT')),
 amount TEXT NOT NULL CHECK(typeof(amount)='text' AND length(amount)>0 AND amount NOT LIKE '-%' AND amount NOT GLOB '*[^0-9.]*' AND amount NOT GLOB '*.*.*' AND amount<>'.' AND CAST(amount AS REAL)>=0),
 description TEXT,transfer_group_id TEXT,reversed_transaction_id INTEGER,reversal_reason TEXT,created_by INTEGER,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(cashbox_id) REFERENCES cashboxes(id) ON DELETE RESTRICT,FOREIGN KEY(transfer_id) REFERENCES transfers(id) ON DELETE RESTRICT,FOREIGN KEY(charge_id) REFERENCES transfer_charges(id) ON DELETE RESTRICT,FOREIGN KEY(partner_id) REFERENCES external_partners(id) ON DELETE RESTRICT,FOREIGN KEY(reversed_transaction_id) REFERENCES cashbox_transactions(id) ON DELETE RESTRICT,FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT);
CREATE INDEX IF NOT EXISTS idx_cashbox_transactions_cashbox ON cashbox_transactions(cashbox_id,created_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cashbox_tx_reversed ON cashbox_transactions(reversed_transaction_id) WHERE reversed_transaction_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS partner_account_transactions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,partner_account_id INTEGER NOT NULL,transfer_id INTEGER,charge_id INTEGER,linked_cashbox_transaction_id INTEGER,
 transaction_type TEXT NOT NULL CHECK(transaction_type IN('OPENING_BALANCE','RECEIVED_FROM_PARTNER','SENT_TO_PARTNER','EXPENSE','REVENUE','ADJUSTMENT','REVERSAL')),
 direction TEXT NOT NULL DEFAULT 'IN' CHECK(direction IN('IN','OUT')),
 amount TEXT NOT NULL CHECK(typeof(amount)='text' AND length(amount)>0 AND amount NOT LIKE '-%' AND amount NOT GLOB '*[^0-9.]*' AND amount NOT GLOB '*.*.*' AND amount<>'.' AND CAST(amount AS REAL)>=0),
 description TEXT,reversed_transaction_id INTEGER,reversal_reason TEXT,created_by INTEGER,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(partner_account_id) REFERENCES partner_accounts(id) ON DELETE RESTRICT,FOREIGN KEY(transfer_id) REFERENCES transfers(id) ON DELETE RESTRICT,FOREIGN KEY(charge_id) REFERENCES transfer_charges(id) ON DELETE RESTRICT,FOREIGN KEY(linked_cashbox_transaction_id) REFERENCES cashbox_transactions(id) ON DELETE RESTRICT,FOREIGN KEY(reversed_transaction_id) REFERENCES partner_account_transactions(id) ON DELETE RESTRICT,FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT);
CREATE INDEX IF NOT EXISTS idx_partner_account_transactions_account ON partner_account_transactions(partner_account_id,created_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_partner_tx_reversed ON partner_account_transactions(reversed_transaction_id) WHERE reversed_transaction_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS shipment_statuses (id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT NOT NULL UNIQUE,name TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS shipments (
 id INTEGER PRIMARY KEY AUTOINCREMENT,tracking_number TEXT NOT NULL UNIQUE,sender_customer_id INTEGER,sender_partner_id INTEGER,receiver_customer_id INTEGER,external_partner_id INTEGER,
 origin TEXT,destination TEXT,description TEXT,weight TEXT,quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity>0),
 shipping_fee TEXT NOT NULL DEFAULT '0' CHECK(typeof(shipping_fee)='text' AND length(shipping_fee)>0 AND shipping_fee NOT LIKE '-%' AND shipping_fee NOT GLOB '*[^0-9.]*' AND shipping_fee NOT GLOB '*.*.*' AND shipping_fee<>'.' AND CAST(shipping_fee AS REAL)>=0),
 currency_id INTEGER,status_id INTEGER NOT NULL,transfer_id INTEGER,notes TEXT,created_by INTEGER,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(sender_customer_id) REFERENCES customers(id) ON DELETE RESTRICT,FOREIGN KEY(sender_partner_id) REFERENCES external_partners(id) ON DELETE RESTRICT,FOREIGN KEY(receiver_customer_id) REFERENCES customers(id) ON DELETE RESTRICT,FOREIGN KEY(external_partner_id) REFERENCES external_partners(id) ON DELETE RESTRICT,
 FOREIGN KEY(currency_id) REFERENCES currencies(id) ON DELETE RESTRICT,FOREIGN KEY(status_id) REFERENCES shipment_statuses(id) ON DELETE RESTRICT,FOREIGN KEY(transfer_id) REFERENCES transfers(id) ON DELETE RESTRICT,FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT,
 CHECK(sender_customer_id IS NOT NULL OR sender_partner_id IS NOT NULL));
CREATE TABLE IF NOT EXISTS shipment_status_history (
 id INTEGER PRIMARY KEY AUTOINCREMENT,shipment_id INTEGER NOT NULL,status_id INTEGER NOT NULL,location TEXT,notes TEXT,created_by INTEGER,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(shipment_id) REFERENCES shipments(id) ON DELETE RESTRICT,FOREIGN KEY(status_id) REFERENCES shipment_statuses(id) ON DELETE RESTRICT,FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT);
CREATE INDEX IF NOT EXISTS idx_shipments_tracking ON shipments(tracking_number);
CREATE INDEX IF NOT EXISTS idx_shipment_status_history ON shipment_status_history(shipment_id,created_at);

CREATE TABLE IF NOT EXISTS invoices (
 id INTEGER PRIMARY KEY AUTOINCREMENT,invoice_number TEXT NOT NULL UNIQUE,customer_id INTEGER,transfer_id INTEGER,shipment_id INTEGER,invoice_date TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 subtotal TEXT NOT NULL DEFAULT '0' CHECK(typeof(subtotal)='text' AND length(subtotal)>0 AND subtotal NOT LIKE '-%' AND subtotal NOT GLOB '*[^0-9.]*' AND subtotal NOT GLOB '*.*.*' AND subtotal<>'.' AND CAST(subtotal AS REAL)>=0),
 discount TEXT NOT NULL DEFAULT '0' CHECK(typeof(discount)='text' AND length(discount)>0 AND discount NOT LIKE '-%' AND discount NOT GLOB '*[^0-9.]*' AND discount NOT GLOB '*.*.*' AND discount<>'.' AND CAST(discount AS REAL)>=0),
 total TEXT NOT NULL DEFAULT '0' CHECK(typeof(total)='text' AND length(total)>0 AND total NOT LIKE '-%' AND total NOT GLOB '*[^0-9.]*' AND total NOT GLOB '*.*.*' AND total<>'.' AND CAST(total AS REAL)>=0),
 currency_id INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'ISSUED',created_by INTEGER,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(customer_id) REFERENCES customers(id) ON DELETE RESTRICT,FOREIGN KEY(transfer_id) REFERENCES transfers(id) ON DELETE RESTRICT,FOREIGN KEY(shipment_id) REFERENCES shipments(id) ON DELETE RESTRICT,FOREIGN KEY(currency_id) REFERENCES currencies(id) ON DELETE RESTRICT,FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE RESTRICT);
CREATE TABLE IF NOT EXISTS invoice_items (
 id INTEGER PRIMARY KEY AUTOINCREMENT,invoice_id INTEGER NOT NULL,description TEXT NOT NULL,
 quantity TEXT NOT NULL DEFAULT '1' CHECK(typeof(quantity)='text' AND length(quantity)>0 AND quantity NOT LIKE '-%' AND quantity NOT GLOB '*[^0-9.]*' AND quantity NOT GLOB '*.*.*' AND quantity<>'.' AND CAST(quantity AS REAL)>0),
 unit_price TEXT NOT NULL DEFAULT '0' CHECK(typeof(unit_price)='text' AND length(unit_price)>0 AND unit_price NOT LIKE '-%' AND unit_price NOT GLOB '*[^0-9.]*' AND unit_price NOT GLOB '*.*.*' AND unit_price<>'.' AND CAST(unit_price AS REAL)>=0),
 amount TEXT NOT NULL DEFAULT '0' CHECK(typeof(amount)='text' AND length(amount)>0 AND amount NOT LIKE '-%' AND amount NOT GLOB '*[^0-9.]*' AND amount NOT GLOB '*.*.*' AND amount<>'.' AND CAST(amount AS REAL)>=0),
 FOREIGN KEY(invoice_id) REFERENCES invoices(id) ON DELETE RESTRICT);

CREATE TABLE IF NOT EXISTS notifications (
 id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,title TEXT NOT NULL,message TEXT NOT NULL,notification_type TEXT,transfer_id INTEGER,shipment_id INTEGER,is_read INTEGER NOT NULL DEFAULT 0 CHECK(is_read IN(0,1)),created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY(transfer_id) REFERENCES transfers(id) ON DELETE RESTRICT,FOREIGN KEY(shipment_id) REFERENCES shipments(id) ON DELETE RESTRICT);
CREATE TABLE IF NOT EXISTS audit_logs (
 id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,table_name TEXT NOT NULL,record_id INTEGER,action TEXT NOT NULL,old_values TEXT,new_values TEXT,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE RESTRICT);
CREATE INDEX IF NOT EXISTS idx_audit_logs_table_record ON audit_logs(table_name,record_id);

CREATE TABLE IF NOT EXISTS partner_fee_rules (
 id INTEGER PRIMARY KEY AUTOINCREMENT,partner_id INTEGER NOT NULL,fee_type TEXT NOT NULL DEFAULT 'DELIVERY_COMMISSION' CHECK(fee_type IN('DELIVERY_COMMISSION','OTHER')),
 calculation_type TEXT NOT NULL CHECK(calculation_type IN('PERCENTAGE','FIXED')),percentage TEXT,fixed_amount TEXT,currency_id INTEGER,min_amount TEXT,max_amount TEXT,
 is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)),created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY(partner_id) REFERENCES external_partners(id) ON DELETE RESTRICT,FOREIGN KEY(currency_id) REFERENCES currencies(id) ON DELETE RESTRICT,
 CHECK((calculation_type='PERCENTAGE' AND percentage IS NOT NULL AND CAST(percentage AS REAL)>=0 AND fixed_amount IS NULL) OR (calculation_type='FIXED' AND fixed_amount IS NOT NULL AND CAST(fixed_amount AS REAL)>=0 AND percentage IS NULL)));

CREATE TABLE IF NOT EXISTS document_sequences (
 prefix TEXT NOT NULL, year INTEGER NOT NULL, last_number INTEGER NOT NULL DEFAULT 0 CHECK(last_number>=0),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), PRIMARY KEY(prefix, year));

CREATE TABLE IF NOT EXISTS login_attempts (
 username_key TEXT PRIMARY KEY, failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK(failed_attempts>=0),
 locked_until TEXT, updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));

INSERT OR IGNORE INTO transfer_statuses(code,name,sort_order) VALUES
('PENDING','Pending',1),('PROCESSING','Processing',2),('READY','Ready for Delivery',3),('DELIVERED','Delivered',4),('CANCELLED','Cancelled',5),('RETURNED','Returned',6);
INSERT OR IGNORE INTO shipment_statuses(code,name,sort_order) VALUES
('REGISTERED','Registered',1),('RECEIVED','Received',2),('IN_TRANSIT','In Transit',3),('ARRIVED','Arrived',4),('READY_FOR_DELIVERY','Ready for Delivery',5),('DELIVERED','Delivered',6),('CANCELLED','Cancelled',7),('RETURNED','Returned',8),('LOST','Lost',9);
INSERT OR IGNORE INTO permissions(code,name) VALUES
('TRANSFER_CREATE','Create Transfer'),('TRANSFER_EDIT','Edit Transfer'),('TRANSFER_CANCEL','Cancel Transfer'),('TRANSFER_DELIVER','Deliver Transfer'),('TRANSFER_VIEW','View Transfers'),
('CUSTOMER_CREATE','Create Customer'),('CUSTOMER_EDIT','Edit Customer'),('CUSTOMER_VIEW','View Customers'),('PARTNER_VIEW','View Partners'),('PARTNER_BALANCE_VIEW','View Partner Balances'),
('CASHBOX_VIEW','View Cashboxes'),('CASHBOX_TRANSACTION_CREATE','Create Cashbox Transaction'),('EXPENSE_CREATE','Create Expense'),('REVENUE_CREATE','Create Revenue'),
('REPORT_VIEW','View Reports'),('USER_MANAGE','Manage Users'),('SETTINGS_MANAGE','Manage Settings'),
('SHIPMENT_VIEW','View Shipments'),('INVOICE_VIEW','View Invoices');

COMMIT;
