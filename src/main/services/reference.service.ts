import type { Knex } from 'knex';
import { AppError } from '../../shared/errors';
import type {
  CurrencyDto,
  ExchangeRateDto,
  FinancialCategoryDto,
  StatusDto
} from '../../shared/types/domain.types';
import type { PaginatedResult } from '../../shared/types/envelope';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../auth/authorization.service';
import { SessionService } from '../auth/session.service';
import { withWriteTransaction } from '../db/dialect';
import { ReferenceRepository } from '../repositories/reference.repository';
import { toRateString } from '../utils/money';
import { generateUuid } from '../utils/uuid';
import {
  createCategorySchema,
  createCurrencySchema,
  latestExchangeRateSchema,
  listExchangeRatesSchema,
  recordExchangeRateSchema,
  updateCategorySchema,
  updateCurrencySchema
} from '../validators/reference.validator';
import { SyncOutboxService } from './sync/syncOutbox.service';

export class ReferenceService {
  constructor(
    private readonly db: Knex,
    private readonly refRepo: ReferenceRepository,
    private readonly session: SessionService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly syncOutbox: SyncOutboxService
  ) {}

  // Currencies
  async createCurrency(input: unknown): Promise<CurrencyDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'SETTINGS_MANAGE');
    const parsed = createCurrencySchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const existing = await this.refRepo.findCurrencyByCode(parsed.code, trx);
      if (existing) {
        throw new AppError('DUPLICATE_ENTRY', `Currency ${parsed.code} already exists`);
      }
      const uuid = generateUuid();
      const deviceId = await this.refRepo.getSetting('device_id', trx);
      const id = await this.refRepo.insertCurrency(
        {
          uuid,
          deviceId,
          code: parsed.code,
          name: parsed.name,
          symbol: parsed.symbol ?? null,
          decimalPlaces: parsed.decimalPlaces
        },
        trx
      );
      const dto = await this.refRepo.findCurrencyById(id, trx);
      if (!dto) throw new AppError('INTERNAL_ERROR', 'Failed to load created currency');

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'currencies',
        recordId: id,
        action: 'CREATE',
        newValues: dto
      });
      await this.syncOutbox.enqueue(trx, {
        entityTable: 'currencies',
        entityUuid: uuid,
        operation: 'CREATE',
        payload: dto as unknown as Record<string, unknown>
      });

      return dto;
    });
  }

  async updateCurrency(input: unknown): Promise<CurrencyDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'SETTINGS_MANAGE');
    const parsed = updateCurrencySchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const oldDto = await this.refRepo.findCurrencyById(parsed.id, trx);
      if (!oldDto) throw new AppError('CURRENCY_NOT_FOUND', 'Currency not found');

      if (parsed.decimalPlaces !== undefined && parsed.decimalPlaces !== oldDto.decimalPlaces) {
        const inUse = await this.refRepo.isCurrencyInUse(parsed.id, trx);
        if (inUse) {
          throw new AppError(
            'HAS_DEPENDENCIES',
            'Cannot change decimalPlaces for a currency that is already used in transactions or rates'
          );
        }
      }

      await this.refRepo.updateCurrency(
        parsed.id,
        {
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.symbol !== undefined ? { symbol: parsed.symbol } : {}),
          ...(parsed.decimalPlaces !== undefined ? { decimal_places: parsed.decimalPlaces } : {}),
          ...(parsed.isActive !== undefined
            ? { is_active: parsed.isActive ? 1 : 0, deleted_at: parsed.isActive ? null : new Date().toISOString() }
            : {})
        },
        trx
      );
      const newDto = await this.refRepo.findCurrencyById(parsed.id, trx);
      if (!newDto) throw new AppError('CURRENCY_NOT_FOUND', 'Currency not found');

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'currencies',
        recordId: parsed.id,
        action: 'UPDATE',
        oldValues: oldDto,
        newValues: newDto
      });
      if (newDto.uuid) {
        await this.syncOutbox.enqueue(trx, {
          entityTable: 'currencies',
          entityUuid: newDto.uuid,
          operation: 'UPDATE',
          payload: newDto as unknown as Record<string, unknown>
        });
      }
      return newDto;
    });
  }

  async deactivateCurrency(id: number): Promise<CurrencyDto> {
    return this.updateCurrency({ id, isActive: false });
  }

  async listCurrencies(includeInactive = false): Promise<CurrencyDto[]> {
    this.session.requireCurrentUser();
    return this.refRepo.listCurrencies(includeInactive);
  }

  // Exchange rates (append-only history — never mutates existing transfers, Rule 18)
  async recordExchangeRate(input: unknown): Promise<ExchangeRateDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requireAnyPermission(user, ['EXCHANGE_RATE_MANAGE', 'SETTINGS_MANAGE']);
    const parsed = recordExchangeRateSchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const [fromCurr, toCurr] = await Promise.all([
        this.refRepo.findCurrencyById(parsed.fromCurrencyId, trx),
        this.refRepo.findCurrencyById(parsed.toCurrencyId, trx)
      ]);
      if (!fromCurr || !fromCurr.isActive) {
        throw new AppError('CURRENCY_NOT_FOUND', 'Source currency not found or inactive');
      }
      if (!toCurr || !toCurr.isActive) {
        throw new AppError('CURRENCY_NOT_FOUND', 'Destination currency not found or inactive');
      }

      const uuid = generateUuid();
      const deviceId = await this.refRepo.getSetting('device_id', trx);
      const id = await this.refRepo.insertExchangeRate(
        {
          uuid,
          deviceId,
          fromCurrencyId: parsed.fromCurrencyId,
          toCurrencyId: parsed.toCurrencyId,
          rate: toRateString(parsed.rate, 8),
          rateType: parsed.rateType,
          effectiveAt: parsed.effectiveAt ?? new Date().toISOString(),
          createdBy: user.id
        },
        trx
      );
      const dto = await this.refRepo.findExchangeRateById(id, trx);
      if (!dto) throw new AppError('INTERNAL_ERROR', 'Failed to load recorded exchange rate');

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'exchange_rates',
        recordId: id,
        action: 'CREATE',
        newValues: dto
      });
      await this.syncOutbox.enqueue(trx, {
        entityTable: 'exchange_rates',
        entityUuid: uuid,
        operation: 'CREATE',
        payload: dto as unknown as Record<string, unknown>
      });

      return dto;
    });
  }

  async getLatestExchangeRate(input: unknown): Promise<ExchangeRateDto> {
    this.session.requireCurrentUser();
    const parsed = latestExchangeRateSchema.parse(input);
    const rate = await this.refRepo.findLatestExchangeRate(
      parsed.fromCurrencyId,
      parsed.toCurrencyId,
      parsed.rateType
    );
    if (!rate) {
      throw new AppError('EXCHANGE_RATE_NOT_FOUND', 'No exchange rate found for the selected currency pair');
    }
    return rate;
  }

  async listExchangeRates(input: unknown): Promise<PaginatedResult<ExchangeRateDto>> {
    this.session.requireCurrentUser();
    const parsed = listExchangeRatesSchema.parse(input ?? {});
    return this.refRepo.listExchangeRates(parsed);
  }

  // Financial categories
  async createCategory(input: unknown): Promise<FinancialCategoryDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'SETTINGS_MANAGE');
    const parsed = createCategorySchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const uuid = generateUuid();
      const deviceId = await this.refRepo.getSetting('device_id', trx);
      const id = await this.refRepo.insertCategory(
        {
          uuid,
          deviceId,
          name: parsed.name,
          categoryType: parsed.categoryType,
          description: parsed.description ?? null
        },
        trx
      );
      const dto = await this.refRepo.findCategoryById(id, trx);
      if (!dto) throw new AppError('INTERNAL_ERROR', 'Failed to load created category');

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'financial_categories',
        recordId: id,
        action: 'CREATE',
        newValues: dto
      });
      await this.syncOutbox.enqueue(trx, {
        entityTable: 'financial_categories',
        entityUuid: uuid,
        operation: 'CREATE',
        payload: dto as unknown as Record<string, unknown>
      });

      return dto;
    });
  }

  async updateCategory(input: unknown): Promise<FinancialCategoryDto> {
    const user = this.session.requireCurrentUser();
    this.authz.requirePermission(user, 'SETTINGS_MANAGE');
    const parsed = updateCategorySchema.parse(input);

    return withWriteTransaction(this.db, async (trx) => {
      const oldDto = await this.refRepo.findCategoryById(parsed.id, trx);
      if (!oldDto) throw new AppError('NOT_FOUND', 'Financial category not found');

      await this.refRepo.updateCategory(
        parsed.id,
        {
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.description !== undefined ? { description: parsed.description } : {}),
          ...(parsed.isActive !== undefined
            ? { is_active: parsed.isActive ? 1 : 0, deleted_at: parsed.isActive ? null : new Date().toISOString() }
            : {})
        },
        trx
      );
      const newDto = await this.refRepo.findCategoryById(parsed.id, trx);
      if (!newDto) throw new AppError('NOT_FOUND', 'Financial category not found');

      await this.audit.record(trx, {
        userId: user.id,
        tableName: 'financial_categories',
        recordId: parsed.id,
        action: 'UPDATE',
        oldValues: oldDto,
        newValues: newDto
      });
      return newDto;
    });
  }

  async deactivateCategory(id: number): Promise<FinancialCategoryDto> {
    return this.updateCategory({ id, isActive: false });
  }

  async listCategories(categoryType?: 'EXPENSE' | 'REVENUE', includeInactive = false): Promise<FinancialCategoryDto[]> {
    this.session.requireCurrentUser();
    return this.refRepo.listCategories(categoryType, includeInactive);
  }

  // Statuses
  async listTransferStatuses(): Promise<StatusDto[]> {
    this.session.requireCurrentUser();
    return this.refRepo.listTransferStatuses();
  }

  async listShipmentStatuses(): Promise<StatusDto[]> {
    this.session.requireCurrentUser();
    return this.refRepo.listShipmentStatuses();
  }
}
