import type { Knex } from 'knex';
import { AppError } from '../../shared/errors';
import type { ShipmentDto, ShipmentStatusHistoryDto } from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { SessionService } from '../auth/session.service';
import { withWriteTransaction } from '../db/dialect';
import { CashboxRepository } from '../repositories/cashbox.repository';
import { ReferenceRepository } from '../repositories/reference.repository';
import { ShipmentRepository } from '../repositories/shipment.repository';
import { NotificationRepository } from '../repositories/system.repository';
import { UserRepository } from '../repositories/user.repository';
import { runIdempotent } from '../utils/idempotency';
import { compareMoney, toNonNegativeStorageString, toStorageString } from '../utils/money';
import { generateUuid, nextDocumentNumber } from '../utils/uuid';
import {
  createShipmentSchema,
  searchShipmentsSchema,
  updateShipmentStatusSchema
} from '../validators/operations.validator';
import { SyncOutboxService } from './sync/syncOutbox.service';

const SHIPMENT_ALLOWED_TRANSITIONS: Readonly<Record<string, ReadonlyArray<string>>> = {
  REGISTERED: ['RECEIVED', 'CANCELLED'],
  RECEIVED: ['IN_TRANSIT', 'READY_FOR_DELIVERY', 'CANCELLED', 'RETURNED'],
  IN_TRANSIT: ['ARRIVED', 'LOST', 'RETURNED'],
  ARRIVED: ['READY_FOR_DELIVERY', 'RETURNED', 'LOST'],
  READY_FOR_DELIVERY: ['DELIVERED', 'RETURNED', 'CANCELLED', 'LOST'],
  DELIVERED: ['RETURNED'],
  CANCELLED: [],
  RETURNED: [],
  LOST: ['RECEIVED', 'ARRIVED']
};

export interface ShipmentDetailDto {
  shipment: ShipmentDto;
  statusHistory: ShipmentStatusHistoryDto[];
}

export class ShipmentService {
  constructor(
    private readonly db: Knex,
    private readonly shipmentRepo: ShipmentRepository,
    private readonly refRepo: ReferenceRepository,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly syncOutbox: SyncOutboxService,
    private readonly cashboxRepo?: CashboxRepository,
    private readonly notificationRepo?: NotificationRepository,
    private readonly userRepo?: UserRepository
  ) {}

  async createShipment(input: unknown): Promise<ShipmentDetailDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'SHIPMENT_MANAGE');
    const parsed = createShipmentSchema.parse(input);
    if (parsed.cashboxId != null) {
      this.authz.requireAnyPermission(user, ['REVENUE_CREATE', 'CASHBOX_TRANSACTION_CREATE']);
    }

    return withWriteTransaction(this.db, async (trx) => {
      const tenantId = await this.refRepo.getSetting('tenant_id', trx);
      return runIdempotent(
        trx,
        {
          key: parsed.idempotencyKey,
          operation: 'SHIPMENT_CREATE',
          requestPayload: parsed,
          userId: user.id,
          tenantId
        },
        async () => {
          const initialStatus = await this.refRepo.findShipmentStatusByCode('REGISTERED', trx);
          if (!initialStatus) throw new AppError('INTERNAL_ERROR', 'Shipment status REGISTERED missing');

          const deviceId = await this.refRepo.getSetting('device_id', trx);
          const uuid = generateUuid();
          const trackingNumber = await nextDocumentNumber(trx, 'SH');

          let feeDp = 2;
          if (parsed.currencyId != null) {
            const curr = await this.refRepo.findCurrencyById(parsed.currencyId, trx);
            if (!curr || !curr.isActive) throw new AppError('CURRENCY_NOT_FOUND', 'Currency not found or inactive');
            feeDp = curr.decimalPlaces;
          }

          const shippingFeeStr = toNonNegativeStorageString(parsed.shippingFee, feeDp, 'shippingFee');
          if (compareMoney(shippingFeeStr, 0) > 0 && parsed.currencyId == null) {
            throw new AppError('VALIDATION_ERROR', 'currencyId is required when shippingFee > 0');
          }

          const shipmentId = await this.shipmentRepo.insert(
            {
              uuid,
              deviceId,
              trackingNumber,
              senderCustomerId: parsed.senderCustomerId ?? null,
              senderPartnerId: parsed.senderPartnerId ?? null,
              receiverCustomerId: parsed.receiverCustomerId ?? null,
              externalPartnerId: parsed.externalPartnerId ?? null,
              origin: parsed.origin ?? null,
              destination: parsed.destination ?? null,
              description: parsed.description ?? null,
              weight: parsed.weight != null ? toStorageString(parsed.weight, 3) : null,
              quantity: parsed.quantity,
              shippingFee: shippingFeeStr,
              currencyId: parsed.currencyId ?? null,
              statusId: initialStatus.id,
              transferId: parsed.transferId ?? null,
              notes: parsed.notes ?? null,
              createdBy: user.id
            },
            trx
          );

          await this.shipmentRepo.insertStatusHistory(
            {
              shipmentId,
              statusId: initialStatus.id,
              location: parsed.origin ?? null,
              notes: 'Shipment registered',
              createdBy: user.id
            },
            trx
          );

          // Optional cashbox revenue entry for shipping fee
          if (parsed.cashboxId != null && compareMoney(shippingFeeStr, 0) > 0 && this.cashboxRepo) {
            const cashbox = await this.cashboxRepo.findRawById(parsed.cashboxId, trx);
            if (!cashbox) throw new AppError('CASHBOX_NOT_FOUND', 'Cashbox not found');
            if (Number(cashbox.is_active) !== 1) throw new AppError('CASHBOX_INACTIVE', 'Cashbox is inactive');
            if (cashbox.currency_id !== parsed.currencyId) {
              throw new AppError('CURRENCY_MISMATCH', 'Cashbox currency must match shipment fee currency');
            }
            await this.cashboxRepo.insertTransaction(
              {
                uuid: generateUuid(),
                deviceId,
                cashboxId: parsed.cashboxId,
                transactionType: 'REVENUE',
                direction: 'IN',
                amount: shippingFeeStr,
                description: `Shipping fee for ${trackingNumber}`,
                createdBy: user.id
              },
              trx
            );
          }

          const shipment = await this.shipmentRepo.findById(shipmentId, trx);
          if (!shipment) throw new AppError('SHIPMENT_NOT_FOUND', 'Failed to load created shipment');
          const statusHistory = await this.shipmentRepo.getStatusHistory(shipmentId, trx);

          await this.audit.record(trx, {
            userId: user.id,
            tableName: 'shipments',
            recordId: shipmentId,
            action: 'CREATE',
            newValues: shipment
          });
          await this.syncOutbox.enqueue(trx, {
            entityTable: 'shipments',
            entityUuid: uuid,
            operation: 'CREATE',
            payload: shipment as unknown as Record<string, unknown>,
            idempotencyKey: parsed.idempotencyKey
          });

          return { shipment, statusHistory };
        }
      );
    });
  }

  async updateStatus(input: unknown): Promise<ShipmentDetailDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'SHIPMENT_MANAGE');
    const parsed = updateShipmentStatusSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const shipment = await this.shipmentRepo.findById(parsed.shipmentId, trx);
      if (!shipment) throw new AppError('SHIPMENT_NOT_FOUND', 'Shipment not found');

      const currentCode = shipment.statusCode ?? '';
      const allowed = SHIPMENT_ALLOWED_TRANSITIONS[currentCode] ?? [];
      if (!allowed.includes(parsed.statusCode)) {
        throw new AppError(
          'INVALID_SHIPMENT_STATE',
          `Cannot transition shipment from ${currentCode} to ${parsed.statusCode}`
        );
      }

      const targetStatus = await this.refRepo.findShipmentStatusByCode(parsed.statusCode, trx);
      if (!targetStatus) throw new AppError('INTERNAL_ERROR', `Shipment status ${parsed.statusCode} missing`);

      await this.shipmentRepo.updateStatus(shipment.id, targetStatus.id, trx);
      await this.shipmentRepo.insertStatusHistory(
        {
          shipmentId: shipment.id,
          statusId: targetStatus.id,
          location: parsed.location ?? null,
          notes: parsed.notes ?? null,
          createdBy: user.id
        },
        trx
      );

      const updated = await this.shipmentRepo.findById(shipment.id, trx);
      if (!updated) throw new AppError('SHIPMENT_NOT_FOUND', 'Shipment not found');
      const statusHistory = await this.shipmentRepo.getStatusHistory(shipment.id, trx);

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'shipments',
        recordId: shipment.id,
        action: 'STATUS_CHANGE',
        oldValues: { statusCode: currentCode },
        newValues: { statusCode: parsed.statusCode, location: parsed.location ?? null }
      });

      if (
        this.notificationRepo &&
        this.userRepo &&
        ['ARRIVED', 'READY_FOR_DELIVERY', 'DELIVERED', 'LOST'].includes(parsed.statusCode)
      ) {
        const recipientIds = await this.userRepo.listActiveUserIdsByPermissions(
          ['SHIPMENT_MANAGE', 'SHIPMENT_VIEW'],
          trx
        );
        for (const recipientId of recipientIds) {
          await this.notificationRepo.insert(
            {
              userId: recipientId,
              title: `Shipment Status: ${parsed.statusCode}`,
              message: `Shipment ${shipment.trackingNumber} updated to ${parsed.statusCode}${parsed.location ? ` at ${parsed.location}` : ''}.`,
              notificationType: 'SHIPMENT',
              shipmentId: shipment.id
            },
            trx
          );
        }
      }

      return { shipment: updated, statusHistory };
    });
  }

  async getShipmentById(id: number): Promise<ShipmentDetailDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['SHIPMENT_VIEW', 'SHIPMENT_MANAGE']);
    const shipment = await this.shipmentRepo.findById(id);
    if (!shipment) throw new AppError('SHIPMENT_NOT_FOUND', 'Shipment not found');
    const statusHistory = await this.shipmentRepo.getStatusHistory(id);
    return { shipment, statusHistory };
  }

  async searchShipments(input: unknown): Promise<PaginatedResult<ShipmentDto>> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['SHIPMENT_VIEW', 'SHIPMENT_MANAGE']);
    const parsed = searchShipmentsSchema.parse(input ?? {});
    return this.shipmentRepo.search(parsed);
  }
}
