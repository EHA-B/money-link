(function () {
  'use strict';

  var h = window.testHarness;
  h.renderHeader('transfers.html');

  h.bindForm('form-create-transfer', 'transfers.create', function (v) {
    return window.api.transfers.create(v);
  });
  h.bindForm('form-search-transfers', 'transfers.search', function (v) {
    return window.api.transfers.search(v);
  });
  h.bindForm('form-get-transfer', 'transfers.getById', function (v) {
    return window.api.transfers.getById(v.id);
  });
  h.bindForm('form-transition-transfer', 'transfers.transitionStatus', function (v) {
    return window.api.transfers.transitionStatus(v);
  });
  h.bindForm('form-add-charge', 'transfers.addCharge', function (v) {
    return window.api.transfers.addCharge(v);
  });
  h.bindForm('form-deliver-transfer', 'transfers.deliver', function (v) {
    return window.api.transfers.deliver(v);
  });
  h.bindForm('form-cancel-transfer', 'transfers.cancel', function (v) {
    return window.api.transfers.cancel(v);
  });
})();
