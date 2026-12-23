import { IPC_CHANNELS } from '../../shared/ipc-channels';
import type { BackendContainer } from '../container';
import { positiveIntSchema } from '../validators/common.validator';
import type { IpcRegisterFn } from './ipcHelper';

export function registerOperationsIpc(handle: IpcRegisterFn, container: BackendContainer): void {
  const { transfer, delivery, shipment, invoice } = container.services;

  handle(IPC_CHANNELS.TRANSFER_CREATE, (payload) => transfer.createTransfer(payload));
  handle(IPC_CHANNELS.TRANSFER_GET_BY_ID, (payload) => transfer.getTransferById(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.TRANSFER_SEARCH, (payload) => transfer.searchTransfers(payload));
  handle(IPC_CHANNELS.TRANSFER_TRANSITION_STATUS, (payload) => transfer.transitionStatus(payload));
  handle(IPC_CHANNELS.TRANSFER_CANCEL, (payload) => transfer.cancelTransfer(payload));
  handle(IPC_CHANNELS.TRANSFER_ADD_CHARGE, (payload) => transfer.addCharge(payload));
  handle(IPC_CHANNELS.TRANSFER_DELIVER, (payload) => delivery.deliverTransfer(payload));

  handle(IPC_CHANNELS.SHIPMENT_CREATE, (payload) => shipment.createShipment(payload));
  handle(IPC_CHANNELS.SHIPMENT_GET_BY_ID, (payload) => shipment.getShipmentById(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.SHIPMENT_SEARCH, (payload) => shipment.searchShipments(payload));
  handle(IPC_CHANNELS.SHIPMENT_UPDATE_STATUS, (payload) => shipment.updateStatus(payload));

  handle(IPC_CHANNELS.INVOICE_CREATE, (payload) => invoice.createInvoice(payload));
  handle(IPC_CHANNELS.INVOICE_CANCEL, (payload) => invoice.cancelInvoice(payload));
  handle(IPC_CHANNELS.INVOICE_GET_BY_ID, (payload) => invoice.getInvoiceById(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.INVOICE_SEARCH, (payload) => invoice.searchInvoices(payload));
}
