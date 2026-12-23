(function () {
  'use strict';

  var h = window.testHarness;
  h.renderHeader('index.html');

  h.bindButton('btn-smoke', 'smokeTest', async function () {
    var results = {
      bridgeConnected: Boolean(window.api),
      session: await window.api.auth.getSession(),
      currencies: await window.api.reference.listCurrencies(false),
      transferStatuses: await window.api.reference.listTransferStatuses(),
      syncStatus: await window.api.sync.getStatus(),
      reconcile: await window.api.system.reconcile()
    };
    return { success: true, data: results };
  });

  h.bindButton('btn-session', 'auth.getSession', function () {
    return window.api.auth.getSession();
  });

  h.bindButton('btn-logout', 'auth.logout', function () {
    return window.api.auth.logout();
  });

  h.bindForm('form-login', 'auth.login', function (v) {
    return window.api.auth.login(v);
  });

  h.bindForm('form-change-password', 'auth.changePassword', function (v) {
    return window.api.auth.changePassword(v);
  });

  h.bindButton('btn-list-users', 'users.list', function () {
    return window.api.users.list();
  });

  h.bindButton('btn-list-roles', 'users.listRoles', function () {
    return window.api.users.listRoles();
  });

  h.bindForm('form-create-user', 'users.create', function (v) {
    return window.api.users.create(v);
  });

  h.bindForm('form-update-user', 'users.update', function (v) {
    return window.api.users.update(v);
  });

  h.bindForm('form-deactivate-user', 'users.deactivate', function (v) {
    return window.api.users.deactivate(v.userId);
  });

  h.bindForm('form-assign-roles', 'users.assignRoles', function (v) {
    return window.api.users.assignRoles(v);
  });
})();
