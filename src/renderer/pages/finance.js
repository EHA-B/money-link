(function () {
  'use strict';

  var h = window.testHarness;
  h.renderHeader('finance.html');

  // Cashboxes
  h.bindButton('btn-list-cashboxes', 'cashboxes.list', function () {
    return window.api.cashboxes.list(true);
  });
  h.bindForm('form-create-cashbox', 'cashboxes.create', function (v) {
    return window.api.cashboxes.create(v);
  });
  h.bindForm('form-get-cashbox-balance', 'cashboxes.getBalance', function (v) {
    return window.api.cashboxes.getBalance(v.cashboxId);
  });
  h.bindForm('form-cashbox-movement', 'cashboxes.recordMovement', function (v) {
    return window.api.cashboxes.recordMovement(v);
  });
  h.bindForm('form-cashbox-transfer', 'cashboxes.transfer', function (v) {
    return window.api.cashboxes.transfer(v);
  });
  h.bindForm('form-cashbox-reverse', 'cashboxes.reverseMovement', function (v) {
    return window.api.cashboxes.reverseMovement(v);
  });
  h.bindForm('form-cashbox-statement', 'cashboxes.getStatement', function (v) {
    var filters = {};
    if (v.fromDate) filters.fromDate = v.fromDate;
    if (v.toDate) filters.toDate = v.toDate;
    return window.api.cashboxes.getStatement(v.cashboxId, filters);
  });

  // Partners
  h.bindForm('form-list-partners', 'partners.list', function (v) {
    return window.api.partners.list(v);
  });
  h.bindForm('form-create-partner', 'partners.create', function (v) {
    return window.api.partners.create(v);
  });
  h.bindForm('form-open-partner-account', 'partners.openAccount', function (v) {
    return window.api.partners.openAccount(v);
  });
  h.bindForm('form-partner-balances', 'partners.getBalances', function (v) {
    return window.api.partners.getBalances(v.partnerId);
  });
  h.bindForm('form-partner-movement', 'partners.recordMovement', function (v) {
    return window.api.partners.recordMovement(v);
  });
  h.bindForm('form-partner-reverse', 'partners.reverseMovement', function (v) {
    return window.api.partners.reverseMovement(v);
  });
  h.bindForm('form-partner-statement', 'partners.getStatement', function (v) {
    var filters = {};
    if (v.fromDate) filters.fromDate = v.fromDate;
    if (v.toDate) filters.toDate = v.toDate;
    return window.api.partners.getStatement(v.partnerAccountId, filters);
  });
  h.bindForm('form-create-fee-rule', 'partners.createFeeRule', function (v) {
    return window.api.partners.createFeeRule(v);
  });
  h.bindForm('form-list-fee-rules', 'partners.listFeeRules', function (v) {
    return window.api.partners.listFeeRules(v.partnerId, true);
  });
})();
