import type { Knex } from 'knex';
import { AuditService } from './audit/audit.service';
import { AuthorizationService } from './auth/authorization.service';
import { SessionService } from './auth/session.service';
import { CashboxRepository } from './repositories/cashbox.repository';
import { CustomerRepository } from './repositories/customer.repository';
import { InvoiceRepository } from './repositories/invoice.repository';
import { PartnerRepository } from './repositories/partner.repository';
import { ReferenceRepository } from './repositories/reference.repository';
import { ShipmentRepository } from './repositories/shipment.repository';
import { SyncRepository } from './repositories/sync.repository';
import { AuditRepository, NotificationRepository } from './repositories/system.repository';
import { TransferRepository } from './repositories/transfer.repository';
import { UserRepository } from './repositories/user.repository';
import { AuthService } from './services/auth.service';
import { BackupService, type BackupServiceOptions } from './services/backup.service';
import { CashboxService } from './services/cashbox.service';
import { CustomerService } from './services/customer.service';
import { DeliveryService } from './services/delivery.service';
import { InvoiceService } from './services/invoice.service';
import { PartnerService } from './services/partner.service';
import { ReconciliationService } from './services/reconciliation.service';
import { ReferenceService } from './services/reference.service';
import { ShipmentService } from './services/shipment.service';
import { SyncEngineService } from './services/sync/syncEngine.service';
import { SyncOutboxService } from './services/sync/syncOutbox.service';
import { SystemQueryService } from './services/systemQuery.service';
import { TransferService } from './services/transfer.service';

export interface BackendContainer {
  db: Knex;
  session: SessionService;
  authz: AuthorizationService;
  audit: AuditService;
  repositories: {
    user: UserRepository;
    reference: ReferenceRepository;
    customer: CustomerRepository;
    partner: PartnerRepository;
    cashbox: CashboxRepository;
    transfer: TransferRepository;
    shipment: ShipmentRepository;
    invoice: InvoiceRepository;
    notification: NotificationRepository;
    audit: AuditRepository;
    sync: SyncRepository;
  };
  services: {
    auth: AuthService;
    reference: ReferenceService;
    customer: CustomerService;
    partner: PartnerService;
    cashbox: CashboxService;
    transfer: TransferService;
    delivery: DeliveryService;
    shipment: ShipmentService;
    invoice: InvoiceService;
    reconciliation: ReconciliationService;
    backup: BackupService;
    systemQuery: SystemQueryService;
    syncOutbox: SyncOutboxService;
    syncEngine: SyncEngineService;
  };
}

/**
 * Dependency injection container — zero global singletons.
 * Shared by Electron main process and automated Vitest suites.
 */
export function createBackendContainer(db: Knex, options: BackupServiceOptions = {}): BackendContainer {
  const session = new SessionService();
  const authz = new AuthorizationService();
  const audit = new AuditService();

  const user = new UserRepository(db);
  const reference = new ReferenceRepository(db);
  const customer = new CustomerRepository(db);
  const partner = new PartnerRepository(db);
  const cashbox = new CashboxRepository(db);
  const transfer = new TransferRepository(db);
  const shipment = new ShipmentRepository(db);
  const invoice = new InvoiceRepository(db);
  const notification = new NotificationRepository(db);
  const auditRepo = new AuditRepository(db);
  const sync = new SyncRepository(db);

  const syncOutbox = new SyncOutboxService(sync, reference);
  const syncEngine = new SyncEngineService(db, sync, reference, session, authz, audit);

  return {
    db,
    session,
    authz,
    audit,
    repositories: {
      user,
      reference,
      customer,
      partner,
      cashbox,
      transfer,
      shipment,
      invoice,
      notification,
      audit: auditRepo,
      sync
    },
    services: {
      auth: new AuthService(db, user, reference, session, authz, audit),
      reference: new ReferenceService(db, reference, session, authz, audit, syncOutbox),
      customer: new CustomerService(db, customer, reference, session, authz, audit, syncOutbox),
      partner: new PartnerService(db, partner, cashbox, reference, session, authz, audit, syncOutbox),
      cashbox: new CashboxService(db, cashbox, reference, session, authz, audit, syncOutbox),
      transfer: new TransferService(
        db,
        transfer,
        customer,
        partner,
        cashbox,
        reference,
        session,
        authz,
        audit,
        syncOutbox,
        notification,
        user
      ),
      delivery: new DeliveryService(
        db,
        transfer,
        customer,
        partner,
        cashbox,
        reference,
        session,
        authz,
        audit,
        syncOutbox,
        notification,
        user
      ),
      shipment: new ShipmentService(
        db,
        shipment,
        reference,
        session,
        authz,
        audit,
        syncOutbox,
        cashbox,
        notification,
        user
      ),
      invoice: new InvoiceService(db, invoice, reference, session, authz, audit, syncOutbox),
      reconciliation: new ReconciliationService(db, cashbox, partner, transfer, session, authz, invoice, shipment),
      backup: new BackupService(db, session, authz, audit, options),
      systemQuery: new SystemQueryService(auditRepo, notification, session, authz, db, cashbox, partner),
      syncOutbox,
      syncEngine
    }
  };
}
