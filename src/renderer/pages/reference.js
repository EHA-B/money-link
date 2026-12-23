(function () {
  'use strict';

  var h = window.testHarness;
  h.renderHeader('reference.html');

  h.bindButton('btn-transfer-statuses', 'reference.listTransferStatuses', function () {
    return window.api.reference.listTransferStatuses();
  });
  h.bindButton('btn-shipment-statuses', 'reference.listShipmentStatuses', function () {
    return window.api.reference.listShipmentStatuses();
  });

  h.bindButton('btn-list-currencies', 'reference.listCurrencies(false)', function () {
    return window.api.reference.listCurrencies(false);
  });
  h.bindButton('btn-list-currencies-all', 'reference.listCurrencies(true)', function () {
    return window.api.reference.listCurrencies(true);
  });
  h.bindForm('form-create-currency', 'reference.createCurrency', function (v) {
    return window.api.reference.createCurrency(v);
  });
  h.bindForm('form-update-currency', 'reference.updateCurrency', function (v) {
    return window.api.reference.updateCurrency(v);
  });
  h.bindForm('form-deactivate-currency', 'reference.deactivateCurrency', function (v) {
    return window.api.reference.deactivateCurrency(v.id);
  });

  h.bindForm('form-record-rate', 'reference.recordExchangeRate', function (v) {
    return window.api.reference.recordExchangeRate(v);
  });
  h.bindForm('form-latest-rate', 'reference.getLatestExchangeRate', function (v) {
    return window.api.reference.getLatestExchangeRate(v);
  });
  h.bindForm('form-list-rates', 'reference.listExchangeRates', function (v) {
    return window.api.reference.listExchangeRates(v);
  });

  h.bindButton('btn-list-categories', 'reference.listCategories', function () {
    return window.api.reference.listCategories({ includeInactive: true });
  });
  h.bindForm('form-create-category', 'reference.createCategory', function (v) {
    return window.api.reference.createCategory(v);
  });
  h.bindForm('form-deactivate-category', 'reference.deactivateCategory', function (v) {
    return window.api.reference.deactivateCategory(v.id);
  });

  h.bindForm('form-create-customer', 'customers.create', function (v) {
    return window.api.customers.create(v);
  });
  h.bindForm('form-search-customers', 'customers.search', function (v) {
    return window.api.customers.search(v);
  });
  h.bindForm('form-get-customer', 'customers.getById', function (v) {
    return window.api.customers.getById(v.id);
  });
  h.bindForm('form-update-customer', 'customers.update', function (v) {
    return window.api.customers.update(v);
  });
  h.bindForm('form-deactivate-customer', 'customers.deactivate', function (v) {
    return window.api.customers.deactivate(v.id);
  });
})();
