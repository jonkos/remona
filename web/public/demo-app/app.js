(function () {
  'use strict';

  var state = {
    view: 'dashboard',
    nextNumber: 1047,
    invoices: [
      { id: 'INV-1044', client: 'Globex Corporation', issued: 'Mar 12, 2026', amount: 2400, status: 'Paid' },
      { id: 'INV-1045', client: 'Initech LLC', issued: 'Mar 18, 2026', amount: 850, status: 'Draft' },
      { id: 'INV-1046', client: 'Umbrella Co', issued: 'Feb 28, 2026', amount: 5100, status: 'Overdue' },
    ],
  };

  var sandboxKey = '';
  try {
    sandboxKey = new URLSearchParams(window.location.search).get('remona_sandbox') || '';
  } catch (e) {
    sandboxKey = '';
  }

  var VIEW_META = {
    dashboard: { title: 'Dashboard', sub: 'Overview of your invoices and payments.' },
    invoices: { title: 'Invoices', sub: 'Every invoice you have issued, in one place.' },
    new: { title: 'New Invoice', sub: 'Create a draft invoice and send it when ready.' },
    settings: { title: 'Settings', sub: 'Automate reminders and invoice delivery.' },
  };

  function $(sel) {
    return document.querySelector(sel);
  }

  function $$(sel) {
    return Array.prototype.slice.call(document.querySelectorAll(sel));
  }

  function money(n) {
    return '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(text) {
    var el = $('#toast');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () {
      el.classList.add('hidden');
    }, 3200);
  }

  function statusClass(status) {
    if (status === 'Paid') return 'Paid';
    if (status === 'Overdue') return 'Overdue';
    if (status === 'Sent') return 'Sent';
    return 'Draft';
  }

  function renderInvoices(highlightId) {
    var rows = state.invoices
      .map(function (inv) {
        return (
          '<tr' +
          (inv.id === highlightId ? ' class="row-new"' : '') +
          '>' +
          '<td><span class="inv-id">' +
          esc(inv.id) +
          '</span></td>' +
          '<td>' +
          esc(inv.client) +
          '</td>' +
          '<td>' +
          esc(inv.issued) +
          '</td>' +
          '<td><span class="status ' +
          statusClass(inv.status) +
          '">' +
          esc(inv.status) +
          '</span></td>' +
          '<td class="right">' +
          money(inv.amount) +
          '</td>' +
          '</tr>'
        );
      })
      .join('');

    $('#invoices-body').innerHTML = rows;
    $('#recent-body').innerHTML = state.invoices
      .slice(-3)
      .reverse()
      .map(function (inv) {
        return (
          '<tr>' +
          '<td><span class="inv-id">' +
          esc(inv.id) +
          '</span></td>' +
          '<td>' +
          esc(inv.client) +
          '</td>' +
          '<td><span class="status ' +
          statusClass(inv.status) +
          '">' +
          esc(inv.status) +
          '</span></td>' +
          '<td class="right">' +
          money(inv.amount) +
          '</td>' +
          '</tr>'
        );
      })
      .join('');

    $('#invoice-count').textContent =
      state.invoices.length + (state.invoices.length === 1 ? ' invoice' : ' invoices');
    $('#invoice-empty').classList.toggle('hidden', state.invoices.length > 0);
  }

  function setView(view) {
    if (!VIEW_META[view]) return;
    state.view = view;
    ['dashboard', 'invoices', 'new', 'settings'].forEach(function (v) {
      $('#view-' + v).classList.toggle('hidden', v !== view);
    });
    $$('.nav-item').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-view') === view);
    });
    $('#page-title').textContent = VIEW_META[view].title;
    $('#page-sub').textContent = VIEW_META[view].sub;
    if (view === 'new') {
      var first = $('#client');
      if (first) first.focus();
    }
    window.scrollTo(0, 0);
  }

  function resetForm() {
    $('#invoice-form').reset();
    $('#form-error').classList.add('hidden');
    $('#form-error').textContent = '';
  }

  function submitInvoice(e) {
    e.preventDefault();
    var client = $('#client').value.trim();
    var amountRaw = $('#amount').value.replace(/[^0-9.\-]/g, '');
    var amount = parseFloat(amountRaw);
    var err = $('#form-error');

    if (!client) {
      err.textContent = 'Client name is required.';
      err.classList.remove('hidden');
      $('#client').focus();
      return;
    }
    if (!isFinite(amount) || amount <= 0) {
      err.textContent = 'Enter a valid amount greater than 0.';
      err.classList.remove('hidden');
      $('#amount').focus();
      return;
    }
    err.classList.add('hidden');

    var due = $('#due').value;
    var issued = due
      ? new Date(due + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      : new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

    var invoice = {
      id: 'INV-' + state.nextNumber,
      client: client,
      issued: issued,
      amount: amount,
      status: 'Draft',
    };
    state.nextNumber += 1;
    state.invoices.push(invoice);
    renderInvoices(invoice.id);
    resetForm();
    setView('invoices');
    showToast('Invoice created — ' + invoice.id + ' for ' + client);
  }

  function init() {
    if (sandboxKey) {
      var tag = document.querySelector('.logo-tag');
      if (tag) tag.textContent = 'Sandbox ' + sandboxKey.slice(-4);
      document.documentElement.setAttribute('data-remona-sandbox', sandboxKey);
    }
    $$('.nav-item').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setView(btn.getAttribute('data-view'));
      });
    });

    // Buttons anywhere with data-view switch the view.
    document.addEventListener('click', function (e) {
      var target = e.target && e.target.closest ? e.target.closest('[data-view]') : null;
      if (!target) return;
      if (target.classList.contains('nav-item')) return; // already handled
      setView(target.getAttribute('data-view'));
    });

    $('#invoice-form').addEventListener('submit', submitInvoice);

    $('#save-settings').addEventListener('click', function () {
      showToast('Settings saved');
    });

    $('#due').value = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

    renderInvoices();
    setView('dashboard');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
