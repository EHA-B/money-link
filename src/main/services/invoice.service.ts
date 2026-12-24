import type { Knex } from 'knex';
import { AppError } from '../../shared/errors';
import type { InvoiceDto } from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { SessionService } from '../auth/session.service';
import { withWriteTransaction } from '../db/dialect';
import { InvoiceRepository } from '../repositories/invoice.repository';
import { ReferenceRepository } from '../repositories/reference.repository';
import { runIdempotent } from '../utils/idempotency';
import {
  compareMoney,
  MoneyDecimal,
  mulMoney,
  subMoney,
  toNonNegativeStorageString,
  toPositiveStorageString,
  toStorageString
} from '../utils/money';
import { generateUuid, nextDocumentNumber } from '../utils/uuid';
import {
  cancelInvoiceSchema,
  createInvoiceSchema,
  searchInvoicesSchema
} from '../validators/operations.validator';
import { SyncOutboxService } from './sync/syncOutbox.service';

export class InvoiceService {
  constructor(
    private readonly db: Knex,
    private readonly invoiceRepo: InvoiceRepository,
    private readonly refRepo: ReferenceRepository,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly syncOutbox: SyncOutboxService
  ) {}

  async createInvoice(input: unknown): Promise<InvoiceDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'INVOICE_MANAGE');
    const parsed = createInvoiceSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const tenantId = await this.refRepo.getSetting('tenant_id', trx);
      return runIdempotent(
        trx,
        {
          key: parsed.idempotencyKey,
          operation: 'INVOICE_CREATE',
          requestPayload: parsed,
          userId: user.id,
          tenantId
        },
        async () => {
          const currency = await this.refRepo.findCurrencyById(parsed.currencyId, trx);
          if (!currency || !currency.isActive) {
            throw new AppError('CURRENCY_NOT_FOUND', 'Currency not found or inactive');
          }
          const dp = currency.decimalPlaces;

          // Round quantity (3 dp) and unitPrice (currency dp) BEFORE multiplying so
          // stored `quantity * unit_price === amount` and `sum(amount) === subtotal` ALWAYS hold.
          let subtotalDec = new MoneyDecimal(0);
          const computedItems = parsed.items.map((item) => {
            const qtyStr = toPositiveStorageString(item.quantity, 3, 'item.quantity');
            const unitPriceStr = toNonNegativeStorageString(item.unitPrice, dp, 'item.unitPrice');
            const lineAmount = mulMoney(qtyStr, unitPriceStr, dp);
            subtotalDec = subtotalDec.plus(lineAmount);
            return {
              description: item.description,
              quantity: qtyStr,
              unitPrice: unitPriceStr,
              amount: toStorageString(lineAmount, dp)
            };
          });

          const subtotalStr = toStorageString(subtotalDec, dp);
          const discountStr = toNonNegativeStorageString(parsed.discount, dp, 'discount');
          if (compareMoney(discountStr, subtotalStr) > 0) {
            throw new AppError('VALIDATION_ERROR', 'Discount cannot exceed invoice subtotal');
          }
          const totalStr = toStorageString(subMoney(subtotalStr, discountStr, dp), dp);

          const uuid = generateUuid();
          const deviceId = await this.refRepo.getSetting('device_id', trx);
          const invoiceNumber = await nextDocumentNumber(trx, 'INV');
          const invoiceId = await this.invoiceRepo.insert(
            {
              uuid,
              deviceId,
              invoiceNumber,
              customerId: parsed.customerId ?? null,
              transferId: parsed.transferId ?? null,
              shipmentId: parsed.shipmentId ?? null,
              subtotal: subtotalStr,
              discount: discountStr,
              total: totalStr,
              currencyId: parsed.currencyId,
              createdBy: user.id
            },
            computedItems,
            trx
          );

          const dto = await this.invoiceRepo.findById(invoiceId, true, trx);
          if (!dto) throw new AppError('INVOICE_NOT_FOUND', 'Failed to load created invoice');

          await this.audit.record(trx, {
            userId: user.id,
            tableName: 'invoices',
            recordId: invoiceId,
            action: 'CREATE',
            newValues: dto
          });
          await this.syncOutbox.enqueue(trx, {
            entityTable: 'invoices',
            entityUuid: uuid,
            operation: 'CREATE',
            payload: dto as unknown as Record<string, unknown>,
            idempotencyKey: parsed.idempotencyKey
          });

          return dto;
        }
      );
    });
  }

  async cancelInvoice(input: unknown): Promise<InvoiceDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'INVOICE_MANAGE');
    const parsed = cancelInvoiceSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const existing = await this.invoiceRepo.findById(parsed.invoiceId, false, trx);
      if (!existing) throw new AppError('INVOICE_NOT_FOUND', 'Invoice not found');
      if (existing.status === 'CANCELLED') {
        throw new AppError('INVALID_INVOICE_STATE', 'Invoice is already cancelled');
      }

      await this.invoiceRepo.updateStatus(existing.id, 'CANCELLED', trx);
      const updated = await this.invoiceRepo.findById(existing.id, true, trx);
      if (!updated) throw new AppError('INVOICE_NOT_FOUND', 'Invoice not found');

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'invoices',
        recordId: existing.id,
        action: 'CANCEL',
        oldValues: { status: existing.status },
        newValues: { status: 'CANCELLED', reason: parsed.reason }
      });
      return updated;
    });
  }

  async getInvoiceById(id: number): Promise<InvoiceDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['INVOICE_VIEW', 'INVOICE_MANAGE']);
    const dto = await this.invoiceRepo.findById(id, true);
    if (!dto) throw new AppError('INVOICE_NOT_FOUND', 'Invoice not found');
    return dto;
  }

  async searchInvoices(input: unknown): Promise<PaginatedResult<InvoiceDto>> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['INVOICE_VIEW', 'INVOICE_MANAGE']);
    const parsed = searchInvoicesSchema.parse(input ?? {});
    return this.invoiceRepo.search(parsed);
  }
}
