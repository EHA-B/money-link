import { z } from 'zod';
import { IPC_CHANNELS } from '../../shared/ipc-channels';
import type { BackendContainer } from '../container';
import { booleanFlagSchema, positiveIntSchema } from '../validators/common.validator';
import type { IpcRegisterFn } from './ipcHelper';

const statementPayloadSchema = z.object({
  id: positiveIntSchema,
  filters: z.unknown().optional()
});

const feeRuleListPayloadSchema = z.object({
  partnerId: positiveIntSchema,
  includeInactive: z.boolean().default(false)
});

export function registerFinanceIpc(handle: IpcRegisterFn, container: BackendContainer): void {
  const { partner, cashbox } = container.services;

  handle(IPC_CHANNELS.PARTNER_CREATE, (payload) => partner.createPartner(payload));
  handle(IPC_CHANNELS.PARTNER_UPDATE, (payload) => partner.updatePartner(payload));
  handle(IPC_CHANNELS.PARTNER_DEACTIVATE, (payload) => partner.deactivatePartner(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.PARTNER_GET_BY_ID, (payload) => partner.getPartnerById(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.PARTNER_LIST, (payload) => partner.listPartners(payload));
  handle(IPC_CHANNELS.PARTNER_OPEN_ACCOUNT, (payload) => partner.openPartnerAccount(payload));
  handle(IPC_CHANNELS.PARTNER_RECORD_MOVEMENT, (payload) => partner.recordMovement(payload));
  handle(IPC_CHANNELS.PARTNER_REVERSE_MOVEMENT, (payload) => partner.reverseMovement(payload));
  handle(IPC_CHANNELS.PARTNER_GET_BALANCES, (payload) => partner.getPartnerBalances(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.PARTNER_GET_STATEMENT, (payload) => {
    const parsed = statementPayloadSchema.parse(payload);
    return partner.getPartnerStatement(parsed.id, parsed.filters);
  });
  handle(IPC_CHANNELS.PARTNER_FEE_RULE_CREATE, (payload) => partner.createFeeRule(payload));
  handle(IPC_CHANNELS.PARTNER_FEE_RULE_DEACTIVATE, (payload) => partner.deactivateFeeRule(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.PARTNER_FEE_RULE_LIST, (payload) => {
    const parsed = feeRuleListPayloadSchema.parse(payload);
    return partner.listFeeRules(parsed.partnerId, parsed.includeInactive);
  });

  handle(IPC_CHANNELS.CASHBOX_CREATE, (payload) => cashbox.createCashbox(payload));
  handle(IPC_CHANNELS.CASHBOX_UPDATE, (payload) => cashbox.updateCashbox(payload));
  handle(IPC_CHANNELS.CASHBOX_DEACTIVATE, (payload) => cashbox.deactivateCashbox(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.CASHBOX_LIST, (payload) => cashbox.listCashboxes(booleanFlagSchema.parse(payload)));
  handle(IPC_CHANNELS.CASHBOX_GET_BALANCE, (payload) => cashbox.getCashboxBalance(positiveIntSchema.parse(payload)));
  handle(IPC_CHANNELS.CASHBOX_RECORD_MOVEMENT, (payload) => cashbox.recordMovement(payload));
  handle(IPC_CHANNELS.CASHBOX_TRANSFER, (payload) => cashbox.transferBetweenCashboxes(payload));
  handle(IPC_CHANNELS.CASHBOX_REVERSE_MOVEMENT, (payload) => cashbox.reverseMovement(payload));
  handle(IPC_CHANNELS.CASHBOX_GET_STATEMENT, (payload) => {
    const parsed = statementPayloadSchema.parse(payload);
    return cashbox.getStatement(parsed.id, parsed.filters);
  });
}
