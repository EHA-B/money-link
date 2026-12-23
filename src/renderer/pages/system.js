(function () {
  'use strict';

  var h = window.testHarness;
  h.renderHeader('system.html');

  h.bindButton('btn-reconcile', 'system.reconcile', function () {
    return window.api.system.reconcile();
  });
  h.bindForm('form-create-backup', 'system.createBackup', function (v) {
    return window.api.system.createBackup(v.targetPath);
  });
  h.bindForm('form-verify-backup', 'system.verifyBackup', function (v) {
    return window.api.system.verifyBackup(v.backupPath);
  });

  h.bindForm('form-list-audits', 'system.listAuditLogs', function (v) {
    return window.api.system.listAuditLogs(v);
  });
  h.bindButton('btn-list-notifications', 'system.listNotifications(false)', function () {
    return window.api.system.listNotifications(false);
  });
  h.bindButton('btn-list-notifications-unread', 'system.listNotifications(true)', function () {
    return window.api.system.listNotifications(true);
  });
  h.bindForm('form-mark-read', 'system.markNotificationRead', function (v) {
    return window.api.system.markNotificationRead(v.id);
  });

  h.bindButton('btn-sync-status', 'sync.getStatus', function () {
    return window.api.sync.getStatus();
  });
  h.bindButton('btn-sync-push', 'sync.push', function () {
    return window.api.sync.push();
  });
  h.bindButton('btn-sync-pull', 'sync.pull', function () {
    return window.api.sync.pull();
  });
  h.bindButton('btn-sync-conflicts', 'sync.listConflicts', function () {
    return window.api.sync.listConflicts(true);
  });
  h.bindForm('form-set-edition', 'sync.setEdition', function (v) {
    return window.api.sync.setEdition(v);
  });
  h.bindForm('form-resolve-conflict', 'sync.resolveConflict', function (v) {
    return window.api.sync.resolveConflict(v);
  });
})();
