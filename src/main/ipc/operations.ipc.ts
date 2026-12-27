import { IPC_CHANNELS } from '../../shared/ipc-channels';
import type { BackendContainer } from '../container';
import { positiveIntSchema } from '../validators/common.validator';
import type { IpcRegisterFn } from './ipcHelper';

export function registerOperationsIpc(
  handle: IpcRegisterFn,
  containerOrGetter: BackendContainer | (() => BackendContainer)
): void {
  const getContainer =
    typeof containerOrGetter === 'function' ? containerOrGetter : () => containerOrGetter;

  handle(IPC_CHANNELS.TRANSFER_CREATE, (payload) => getContainer().services.transfer.createTransfer(payload));
  handle(IPC_CHANNELS.TRANSFER_GET_BY_ID, (payload) =>
    getContainer().services.transfer.getTransferById(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.TRANSFER_SEARCH, (payload) => getContainer().services.transfer.searchTransfers(payload));
  handle(IPC_CHANNELS.TRANSFER_TRANSITION_STATUS, (payload) =>
    getContainer().services.transfer.transitionStatus(payload)
  );
  handle(IPC_CHANNELS.TRANSFER_CANCEL, (payload) => getContainer().services.transfer.cancelTransfer(payload));
  handle(IPC_CHANNELS.TRANSFER_ADD_CHARGE, (payload) => getContainer().services.transfer.addCharge(payload));
  handle(IPC_CHANNELS.TRANSFER_DELIVER, (payload) => getContainer().services.delivery.deliverTransfer(payload));

  handle(IPC_CHANNELS.SHIPMENT_CREATE, (payload) => getContainer().services.shipment.createShipment(payload));
  handle(IPC_CHANNELS.SHIPMENT_GET_BY_ID, (payload) =>
    getContainer().services.shipment.getShipmentById(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.SHIPMENT_SEARCH, (payload) => getContainer().services.shipment.searchShipments(payload));
  handle(IPC_CHANNELS.SHIPMENT_UPDATE_STATUS, (payload) =>
    getContainer().services.shipment.updateStatus(payload)
  );

  handle(IPC_CHANNELS.INVOICE_CREATE, (payload) => getContainer().services.invoice.createInvoice(payload));
  handle(IPC_CHANNELS.INVOICE_CANCEL, (payload) => getContainer().services.invoice.cancelInvoice(payload));
  handle(IPC_CHANNELS.INVOICE_GET_BY_ID, (payload) =>
    getContainer().services.invoice.getInvoiceById(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.INVOICE_SEARCH, (payload) => getContainer().services.invoice.searchInvoices(payload));
}
