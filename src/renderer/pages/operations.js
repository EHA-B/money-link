(function () {
  'use strict';

  var h = window.testHarness;
  h.renderHeader('operations.html');

  // Shipments
  h.bindForm('form-create-shipment', 'shipments.create', function (v) {
    return window.api.shipments.create(v);
  });
  h.bindForm('form-search-shipments', 'shipments.search', function (v) {
    return window.api.shipments.search(v);
  });
  h.bindForm('form-get-shipment', 'shipments.getById', function (v) {
    return window.api.shipments.getById(v.id);
  });
  h.bindForm('form-update-shipment-status', 'shipments.updateStatus', function (v) {
    return window.api.shipments.updateStatus(v);
  });

  // Invoices
  h.bindForm('form-create-invoice', 'invoices.create', function (v) {
    var items;
    try {
      items = JSON.parse(v.itemsJson);
    } catch (err) {
      return Promise.resolve({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid Items JSON: ' + err.message }
      });
    }
    var payload = {
      currencyId: v.currencyId,
      discount: v.discount || '0',
      items: items
    };
    if (v.customerId) payload.customerId = v.customerId;
    if (v.transferId) payload.transferId = v.transferId;
    if (v.shipmentId) payload.shipmentId = v.shipmentId;
    return window.api.invoices.create(payload);
  });
  h.bindForm('form-search-invoices', 'invoices.search', function (v) {
    return window.api.invoices.search(v);
  });
  h.bindForm('form-get-invoice', 'invoices.getById', function (v) {
    return window.api.invoices.getById(v.id);
  });
  h.bindForm('form-cancel-invoice', 'invoices.cancel', function (v) {
    return window.api.invoices.cancel(v);
  });
})();
