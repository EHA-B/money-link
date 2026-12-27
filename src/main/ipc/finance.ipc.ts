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

export function registerFinanceIpc(
  handle: IpcRegisterFn,
  containerOrGetter: BackendContainer | (() => BackendContainer)
): void {
  const getContainer =
    typeof containerOrGetter === 'function' ? containerOrGetter : () => containerOrGetter;

  handle(IPC_CHANNELS.PARTNER_CREATE, (payload) => getContainer().services.partner.createPartner(payload));
  handle(IPC_CHANNELS.PARTNER_UPDATE, (payload) => getContainer().services.partner.updatePartner(payload));
  handle(IPC_CHANNELS.PARTNER_DEACTIVATE, (payload) =>
    getContainer().services.partner.deactivatePartner(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.PARTNER_GET_BY_ID, (payload) =>
    getContainer().services.partner.getPartnerById(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.PARTNER_LIST, (payload) => getContainer().services.partner.listPartners(payload));
  handle(IPC_CHANNELS.PARTNER_OPEN_ACCOUNT, (payload) =>
    getContainer().services.partner.openPartnerAccount(payload)
  );
  handle(IPC_CHANNELS.PARTNER_RECORD_MOVEMENT, (payload) =>
    getContainer().services.partner.recordMovement(payload)
  );
  handle(IPC_CHANNELS.PARTNER_REVERSE_MOVEMENT, (payload) =>
    getContainer().services.partner.reverseMovement(payload)
  );
  handle(IPC_CHANNELS.PARTNER_GET_BALANCES, (payload) =>
    getContainer().services.partner.getPartnerBalances(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.PARTNER_GET_STATEMENT, (payload) => {
    const parsed = statementPayloadSchema.parse(payload);
    return getContainer().services.partner.getPartnerStatement(parsed.id, parsed.filters);
  });
  handle(IPC_CHANNELS.PARTNER_FEE_RULE_CREATE, (payload) =>
    getContainer().services.partner.createFeeRule(payload)
  );
  handle(IPC_CHANNELS.PARTNER_FEE_RULE_DEACTIVATE, (payload) =>
    getContainer().services.partner.deactivateFeeRule(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.PARTNER_FEE_RULE_LIST, (payload) => {
    const parsed = feeRuleListPayloadSchema.parse(payload);
    return getContainer().services.partner.listFeeRules(parsed.partnerId, parsed.includeInactive);
  });

  handle(IPC_CHANNELS.CASHBOX_CREATE, (payload) => getContainer().services.cashbox.createCashbox(payload));
  handle(IPC_CHANNELS.CASHBOX_UPDATE, (payload) => getContainer().services.cashbox.updateCashbox(payload));
  handle(IPC_CHANNELS.CASHBOX_DEACTIVATE, (payload) =>
    getContainer().services.cashbox.deactivateCashbox(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.CASHBOX_LIST, (payload) =>
    getContainer().services.cashbox.listCashboxes(booleanFlagSchema.parse(payload))
  );
  handle(IPC_CHANNELS.CASHBOX_GET_BALANCE, (payload) =>
    getContainer().services.cashbox.getCashboxBalance(positiveIntSchema.parse(payload))
  );
  handle(IPC_CHANNELS.CASHBOX_RECORD_MOVEMENT, (payload) =>
    getContainer().services.cashbox.recordMovement(payload)
  );
  handle(IPC_CHANNELS.CASHBOX_TRANSFER, (payload) =>
    getContainer().services.cashbox.transferBetweenCashboxes(payload)
  );
  handle(IPC_CHANNELS.CASHBOX_REVERSE_MOVEMENT, (payload) =>
    getContainer().services.cashbox.reverseMovement(payload)
  );
  handle(IPC_CHANNELS.CASHBOX_GET_STATEMENT, (payload) => {
    const parsed = statementPayloadSchema.parse(payload);
    return getContainer().services.cashbox.getStatement(parsed.id, parsed.filters);
  });
}
