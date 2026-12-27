import { z } from 'zod';
import { IPC_CHANNELS } from '../../shared/ipc-channels';
import type { BackendContainer } from '../container';
import { booleanFlagSchema, positiveIntSchema } from '../validators/common.validator';
import type { IpcRegisterFn } from './ipcHelper';

const listCategoriesPayload = z.object({
  categoryType: z.enum(['EXPENSE', 'REVENUE']).optional(),
  includeInactive: z.boolean().default(false)
}).optional();

export function registerReferenceAndCustomerIpc(
  handle: IpcRegisterFn,
  containerOrGetter: BackendContainer | (() => BackendContainer)
): void {
  const getContainer =
    typeof containerOrGetter === 'function' ? containerOrGetter : () => containerOrGetter;

  handle(IPC_CHANNELS.CURRENCY_CREATE, (payload) => getContainer().services.reference.createCurrency(payload));
  handle(IPC_CHANNELS.CURRENCY_UPDATE, (payload) => getContainer().services.reference.updateCurrency(payload));
  handle(IPC_CHANNELS.CURRENCY_DEACTIVATE, (payload) =>
    getContainer().services.reference.deactivateCurrency(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.CURRENCY_LIST, (payload) =>
    getContainer().services.reference.listCurrencies(booleanFlagSchema.parse(payload))
  );

  handle(IPC_CHANNELS.EXCHANGE_RATE_RECORD, (payload) =>
    getContainer().services.reference.recordExchangeRate(payload)
  );
  handle(IPC_CHANNELS.EXCHANGE_RATE_LATEST, (payload) =>
    getContainer().services.reference.getLatestExchangeRate(payload)
  );
  handle(IPC_CHANNELS.EXCHANGE_RATE_LIST, (payload) =>
    getContainer().services.reference.listExchangeRates(payload)
  );

  handle(IPC_CHANNELS.CATEGORY_CREATE, (payload) => getContainer().services.reference.createCategory(payload));
  handle(IPC_CHANNELS.CATEGORY_UPDATE, (payload) => getContainer().services.reference.updateCategory(payload));
  handle(IPC_CHANNELS.CATEGORY_DEACTIVATE, (payload) =>
    getContainer().services.reference.deactivateCategory(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.CATEGORY_LIST, (payload) => {
    const parsed = listCategoriesPayload.parse(payload);
    return getContainer().services.reference.listCategories(parsed?.categoryType, parsed?.includeInactive ?? false);
  });

  handle(IPC_CHANNELS.TRANSFER_STATUS_LIST, () => getContainer().services.reference.listTransferStatuses());
  handle(IPC_CHANNELS.SHIPMENT_STATUS_LIST, () => getContainer().services.reference.listShipmentStatuses());

  handle(IPC_CHANNELS.CUSTOMER_CREATE, (payload) => getContainer().services.customer.createCustomer(payload));
  handle(IPC_CHANNELS.CUSTOMER_UPDATE, (payload) => getContainer().services.customer.updateCustomer(payload));
  handle(IPC_CHANNELS.CUSTOMER_DEACTIVATE, (payload) =>
    getContainer().services.customer.deactivateCustomer(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.CUSTOMER_GET_BY_ID, (payload) =>
    getContainer().services.customer.getCustomerById(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.CUSTOMER_SEARCH, (payload) => getContainer().services.customer.searchCustomers(payload));
}
