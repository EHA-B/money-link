import type { Knex } from 'knex';
import Decimal from 'decimal.js';
import { AppError } from '../../shared/errors';
import type { InvoiceDto } from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { SessionService } from '../auth/session.service';
import { withWriteTransaction } from '../db/dialect';
import { InvoiceRepository } from '../repositories/invoice.repository';
import { ReferenceRepository } from '../repositories/reference.repository';
import { compareMoney, mulMoney, subMoney, toStorageString } from '../utils/money';
import { generateInvoiceNumber, generateUuid } from '../utils/uuid';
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
      const currency = await this.refRepo.findCurrencyById(parsed.currencyId, trx);
      if (!currency || !currency.isActive) {
        throw new AppError('CURRENCY_NOT_FOUND', 'Currency not found or inactive');
      }
      const dp = currency.decimalPlaces;

      let subtotalDec = new Decimal(0);
      const computedItems = parsed.items.map((item) => {
        const lineAmount = mulMoney(item.quantity, item.unitPrice, dp);
        subtotalDec = subtotalDec.plus(lineAmount);
        return {
          description: item.description,
          quantity: toStorageString(item.quantity, 3),
          unitPrice: toStorageString(item.unitPrice, dp),
          amount: toStorageString(lineAmount, dp)
        };
      });

      const subtotalStr = toStorageString(subtotalDec, dp);
      const discountStr = toStorageString(parsed.discount, dp);
      if (compareMoney(discountStr, subtotalStr) > 0) {
        throw new AppError('VALIDATION_ERROR', 'Discount cannot exceed invoice subtotal');
      }
      const totalStr = toStorageString(subMoney(subtotalStr, discountStr, dp), dp);

      const uuid = generateUuid();
      const deviceId = await this.refRepo.getSetting('device_id', trx);
      const invoiceId = await this.invoiceRepo.insert(
        {
          uuid,
          deviceId,
          invoiceNumber: generateInvoiceNumber(),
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
        payload: dto as unknown as Record<string, unknown>
      });

      return dto;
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
    this.session.requireCurrentUser();
    const dto = await this.invoiceRepo.findById(id, true);
    if (!dto) throw new AppError('INVOICE_NOT_FOUND', 'Invoice not found');
    return dto;
  }

  async searchInvoices(input: unknown): Promise<PaginatedResult<InvoiceDto>> {
    this.session.requireCurrentUser();
    const parsed = searchInvoicesSchema.parse(input ?? {});
    return this.invoiceRepo.search(parsed);
  }
}
