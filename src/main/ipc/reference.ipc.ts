import { z } from 'zod';
import { IPC_CHANNELS } from '../../shared/ipc-channels';
import type { BackendContainer } from '../container';
import { booleanFlagSchema, positiveIntSchema } from '../validators/common.validator';
import type { IpcRegisterFn } from './ipcHelper';

const listCategoriesPayload = z.object({
  categoryType: z.enum(['EXPENSE', 'REVENUE']).optional(),
  includeInactive: z.boolean().default(false)
}).optional();

export function registerReferenceAndCustomerIpc(handle: IpcRegisterFn, container: BackendContainer): void {
  const { reference, customer } = container.services;

  handle(IPC_CHANNELS.CURRENCY_CREATE, (payload) => reference.createCurrency(payload));
  handle(IPC_CHANNELS.CURRENCY_UPDATE, (payload) => reference.updateCurrency(payload));
  handle(IPC_CHANNELS.CURRENCY_DEACTIVATE, (payload) => reference.deactivateCurrency(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.CURRENCY_LIST, (payload) => reference.listCurrencies(booleanFlagSchema.parse(payload)));

  handle(IPC_CHANNELS.EXCHANGE_RATE_RECORD, (payload) => reference.recordExchangeRate(payload));
  handle(IPC_CHANNELS.EXCHANGE_RATE_LATEST, (payload) => reference.getLatestExchangeRate(payload));
  handle(IPC_CHANNELS.EXCHANGE_RATE_LIST, (payload) => reference.listExchangeRates(payload));

  handle(IPC_CHANNELS.CATEGORY_CREATE, (payload) => reference.createCategory(payload));
  handle(IPC_CHANNELS.CATEGORY_UPDATE, (payload) => reference.updateCategory(payload));
  handle(IPC_CHANNELS.CATEGORY_DEACTIVATE, (payload) => reference.deactivateCategory(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.CATEGORY_LIST, (payload) => {
    const parsed = listCategoriesPayload.parse(payload);
    return reference.listCategories(parsed?.categoryType, parsed?.includeInactive ?? false);
  });

  handle(IPC_CHANNELS.TRANSFER_STATUS_LIST, () => reference.listTransferStatuses());
  handle(IPC_CHANNELS.SHIPMENT_STATUS_LIST, () => reference.listShipmentStatuses());

  handle(IPC_CHANNELS.CUSTOMER_CREATE, (payload) => customer.createCustomer(payload));
  handle(IPC_CHANNELS.CUSTOMER_UPDATE, (payload) => customer.updateCustomer(payload));
  handle(IPC_CHANNELS.CUSTOMER_DEACTIVATE, (payload) => customer.deactivateCustomer(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.CUSTOMER_GET_BY_ID, (payload) => customer.getCustomerById(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.CUSTOMER_SEARCH, (payload) => customer.searchCustomers(payload));
}
