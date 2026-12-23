(function () {
  'use strict';

  var NAV_ITEMS = [
    { href: 'index.html', label: 'Connection & Auth/Users' },
    { href: 'reference.html', label: 'Currencies, Rates, Categories, Customers' },
    { href: 'finance.html', label: 'Cashboxes & Partners' },
    { href: 'transfers.html', label: 'Transfers & Deliveries' },
    { href: 'operations.html', label: 'Shipments & Invoices' },
    { href: 'system.html', label: 'System, Audit, Backup & Sync' }
  ];

  function createEl(tag, text) {
    var el = document.createElement(tag);
    if (text !== undefined && text !== null) {
      el.textContent = text;
    }
    return el;
  }

  function renderHeader(activePage) {
    var header = document.getElementById('app-header');
    if (!header) return;
    header.innerHTML = '';

    var nav = document.createElement('nav');
    nav.appendChild(createEl('strong', 'Money Link IPC Test Harness | '));
    NAV_ITEMS.forEach(function (item, idx) {
      var a = document.createElement('a');
      a.href = './' + item.href;
      a.textContent = item.label;
      if (item.href === activePage) {
        a.style.fontWeight = 'bold';
      }
      nav.appendChild(a);
      if (idx < NAV_ITEMS.length - 1) {
        nav.appendChild(document.createTextNode(' | '));
      }
    });
    header.appendChild(nav);

    var statusBar = document.createElement('div');
    statusBar.id = 'status-bar';
    var bridgeConnected = Boolean(window.api);
    var bridgeText = bridgeConnected ? 'CONNECTED' : 'MISSING';
    statusBar.appendChild(createEl('span', 'Preload Bridge (window.api): ' + bridgeText + ' | Session: '));
    var sessionSpan = createEl('span', 'checking...');
    sessionSpan.id = 'session-status';
    statusBar.appendChild(sessionSpan);
    header.appendChild(document.createElement('hr'));
    header.appendChild(statusBar);
    header.appendChild(document.createElement('hr'));

    if (bridgeConnected) {
      refreshSessionStatus();
    } else {
      sessionSpan.textContent = 'Unavailable (window.api not found)';
    }
  }

  async function refreshSessionStatus() {
    var el = document.getElementById('session-status');
    if (!el || !window.api) return;
    try {
      var res = await window.api.auth.getSession();
      if (res && res.success && res.data && res.data.user) {
        var u = res.data.user;
        el.textContent = u.username + ' (roles: ' + (u.roles || []).join(', ') + ')';
      } else {
        el.textContent = 'Not logged in';
      }
    } catch (err) {
      el.textContent = 'Error checking session: ' + (err && err.message ? err.message : String(err));
    }
  }

  function writeOutput(payload) {
    var out = document.getElementById('output');
    if (out) {
      out.textContent = JSON.stringify(payload, null, 2);
    }
  }

  function appendHistory(label, durationMs, ok) {
    var history = document.getElementById('history');
    if (!history) return;
    var li = document.createElement('li');
    li.textContent =
      '[' +
      new Date().toLocaleTimeString() +
      '] ' +
      label +
      ' — ' +
      (ok ? 'OK' : 'ERROR') +
      ' (' +
      durationMs +
      ' ms)';
    history.insertBefore(li, history.firstChild);
  }

  async function callApi(label, requestData, fn) {
    if (!window.api) {
      writeOutput({ action: label, error: 'window.api preload bridge is missing' });
      return null;
    }
    var started = Date.now();
    try {
      var response = await fn();
      var durationMs = Date.now() - started;
      writeOutput({
        action: label,
        durationMs: durationMs,
        request: requestData !== undefined ? requestData : null,
        response: response
      });
      var ok = Boolean(response && response.success !== false);
      appendHistory(label, durationMs, ok);
      if (label.indexOf('auth.') === 0 || label.indexOf('users.') === 0) {
        refreshSessionStatus();
      }
      return response;
    } catch (err) {
      var elapsed = Date.now() - started;
      writeOutput({
        action: label,
        durationMs: elapsed,
        request: requestData !== undefined ? requestData : null,
        thrown: err && err.message ? err.message : String(err)
      });
      appendHistory(label, elapsed, false);
      return null;
    }
  }

  function parseCsvInts(raw) {
    if (!raw || !raw.trim()) return [];
    return raw
      .split(',')
      .map(function (s) {
        return Number(s.trim());
      })
      .filter(function (n) {
        return Number.isInteger(n) && n > 0;
      });
  }

  function getFormValues(form) {
    var data = {};
    var elements = form.querySelectorAll('input, select, textarea');
    elements.forEach(function (el) {
      if (!el.name) return;
      if (el.type === 'checkbox') {
        data[el.name] = el.checked;
        return;
      }
      var raw = typeof el.value === 'string' ? el.value.trim() : '';
      if (raw === '') {
        return;
      }
      var kind = el.getAttribute('data-type') || '';
      if (kind === 'int' || kind === 'number') {
        data[el.name] = Number(raw);
      } else if (kind === 'csv-int') {
        data[el.name] = parseCsvInts(raw);
      } else if (kind === 'bool') {
        data[el.name] = raw === 'true';
      } else {
        data[el.name] = raw;
      }
    });
    return data;
  }

  function bindForm(formId, label, handler) {
    var form = document.getElementById(formId);
    if (!form) return;
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var values = getFormValues(form);
      callApi(label, values, function () {
        return handler(values, form);
      });
    });
  }

  function bindButton(btnId, label, handler) {
    var btn = document.getElementById(btnId);
    if (!btn) return;
    btn.addEventListener('click', function () {
      callApi(label, null, handler);
    });
  }

  window.testHarness = {
    renderHeader: renderHeader,
    refreshSessionStatus: refreshSessionStatus,
    callApi: callApi,
    getFormValues: getFormValues,
    bindForm: bindForm,
    bindButton: bindButton,
    writeOutput: writeOutput
  };
})();
