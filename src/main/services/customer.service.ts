import type { Knex } from 'knex';
import { AppError } from '../../shared/errors';
import type { CustomerDto } from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { SessionService } from '../auth/session.service';
import { withWriteTransaction } from '../db/dialect';
import { CustomerRepository } from '../repositories/customer.repository';
import { ReferenceRepository } from '../repositories/reference.repository';
import { generateUuid } from '../utils/uuid';
import {
  createCustomerSchema,
  searchCustomersSchema,
  updateCustomerSchema
} from '../validators/reference.validator';
import { SyncOutboxService } from './sync/syncOutbox.service';

export class CustomerService {
  constructor(
    private readonly db: Knex,
    private readonly customerRepo: CustomerRepository,
    private readonly refRepo: ReferenceRepository,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly syncOutbox: SyncOutboxService
  ) {}

  async createCustomer(input: unknown): Promise<CustomerDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'CUSTOMER_CREATE');
    const parsed = createCustomerSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const uuid = generateUuid();
      const deviceId = await this.refRepo.getSetting('device_id', trx);
      const id = await this.customerRepo.insert(
        {
          uuid,
          deviceId,
          fullName: parsed.fullName,
          phone: parsed.phone ?? null,
          nationalId: parsed.nationalId ?? null,
          address: parsed.address ?? null,
          notes: parsed.notes ?? null
        },
        trx
      );
      const dto = await this.customerRepo.findById(id, trx);
      if (!dto) throw new AppError('INTERNAL_ERROR', 'Failed to load created customer');

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'customers',
        recordId: id,
        action: 'CREATE',
        newValues: dto
      });
      await this.syncOutbox.enqueue(trx, {
        entityTable: 'customers',
        entityUuid: uuid,
        operation: 'CREATE',
        payload: dto as unknown as Record<string, unknown>
      });

      return dto;
    });
  }

  async updateCustomer(input: unknown): Promise<CustomerDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'CUSTOMER_EDIT');
    const parsed = updateCustomerSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const oldDto = await this.customerRepo.findById(parsed.id, trx);
      if (!oldDto) throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found');

      await this.customerRepo.update(
        parsed.id,
        {
          ...(parsed.fullName !== undefined ? { full_name: parsed.fullName } : {}),
          ...(parsed.phone !== undefined ? { phone: parsed.phone } : {}),
          ...(parsed.nationalId !== undefined ? { national_id: parsed.nationalId } : {}),
          ...(parsed.address !== undefined ? { address: parsed.address } : {}),
          ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
          ...(parsed.isActive !== undefined
            ? { is_active: parsed.isActive ? 1 : 0, deleted_at: parsed.isActive ? null : new Date().toISOString() }
            : {})
        },
        trx
      );

      const newDto = await this.customerRepo.findById(parsed.id, trx);
      if (!newDto) throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found');

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'customers',
        recordId: parsed.id,
        action: 'UPDATE',
        oldValues: oldDto,
        newValues: newDto
      });
      if (newDto.uuid) {
        await this.syncOutbox.enqueue(trx, {
          entityTable: 'customers',
          entityUuid: newDto.uuid,
          operation: 'UPDATE',
          payload: newDto as unknown as Record<string, unknown>
        });
      }

      return newDto;
    });
  }

  async deactivateCustomer(id: number): Promise<CustomerDto> {
    return this.updateCustomer({ id, isActive: false });
  }

  async getCustomerById(id: number): Promise<CustomerDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['CUSTOMER_VIEW', 'CUSTOMER_CREATE', 'CUSTOMER_EDIT']);
    const dto = await this.customerRepo.findById(id);
    if (!dto) throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found');
    return dto;
  }

  async searchCustomers(input: unknown): Promise<PaginatedResult<CustomerDto>> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['CUSTOMER_VIEW', 'CUSTOMER_CREATE', 'CUSTOMER_EDIT']);
    const parsed = searchCustomersSchema.parse(input ?? {});
    return this.customerRepo.search(parsed);
  }
}
