'use strict';

(() => {
  const $ = selector => document.querySelector(selector);
  let csrfToken = '';
  let currentUser = null;
  let devices = [];
  let discovered = [];
  let currentView = 'overview';
  let toastTimer = null;

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  async function api(url, options = {}) {
    const headers = Object.assign({ Accept: 'application/json' }, options.headers || {});
    if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    if (options.method && options.method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken;
    const response = await fetch(url, Object.assign({ credentials: 'same-origin', headers }, options));
    let payload = {};
    try { payload = await response.json(); } catch { payload = {}; }
    if (!response.ok) {
      if (response.status === 401 && url !== '/api/login') showLogin();
      throw new Error(payload.message || 'Request failed. Please try again.');
    }
    return payload;
  }

  function notify(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
  }

  function showLogin() {
    currentUser = null;
    $('#appView').hidden = true;
    $('#loginView').hidden = false;
  }

  function showApp(user) {
    currentUser = user;
    $('#loginView').hidden = true;
    $('#appView').hidden = false;
    $('#userName').textContent = user.displayName || user.username;
    $('#userRole').textContent = user.isSuperAdmin ? 'Super Admin' : 'ISP Account';
    $('#userAvatar').textContent = (user.displayName || user.username || 'A').trim().charAt(0).toUpperCase();
    $('#discoveryNav').hidden = !user.isSuperAdmin;
    $('#companyBar').hidden = !user.isSuperAdmin;
    setView('overview');
    loadDevices();
  }

  function setView(view) {
    if (view === 'discovery' && !currentUser?.isSuperAdmin) view = 'overview';
    currentView = view;
    document.querySelectorAll('.page-view').forEach(node => { node.hidden = node.id !== view + 'View'; });
    document.querySelectorAll('.nav-item').forEach(node => node.classList.toggle('active', node.dataset.view === view));
    const names = { overview: ['Network Overview', 'OVERVIEW'], routers: ['Router Inventory', 'ROUTERS'], discovery: ['ACS Discovery', 'DISCOVERY'] };
    $('#pageTitle').textContent = names[view][0];
    $('#pageCrumb').textContent = names[view][1];
    $('#sidebar').classList.remove('open');
    if (view === 'discovery') loadDiscovery();
    if (view === 'routers') renderRouters();
  }

  function companyQuery() {
    if (!currentUser?.isSuperAdmin) return '';
    const id = Number($('#companyId').value || 0);
    return id > 0 ? '?company_id=' + encodeURIComponent(id) : '';
  }

  async function loadDevices() {
    if (currentUser?.isSuperAdmin && !Number($('#companyId').value || 0)) {
      ['#totalCount', '#onlineCount', '#offlineCount', '#unknownCount'].forEach(selector => { $(selector).textContent = '—'; });
      $('#recentRows').innerHTML = '<tr><td colspan="5" class="empty-cell">Enter a Company ID above to view that ISP\'s routers.</td></tr>';
      $('#routerRows').innerHTML = '<tr><td colspan="6" class="empty-cell">Enter a Company ID above to view that ISP\'s routers.</td></tr>';
      devices = [];
      return;
    }
    $('#recentRows').innerHTML = '<tr><td colspan="5" class="empty-cell">Loading router inventory…</td></tr>';
    $('#routerRows').innerHTML = '<tr><td colspan="6" class="empty-cell">Loading router inventory…</td></tr>';
    try {
      const result = await api('/api/routers/devices' + companyQuery());
      devices = Array.isArray(result.devices) ? result.devices : [];
      const counts = devices.reduce((acc, item) => {
        const status = String(item.online_status || 'UNKNOWN').toUpperCase();
        acc[status] = (acc[status] || 0) + 1;
        return acc;
      }, {});
      $('#totalCount').textContent = devices.length;
      $('#onlineCount').textContent = counts.ONLINE || 0;
      $('#offlineCount').textContent = counts.OFFLINE || 0;
      $('#unknownCount').textContent = counts.UNKNOWN || 0;
      renderRecent();
      renderRouters();
    } catch (error) {
      $('#recentRows').innerHTML = '<tr><td colspan="5" class="empty-cell">' + escapeHtml(error.message) + '</td></tr>';
      $('#routerRows').innerHTML = '<tr><td colspan="6" class="empty-cell">' + escapeHtml(error.message) + '</td></tr>';
      notify(error.message);
    }
  }

  function statusBadge(value) {
    const status = String(value || 'UNKNOWN').toUpperCase();
    const safe = ['ONLINE', 'OFFLINE'].includes(status) ? status : 'UNKNOWN';
    return '<span class="status ' + safe.toLowerCase() + '">' + safe + '</span>';
  }

  function deviceTitle(device) {
    return device.model_name || device.product_class || device.manufacturer || 'Unknown router';
  }

  function customerTitle(device) {
    return device.customer_name || device.customer_code || '—';
  }

  function lastInform(device) {
    if (!device.last_inform) return 'Never reported';
    const date = new Date(device.last_inform);
    return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
  }

  function renderRecent() {
    const rows = devices.slice(0, 6);
    $('#recentRows').innerHTML = rows.length ? rows.map(device => `
      <tr>
        <td><div class="device-cell"><span class="device-icon">⌁</span><span><b>${escapeHtml(deviceTitle(device))}</b><small>${escapeHtml(device.serial_number || device.genieacs_device_id)}</small></span></div></td>
        <td>${escapeHtml(customerTitle(device))}</td>
        <td>${statusBadge(device.online_status)}</td>
        <td>${escapeHtml(lastInform(device))}</td>
        <td><button class="action-button" data-detail="${Number(device.id)}">Details</button></td>
      </tr>`).join('') : '<tr><td colspan="5" class="empty-cell">No routers are linked to this company yet.</td></tr>';
  }

  function renderRouters() {
    const query = String($('#routerSearch').value || '').trim().toLowerCase();
    const filter = String($('#statusFilter').value || '').toUpperCase();
    const filtered = devices.filter(device => {
      const text = [device.model_name, device.product_class, device.manufacturer, device.serial_number,
        device.customer_name, device.customer_code, device.pppoe_username, device.genieacs_device_id].join(' ').toLowerCase();
      return (!query || text.includes(query)) && (!filter || String(device.online_status || 'UNKNOWN').toUpperCase() === filter);
    });
    $('#routerRows').innerHTML = filtered.length ? filtered.map(device => `
      <tr>
        <td><div class="device-cell"><span class="device-icon">⌁</span><span><b>${escapeHtml(deviceTitle(device))}</b><small>${escapeHtml(device.manufacturer || 'Manufacturer unknown')} · ${escapeHtml(device.hardware_version || 'HW —')}</small></span></div></td>
        <td>${escapeHtml(customerTitle(device))}</td>
        <td>${escapeHtml(device.pppoe_username || '—')}</td>
        <td>${statusBadge(device.online_status)}</td>
        <td>${escapeHtml(lastInform(device))}</td>
        <td><button class="action-button" data-detail="${Number(device.id)}">Details</button><button class="action-button" data-refresh="${Number(device.id)}" ${device.online_status !== 'ONLINE' ? 'disabled' : ''}>Refresh</button></td>
      </tr>`).join('') : '<tr><td colspan="6" class="empty-cell">No matching routers found.</td></tr>';
  }

  async function loadDiscovery() {
    if (!currentUser?.isSuperAdmin) return;
    $('#discoveryRows').innerHTML = '<tr><td colspan="5" class="empty-cell">Loading ACS devices…</td></tr>';
    try {
      const result = await api('/api/routers/discover');
      discovered = Array.isArray(result.devices) ? result.devices : [];
      $('#discoveryRows').innerHTML = discovered.length ? discovered.map(device => `
        <tr><td><b>${escapeHtml(device.id)}</b></td><td>${escapeHtml([device.manufacturer, device.model_name || device.product_class].filter(Boolean).join(' / ') || 'Unknown')}</td><td>${escapeHtml(device.serial_number || '—')}</td><td>${escapeHtml(device.last_inform ? new Date(device.last_inform).toLocaleString() : 'Never')}</td><td>${escapeHtml(device.capabilities?.configuration || 'UNKNOWN')} <button class="action-button" data-enroll="${escapeHtml(device.id)}">Enroll</button></td></tr>`).join('') : '<tr><td colspan="5" class="empty-cell">No devices are currently registered with ACS.</td></tr>';
    } catch (error) {
      $('#discoveryRows').innerHTML = '<tr><td colspan="5" class="empty-cell">' + escapeHtml(error.message) + '</td></tr>';
    }
  }


  async function enrollDevice(deviceId) {
    if (!currentUser?.isSuperAdmin) return;
    const companyId = Number(window.prompt('Enter ISP Company ID to assign this router:') || 0);
    if (!companyId) return;
    const query = String(window.prompt('Search customer by name, phone or customer ID:') || '').trim();
    if (query.length < 2) return notify('Enter at least 2 search characters.');
    try {
      const params = new URLSearchParams({ q: query, company_id: String(companyId) });
      const result = await api('/api/routers/customers?' + params.toString());
      const customers = Array.isArray(result.customers) ? result.customers : [];
      if (!customers.length) return notify('No matching customer found in this company.');
      const choices = customers.slice(0, 20).map((customer, index) =>
        (index + 1) + '. ' + customer.name + ' · ' + (customer.phone || '') + ' · ID ' + customer.id
      ).join('\n');
      const selected = Number(window.prompt('Select customer number:\n' + choices) || 0);
      const customer = customers[selected - 1];
      if (!customer) return notify('No customer selected.');
      await api('/api/routers/enroll', {
        method: 'POST',
        body: JSON.stringify({ company_id: companyId, customer_id: customer.id, genieacs_device_id: deviceId })
      });
      notify('Router linked to ' + customer.name + '.');
      await loadDevices();
      await loadDiscovery();
    } catch (error) { notify(error.message); }
  }

  async function showRouter(id) {
    const device = devices.find(item => Number(item.id) === id);
    if (!device) return;
    $('#dialogTitle').textContent = deviceTitle(device);
    $('#dialogBody').innerHTML = `
      <div class="detail-grid">
        <div class="detail-item"><small>Customer</small><b>${escapeHtml(customerTitle(device))}</b></div>
        <div class="detail-item"><small>Connection status</small><b>${statusBadge(device.online_status)}</b></div>
        <div class="detail-item"><small>Manufacturer</small><b>${escapeHtml(device.manufacturer || 'Unknown')}</b></div>
        <div class="detail-item"><small>Model / Product Class</small><b>${escapeHtml(device.model_name || device.product_class || 'Unknown')}</b></div>
        <div class="detail-item"><small>Hardware / Firmware</small><b>${escapeHtml([device.hardware_version, device.software_version].filter(Boolean).join(' / ') || 'Not reported')}</b></div>
        <div class="detail-item"><small>Serial Number</small><b>${escapeHtml(device.serial_number || 'Not reported')}</b></div>
        <div class="detail-item"><small>Last ACS Inform</small><b>${escapeHtml(lastInform(device))}</b></div>
        <div class="detail-item"><small>Configuration Capability</small><b>${escapeHtml(device.capabilities?.configuration || 'UNKNOWN')}</b></div>
        <div class="detail-item"><small>Native Web Access</small><b>${escapeHtml(device.capabilities?.nativeWeb || 'UNSUPPORTED')}</b></div>
        <div class="detail-item"><small>Factory Reset Recovery</small><b>${escapeHtml(device.capabilities?.factoryResetRecovery || 'NOT_GUARANTEED')}</b></div>
      </div>
      <div class="dialog-actions">
        <button class="outline-button" data-history="${id}">View history</button>
        <button class="outline-button" data-refresh="${id}" ${device.online_status !== 'ONLINE' ? 'disabled' : ''}>Refresh device</button>
        <button class="outline-button" data-config="pppoe" data-id="${id}" ${device.online_status !== 'ONLINE' ? 'disabled' : ''}>PPPoE settings</button>
        <button class="outline-button" data-config="wifi" data-id="${id}" ${device.online_status !== 'ONLINE' ? 'disabled' : ''}>Wi-Fi settings</button>
      </div>
      <p class="footnote">Settings are only writable when ACS exposes a verified parameter path for this exact device and firmware.</p>`;
    $('#routerDialog').showModal();
  }

  async function refreshDevice(id) {
    try {
      await api('/api/routers/devices/' + id + '/refresh', { method: 'POST', body: '{}' });
      notify('Refresh task queued. The router must contact ACS to complete it.');
      await loadDevices();
    } catch (error) { notify(error.message); }
  }

  async function showHistory(id) {
    try {
      const result = await api('/api/routers/devices/' + id + '/history');
      const items = Array.isArray(result.history) ? result.history : [];
      $('#dialogBody').insertAdjacentHTML('beforeend', '<div class="history-list"><h3>Router activity</h3>' +
        (items.length ? items.map(item => '<p>' + escapeHtml(item.action) + ' · ' + escapeHtml(item.result) + ' · ' + escapeHtml(new Date(item.created_at).toLocaleString()) + '</p>').join('') : '<p>No activity recorded.</p>') + '</div>');
    } catch (error) { notify(error.message); }
  }

  async function submitConfig(kind, id) {
    const fields = kind === 'pppoe'
      ? [{ name: 'username', label: 'PPPoE username', type: 'text' }, { name: 'password', label: 'PPPoE password', type: 'password' }]
      : [{ name: 'ssid', label: 'Wi-Fi network name', type: 'text' }, { name: 'password', label: 'Wi-Fi password (8–63 characters)', type: 'password' }];
    const values = {};
    for (const field of fields) {
      const value = window.prompt(field.label);
      if (value === null) return;
      values[field.name] = value;
    }
    if (kind === 'pppoe' && (!values.username.trim() || !values.password)) return notify('PPPoE username and password are required.');
    if (kind === 'wifi' && (!values.ssid.trim() || values.ssid.length > 32 || values.password.length < 8 || values.password.length > 63)) return notify('Enter a valid Wi-Fi name and an 8–63 character password.');
    if (!window.confirm('Send these ' + kind.toUpperCase() + ' settings to the router? The current connection may briefly disconnect.')) return;
    try {
      await api('/api/routers/devices/' + id + '/' + kind, { method: 'POST', body: JSON.stringify(values) });
      notify(kind.toUpperCase() + ' update queued. Check router history for progress.');
      await loadDevices();
    } catch (error) { notify(error.message); }
  }

  $('#loginForm').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#loginButton');
    const errorBox = $('#loginError');
    button.disabled = true;
    errorBox.textContent = '';
    try {
      const result = await api('/api/login', {
        method: 'POST',
        body: JSON.stringify({ username: $('#username').value, password: $('#password').value })
      });
      csrfToken = result.csrfToken || '';
      $('#password').value = '';
      showApp(result.user);
    } catch (error) { errorBox.textContent = error.message; }
    finally { button.disabled = false; }
  });

  $('#logoutButton').addEventListener('click', async () => {
    try { await api('/api/logout', { method: 'POST', body: '{}' }); }
    catch (error) { notify(error.message); }
    csrfToken = '';
    showLogin();
  });

  document.querySelectorAll('.nav-item').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
  document.querySelectorAll('[data-open]').forEach(button => button.addEventListener('click', () => setView(button.dataset.open)));
  $('#overviewRefresh').addEventListener('click', loadDevices);
  $('#routerRefresh').addEventListener('click', loadDevices);
  $('#routerSearch').addEventListener('input', renderRouters);
  $('#statusFilter').addEventListener('change', renderRouters);
  $('#companyApply').addEventListener('click', loadDevices);
  $('#discoverButton').addEventListener('click', loadDiscovery);
  $('#menuButton').addEventListener('click', () => $('#sidebar').classList.toggle('open'));

  document.addEventListener('click', event => {
    const detail = event.target.closest('[data-detail]');
    const refresh = event.target.closest('[data-refresh]');
    const history = event.target.closest('[data-history]');
    const config = event.target.closest('[data-config]');
    const enroll = event.target.closest('[data-enroll]');
    if (detail) showRouter(Number(detail.dataset.detail));
    if (refresh) refreshDevice(Number(refresh.dataset.refresh));
    if (history) showHistory(Number(history.dataset.history));
    if (config) submitConfig(config.dataset.config, Number(config.dataset.id));
    if (enroll) enrollDevice(enroll.dataset.enroll);
  });

  async function init() {
    try {
      const session = await api('/api/session');
      csrfToken = session.csrfToken || '';
      if (session.authenticated) showApp(session.user);
      else showLogin();
    } catch { showLogin(); }
  }

  init();
})();
