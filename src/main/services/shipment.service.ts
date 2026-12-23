import type { Knex } from 'knex';
import { AppError } from '../../shared/errors';
import type { ShipmentDto, ShipmentStatusHistoryDto } from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { SessionService } from '../auth/session.service';
import { withWriteTransaction } from '../db/dialect';
import { ReferenceRepository } from '../repositories/reference.repository';
import { ShipmentRepository } from '../repositories/shipment.repository';
import { toStorageString } from '../utils/money';
import { generateTrackingNumber, generateUuid } from '../utils/uuid';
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
    private readonly syncOutbox: SyncOutboxService
  ) {}

  async createShipment(input: unknown): Promise<ShipmentDetailDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'SHIPMENT_MANAGE');
    const parsed = createShipmentSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const initialStatus = await this.refRepo.findShipmentStatusByCode('REGISTERED', trx);
      if (!initialStatus) throw new AppError('INTERNAL_ERROR', 'Shipment status REGISTERED missing');

      const deviceId = await this.refRepo.getSetting('device_id', trx);
      const uuid = generateUuid();
      const trackingNumber = generateTrackingNumber();

      let feeDp = 2;
      if (parsed.currencyId != null) {
        const curr = await this.refRepo.findCurrencyById(parsed.currencyId, trx);
        if (!curr || !curr.isActive) throw new AppError('CURRENCY_NOT_FOUND', 'Currency not found or inactive');
        feeDp = curr.decimalPlaces;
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
          shippingFee: toStorageString(parsed.shippingFee, feeDp),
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
        payload: shipment as unknown as Record<string, unknown>
      });

      return { shipment, statusHistory };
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

      return { shipment: updated, statusHistory };
    });
  }

  async getShipmentById(id: number): Promise<ShipmentDetailDto> {
    this.session.requireCurrentUser();
    const shipment = await this.shipmentRepo.findById(id);
    if (!shipment) throw new AppError('SHIPMENT_NOT_FOUND', 'Shipment not found');
    const statusHistory = await this.shipmentRepo.getStatusHistory(id);
    return { shipment, statusHistory };
  }

  async searchShipments(input: unknown): Promise<PaginatedResult<ShipmentDto>> {
    this.session.requireCurrentUser();
    const parsed = searchShipmentsSchema.parse(input ?? {});
    return this.shipmentRepo.search(parsed);
  }
}
