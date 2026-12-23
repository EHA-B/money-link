PRAGMA foreign_keys = ON;
BEGIN TRANSACTION;

CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
 full_name TEXT NOT NULL, phone TEXT, is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS roles (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE,description TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS permissions (id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT NOT NULL UNIQUE,name TEXT NOT NULL,description TEXT);
CREATE TABLE IF NOT EXISTS user_roles (user_id INTEGER NOT NULL,role_id INTEGER NOT NULL,PRIMARY KEY(user_id,role_id),FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY(role_id) REFERENCES roles(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS role_permissions (role_id INTEGER NOT NULL,permission_id INTEGER NOT NULL,PRIMARY KEY(role_id,permission_id),FOREIGN KEY(role_id) REFERENCES roles(id) ON DELETE CASCADE,FOREIGN KEY(permission_id) REFERENCES permissions(id) ON DELETE CASCADE);

CREATE TABLE IF NOT EXISTS customers (
 id INTEGER PRIMARY KEY AUTOINCREMENT,full_name TEXT NOT NULL,phone TEXT,national_id TEXT,address TEXT,notes TEXT,
 is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_national_id ON customers(national_id);

CREATE TABLE IF NOT EXISTS external_partners (
 id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,partner_type TEXT NOT NULL CHECK(partner_type IN('AGENT','OFFICE')),
 phone TEXT,country TEXT,city TEXT,address TEXT,notes TEXT,is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE IF NOT EXISTS currencies (
 id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT NOT NULL UNIQUE,name TEXT NOT NULL,symbol TEXT,
 decimal_places INTEGER NOT NULL DEFAULT 2 CHECK(decimal_places>=0),is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS exchange_rates (
 id INTEGER PRIMARY KEY AUTOINCREMENT,from_currency_id INTEGER NOT NULL,to_currency_id INTEGER NOT NULL,rate NUMERIC NOT NULL CHECK(rate>0),
 rate_type TEXT NOT NULL DEFAULT 'STANDARD',effective_at TEXT NOT NULL,created_by INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(from_currency_id) REFERENCES currencies(id),FOREIGN KEY(to_currency_id) REFERENCES currencies(id),FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL,
 CHECK(from_currency_id<>to_currency_id));
CREATE INDEX IF NOT EXISTS idx_exchange_rates_pair_time ON exchange_rates(from_currency_id,to_currency_id,effective_at);

CREATE TABLE IF NOT EXISTS partner_accounts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,partner_id INTEGER NOT NULL,currency_id INTEGER NOT NULL,opening_balance NUMERIC NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(partner_id,currency_id),FOREIGN KEY(partner_id) REFERENCES external_partners(id),FOREIGN KEY(currency_id) REFERENCES currencies(id));
CREATE TABLE IF NOT EXISTS partner_account_transactions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,partner_account_id INTEGER NOT NULL,transfer_id INTEGER,charge_id INTEGER,
 transaction_type TEXT NOT NULL CHECK(transaction_type IN('OPENING_BALANCE','RECEIVED_FROM_PARTNER','SENT_TO_PARTNER','EXPENSE','REVENUE','ADJUSTMENT','REVERSAL')),
 amount NUMERIC NOT NULL CHECK(amount>=0),description TEXT,created_by INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(partner_account_id) REFERENCES partner_accounts(id),FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL);
CREATE INDEX IF NOT EXISTS idx_partner_account_transactions_account ON partner_account_transactions(partner_account_id,created_at);

CREATE TABLE IF NOT EXISTS transfer_statuses (id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT NOT NULL UNIQUE,name TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS transfers (
 id INTEGER PRIMARY KEY AUTOINCREMENT,transfer_number TEXT NOT NULL UNIQUE,transfer_type TEXT NOT NULL DEFAULT 'LOCAL' CHECK(transfer_type IN('LOCAL','EXTERNAL')),
 sender_customer_id INTEGER,sender_partner_id INTEGER,on_behalf_of_customer_id INTEGER,receiver_customer_id INTEGER,
 source_currency_id INTEGER NOT NULL,destination_currency_id INTEGER NOT NULL,source_amount NUMERIC NOT NULL CHECK(source_amount>0),
 exchange_rate NUMERIC NOT NULL CHECK(exchange_rate>0),destination_amount NUMERIC NOT NULL CHECK(destination_amount>=0),fee_amount NUMERIC NOT NULL DEFAULT 0 CHECK(fee_amount>=0),
 status_id INTEGER NOT NULL,notes TEXT,created_by INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(sender_customer_id) REFERENCES customers(id),FOREIGN KEY(sender_partner_id) REFERENCES external_partners(id),FOREIGN KEY(on_behalf_of_customer_id) REFERENCES customers(id),FOREIGN KEY(receiver_customer_id) REFERENCES customers(id),
 FOREIGN KEY(source_currency_id) REFERENCES currencies(id),FOREIGN KEY(destination_currency_id) REFERENCES currencies(id),FOREIGN KEY(status_id) REFERENCES transfer_statuses(id),FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL,
 CHECK((sender_customer_id IS NOT NULL AND sender_partner_id IS NULL) OR (sender_customer_id IS NULL AND sender_partner_id IS NOT NULL)));
CREATE INDEX IF NOT EXISTS idx_transfers_sender_customer ON transfers(sender_customer_id);
CREATE INDEX IF NOT EXISTS idx_transfers_sender_partner ON transfers(sender_partner_id);
CREATE INDEX IF NOT EXISTS idx_transfers_receiver ON transfers(receiver_customer_id);
CREATE INDEX IF NOT EXISTS idx_transfers_status ON transfers(status_id);
CREATE INDEX IF NOT EXISTS idx_transfers_created_at ON transfers(created_at);

CREATE TABLE IF NOT EXISTS transfer_status_history (
 id INTEGER PRIMARY KEY AUTOINCREMENT,transfer_id INTEGER NOT NULL,status_id INTEGER NOT NULL,notes TEXT,created_by INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(transfer_id) REFERENCES transfers(id) ON DELETE CASCADE,FOREIGN KEY(status_id) REFERENCES transfer_statuses(id),FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL);
CREATE INDEX IF NOT EXISTS idx_transfer_status_history_transfer ON transfer_status_history(transfer_id,created_at);

CREATE TABLE IF NOT EXISTS transfer_deliveries (
 id INTEGER PRIMARY KEY AUTOINCREMENT,transfer_id INTEGER NOT NULL UNIQUE,delivery_partner_id INTEGER,receiver_customer_id INTEGER NOT NULL,
 transfer_amount NUMERIC NOT NULL CHECK(transfer_amount>=0),delivery_fee NUMERIC NOT NULL DEFAULT 0 CHECK(delivery_fee>=0),delivery_fee_currency_id INTEGER,
 fee_paid_by TEXT NOT NULL DEFAULT 'PARTNER' CHECK(fee_paid_by IN('RECEIVER','SENDER','PARTNER','CENTER')),
 amount_delivered NUMERIC NOT NULL CHECK(amount_delivered>=0),verified_name TEXT,verified_phone TEXT,verified_national_id TEXT,
 delivered_at TEXT,delivered_by INTEGER,notes TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(transfer_id) REFERENCES transfers(id) ON DELETE CASCADE,FOREIGN KEY(delivery_partner_id) REFERENCES external_partners(id),FOREIGN KEY(receiver_customer_id) REFERENCES customers(id),
 FOREIGN KEY(delivery_fee_currency_id) REFERENCES currencies(id),FOREIGN KEY(delivered_by) REFERENCES users(id) ON DELETE SET NULL,
 CHECK(delivery_fee=0 OR delivery_fee_currency_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS idx_transfer_deliveries_partner ON transfer_deliveries(delivery_partner_id);

CREATE TABLE IF NOT EXISTS financial_categories (
 id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,category_type TEXT NOT NULL CHECK(category_type IN('EXPENSE','REVENUE')),description TEXT,is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)));
CREATE TABLE IF NOT EXISTS transfer_charges (
 id INTEGER PRIMARY KEY AUTOINCREMENT,transfer_id INTEGER NOT NULL,partner_id INTEGER,category_id INTEGER NOT NULL,charge_type TEXT NOT NULL CHECK(charge_type IN('EXPENSE','REVENUE')),
 amount NUMERIC NOT NULL CHECK(amount>=0),currency_id INTEGER NOT NULL,description TEXT,cashbox_id INTEGER,created_by INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(transfer_id) REFERENCES transfers(id) ON DELETE CASCADE,FOREIGN KEY(partner_id) REFERENCES external_partners(id),FOREIGN KEY(category_id) REFERENCES financial_categories(id),FOREIGN KEY(currency_id) REFERENCES currencies(id),FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL);
CREATE INDEX IF NOT EXISTS idx_transfer_charges_transfer ON transfer_charges(transfer_id);

CREATE TABLE IF NOT EXISTS cashboxes (
 id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,currency_id INTEGER NOT NULL,opening_balance NUMERIC NOT NULL DEFAULT 0,is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(name),FOREIGN KEY(currency_id) REFERENCES currencies(id));
CREATE TABLE IF NOT EXISTS cashbox_transactions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,cashbox_id INTEGER NOT NULL,transfer_id INTEGER,charge_id INTEGER,partner_id INTEGER,
 transaction_type TEXT NOT NULL CHECK(transaction_type IN('OPENING_BALANCE','TRANSFER_IN','TRANSFER_OUT','EXPENSE','REVENUE','PARTNER_IN','PARTNER_OUT','ADJUSTMENT','REVERSAL')),
 amount NUMERIC NOT NULL CHECK(amount>=0),description TEXT,created_by INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(cashbox_id) REFERENCES cashboxes(id),FOREIGN KEY(transfer_id) REFERENCES transfers(id),FOREIGN KEY(charge_id) REFERENCES transfer_charges(id),FOREIGN KEY(partner_id) REFERENCES external_partners(id),FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL);
CREATE INDEX IF NOT EXISTS idx_cashbox_transactions_cashbox ON cashbox_transactions(cashbox_id,created_at);

CREATE TABLE IF NOT EXISTS shipment_statuses (id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT NOT NULL UNIQUE,name TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS shipments (
 id INTEGER PRIMARY KEY AUTOINCREMENT,tracking_number TEXT NOT NULL UNIQUE,sender_customer_id INTEGER,sender_partner_id INTEGER,receiver_customer_id INTEGER,external_partner_id INTEGER,
 origin TEXT,destination TEXT,description TEXT,weight NUMERIC,quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity>0),shipping_fee NUMERIC NOT NULL DEFAULT 0 CHECK(shipping_fee>=0),currency_id INTEGER,
 status_id INTEGER NOT NULL,transfer_id INTEGER,notes TEXT,created_by INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(sender_customer_id) REFERENCES customers(id),FOREIGN KEY(sender_partner_id) REFERENCES external_partners(id),FOREIGN KEY(receiver_customer_id) REFERENCES customers(id),FOREIGN KEY(external_partner_id) REFERENCES external_partners(id),
 FOREIGN KEY(currency_id) REFERENCES currencies(id),FOREIGN KEY(status_id) REFERENCES shipment_statuses(id),FOREIGN KEY(transfer_id) REFERENCES transfers(id),FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL,
 CHECK(sender_customer_id IS NOT NULL OR sender_partner_id IS NOT NULL));
CREATE TABLE IF NOT EXISTS shipment_status_history (
 id INTEGER PRIMARY KEY AUTOINCREMENT,shipment_id INTEGER NOT NULL,status_id INTEGER NOT NULL,location TEXT,notes TEXT,created_by INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(shipment_id) REFERENCES shipments(id) ON DELETE CASCADE,FOREIGN KEY(status_id) REFERENCES shipment_statuses(id),FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL);
CREATE INDEX IF NOT EXISTS idx_shipments_tracking ON shipments(tracking_number);
CREATE INDEX IF NOT EXISTS idx_shipment_status_history ON shipment_status_history(shipment_id,created_at);

CREATE TABLE IF NOT EXISTS invoices (
 id INTEGER PRIMARY KEY AUTOINCREMENT,invoice_number TEXT NOT NULL UNIQUE,customer_id INTEGER,transfer_id INTEGER,shipment_id INTEGER,invoice_date TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 subtotal NUMERIC NOT NULL DEFAULT 0 CHECK(subtotal>=0),discount NUMERIC NOT NULL DEFAULT 0 CHECK(discount>=0),total NUMERIC NOT NULL DEFAULT 0 CHECK(total>=0),currency_id INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'ISSUED',created_by INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(customer_id) REFERENCES customers(id),FOREIGN KEY(transfer_id) REFERENCES transfers(id),FOREIGN KEY(shipment_id) REFERENCES shipments(id),FOREIGN KEY(currency_id) REFERENCES currencies(id),FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL);
CREATE TABLE IF NOT EXISTS invoice_items (
 id INTEGER PRIMARY KEY AUTOINCREMENT,invoice_id INTEGER NOT NULL,description TEXT NOT NULL,quantity NUMERIC NOT NULL DEFAULT 1 CHECK(quantity>0),unit_price NUMERIC NOT NULL DEFAULT 0 CHECK(unit_price>=0),amount NUMERIC NOT NULL DEFAULT 0 CHECK(amount>=0),
 FOREIGN KEY(invoice_id) REFERENCES invoices(id) ON DELETE CASCADE);

CREATE TABLE IF NOT EXISTS notifications (
 id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,title TEXT NOT NULL,message TEXT NOT NULL,notification_type TEXT,transfer_id INTEGER,shipment_id INTEGER,is_read INTEGER NOT NULL DEFAULT 0 CHECK(is_read IN(0,1)),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,FOREIGN KEY(transfer_id) REFERENCES transfers(id),FOREIGN KEY(shipment_id) REFERENCES shipments(id));
CREATE TABLE IF NOT EXISTS audit_logs (
 id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,table_name TEXT NOT NULL,record_id INTEGER,action TEXT NOT NULL,old_values TEXT,new_values TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL);
CREATE INDEX IF NOT EXISTS idx_audit_logs_table_record ON audit_logs(table_name,record_id);

-- Optional reusable commission rules. Actual delivery commission is stored in transfer_deliveries.
CREATE TABLE IF NOT EXISTS partner_fee_rules (
 id INTEGER PRIMARY KEY AUTOINCREMENT,partner_id INTEGER NOT NULL,fee_type TEXT NOT NULL DEFAULT 'DELIVERY_COMMISSION' CHECK(fee_type IN('DELIVERY_COMMISSION','OTHER')),
 calculation_type TEXT NOT NULL CHECK(calculation_type IN('PERCENTAGE','FIXED')),percentage NUMERIC,fixed_amount NUMERIC,currency_id INTEGER,min_amount NUMERIC,max_amount NUMERIC,
 is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN(0,1)),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(partner_id) REFERENCES external_partners(id),FOREIGN KEY(currency_id) REFERENCES currencies(id),
 CHECK((calculation_type='PERCENTAGE' AND percentage IS NOT NULL AND percentage>=0 AND fixed_amount IS NULL) OR (calculation_type='FIXED' AND fixed_amount IS NOT NULL AND fixed_amount>=0 AND percentage IS NULL)));

INSERT OR IGNORE INTO transfer_statuses(code,name,sort_order) VALUES
('PENDING','Pending',1),('PROCESSING','Processing',2),('READY','Ready for Delivery',3),('DELIVERED','Delivered',4),('CANCELLED','Cancelled',5),('RETURNED','Returned',6);
INSERT OR IGNORE INTO shipment_statuses(code,name,sort_order) VALUES
('REGISTERED','Registered',1),('RECEIVED','Received',2),('IN_TRANSIT','In Transit',3),('ARRIVED','Arrived',4),('READY_FOR_DELIVERY','Ready for Delivery',5),('DELIVERED','Delivered',6),('CANCELLED','Cancelled',7),('RETURNED','Returned',8),('LOST','Lost',9);
INSERT OR IGNORE INTO permissions(code,name) VALUES
('TRANSFER_CREATE','Create Transfer'),('TRANSFER_EDIT','Edit Transfer'),('TRANSFER_CANCEL','Cancel Transfer'),('TRANSFER_DELIVER','Deliver Transfer'),
('CUSTOMER_CREATE','Create Customer'),('CUSTOMER_EDIT','Edit Customer'),('PARTNER_VIEW','View Partners'),('PARTNER_BALANCE_VIEW','View Partner Balances'),
('CASHBOX_VIEW','View Cashboxes'),('CASHBOX_TRANSACTION_CREATE','Create Cashbox Transaction'),('EXPENSE_CREATE','Create Expense'),('REVENUE_CREATE','Create Revenue'),
('REPORT_VIEW','View Reports'),('USER_MANAGE','Manage Users'),('SETTINGS_MANAGE','Manage Settings');

COMMIT;
