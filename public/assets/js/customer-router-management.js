(function () {
  'use strict';
  const API = '/api/customer-routers';
  const $ = id => document.getElementById(id);
  const state = { devices: [], discovered: [], selectedCustomer: null, activeDevice: null, action: null, csrf: '' };
  const modal = () => bootstrap.Modal.getOrCreateInstance($('routerActionModal'));
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const toast = (message, error = false) => {
    if (window.AppToast && window.AppToast[error ? 'error' : 'success']) window.AppToast[error ? 'error' : 'success'](message);
    else alert(message);
  };
  async function request(path, options = {}) {
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    if (options.method && options.method !== 'GET') {
      if (!state.csrf) {
        const tokenResponse = await fetch('/api/csrf-token', { credentials: 'same-origin', cache: 'no-store' });
        const token = await tokenResponse.json();
        state.csrf = token.csrf_token || '';
      }
      if (state.csrf) headers['X-CSRF-Token'] = state.csrf;
      headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(API + path, { credentials: 'same-origin', cache: 'no-store', ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.success === false) throw new Error(data.message || 'Request failed');
    return data;
  }
  function companyQuery() {
    const id = $('companyId').value.trim();
    return id ? '?company_id=' + encodeURIComponent(id) : '';
  }
  function render() {
    const q = $('routerSearch').value.trim().toLowerCase();
    const status = $('routerStatus').value;
    const onlineCount = state.devices.filter(d => String(d.online_status || '').toUpperCase() === 'ONLINE').length;
    $('totalRouters').textContent = state.devices.length;
    $('onlineRouters').textContent = onlineCount;
    $('offlineRouters').textContent = state.devices.length - onlineCount;
    const rows = state.devices.filter(d => {
      const online = String(d.online_status || '').toUpperCase() === 'ONLINE';
      const matchesStatus = status === 'all' || (status === 'online' && online) || (status === 'offline' && !online);
      const matchesSearch = [d.customer_name, d.customer_id, d.manufacturer, d.product_class, d.model_name, d.hardware_version, d.software_version, d.serial_number, d.genieacs_device_id].join(' ').toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
    $('deviceCount').textContent = rows.length + ' / ' + state.devices.length + ' router(s)';
    $('routerRows').innerHTML = rows.length ? rows.map(d => {
      const online = String(d.online_status || '').toUpperCase() === 'ONLINE';
      const caps = d.capabilities || {};
      const capabilityText = caps.configuration === 'ACS_CONFIG_CANDIDATE' ? 'ACS config supported candidate' : caps.configuration === 'PARAMETER_MAP_UNVERIFIED' ? 'Parameter map not verified' : 'Configuration unsupported / unknown';
      const actionDisabled = online ? '' : ' disabled title="Router is not recently reachable through ACS"';
      return '<tr><td><span class="crm-device-title">'+esc(d.customer_name || ('Customer #'+d.customer_id))+'</span><span class="crm-muted">'+esc(d.customer_code || '')+'</span></td><td><span class="crm-device-title">'+esc(d.manufacturer || 'Unknown')+'</span><span class="crm-muted">'+esc(d.model_name || d.product_class || 'Model not reported')+'</span><span class="crm-muted">'+esc([d.hardware_version ? 'HW '+d.hardware_version : '',d.software_version ? 'FW '+d.software_version : ''].filter(Boolean).join(' · '))+'</span><span class="crm-muted">'+esc(capabilityText)+'</span></td><td><span class="crm-muted">'+esc(d.serial_number || 'Serial unavailable')+'</span><span class="crm-muted">'+esc(d.genieacs_device_id)+'</span></td><td>'+esc(d.last_inform ? new Date(d.last_inform).toLocaleString() : 'Never')+'</td><td><span class="crm-status '+(online?'':'offline')+'">'+(online?'ACS Online':String(d.online_status || 'UNKNOWN').toUpperCase() === 'OFFLINE' ? 'ACS Offline' : 'Status Unknown')+'</span></td><td><div class="crm-actions"><button class="btn btn-sm btn-outline-primary" data-action="refresh" data-id="'+d.id+'">Refresh</button><button class="btn btn-sm btn-outline-secondary" data-action="pppoe" data-id="'+d.id+'"'+actionDisabled+'>PPPoE</button><button class="btn btn-sm btn-outline-secondary" data-action="wifi" data-id="'+d.id+'"'+actionDisabled+'>Wi-Fi</button><button class="btn btn-sm btn-outline-dark" data-action="history" data-id="'+d.id+'">History</button></div></td></tr>';
    }).join('') : '<tr><td colspan="6"><div class="crm-empty">'+(state.devices.length ? 'এই ফিল্টারে কোনো রাউটার পাওয়া যায়নি।' : 'কোনো linked router পাওয়া যায়নি। ACS enrollment সম্পন্ন হয়েছে কি না যাচাই করুন।')+'</div></td></tr>';
  }
  async function load() {
    $('routerRows').innerHTML = '<tr><td colspan="6" class="text-center py-5">Loading…</td></tr>';
    try { const data = await request('/devices' + companyQuery()); state.devices = data.devices || []; render(); }
    catch (e) { $('routerRows').innerHTML = '<tr><td colspan="6" class="text-center text-danger py-5">'+esc(e.message)+'</td></tr>'; $('deviceCount').textContent = 'Load failed'; }
  }
  async function discover() {
    $('discoverBtn').disabled = true;
    try {
      const data = await request('/discover');
      state.discovered = data.devices || [];
      $('discoveredDevice').innerHTML = '<option value="">Router নির্বাচন করুন</option>' + state.discovered.map(d => '<option value="'+esc(d.id)+'">'+esc([d.manufacturer,d.model_name || d.product_class,d.hardware_version ? 'HW '+d.hardware_version : '',d.software_version ? 'FW '+d.software_version : '',d.capabilities && d.capabilities.modelFamily ? 'Detected '+d.capabilities.modelFamily : 'Model unclassified',d.capabilities ? 'Web '+d.capabilities.nativeWeb : 'Web unsupported',d.serial_number,d.id].filter(Boolean).join(' · '))+'</option>').join('');
      toast(state.discovered.length + ' ACS device found');
    } catch (e) { toast(e.message, true); }
    finally { $('discoverBtn').disabled = false; }
  }
  async function searchCustomers(q) {
    const company = companyQuery();
    const data = await request('/customers' + (company ? company + '&' : '?') + 'q=' + encodeURIComponent(q));
    $('customerResults').innerHTML = '<div class="crm-suggestion-list">' + (data.customers || []).map(c => '<button class="crm-suggestion" data-customer="'+c.id+'" data-code="'+esc(c.customer_id)+'" data-name="'+esc(c.name)+'"><strong>'+esc(c.name)+'</strong> · '+esc(c.customer_id)+' · '+esc(c.phone || '')+'</button>').join('') + '</div>';
  }
  function openAction(device, action) {
    state.activeDevice = device; state.action = action;
    $('actionTitle').textContent = action === 'pppoe' ? 'Update PPPoE credentials' : 'Update Wi-Fi settings';
    $('actionBody').innerHTML = action === 'pppoe'
      ? '<label class="form-label">PPPoE Username</label><input class="form-control mb-3" id="pppoeUsername" maxlength="128" autocomplete="off"><label class="form-label">New PPPoE Password</label><input class="form-control" id="pppoePassword" type="password" maxlength="128" autocomplete="new-password">'
      : '<label class="form-label">Wi-Fi Network Name (SSID)</label><input class="form-control mb-3" id="wifiSsid" maxlength="32" autocomplete="off"><label class="form-label">New Wi-Fi Password</label><input class="form-control" id="wifiPassword" type="password" minlength="8" maxlength="63" autocomplete="new-password">';
    $('actionSave').hidden = false; $('actionSave').disabled = false; modal().show();
  }
  async function saveAction() {
    const id = state.activeDevice.id;
    let path, body;
    if (state.action === 'pppoe') { path = '/devices/'+id+'/pppoe'; body = { username: $('pppoeUsername').value, password: $('pppoePassword').value }; }
    else { path = '/devices/'+id+'/wifi'; body = { ssid: $('wifiSsid').value, password: $('wifiPassword').value }; }
    $('actionSave').disabled = true;
    try { const data = await request(path, { method: 'POST', body: JSON.stringify(body) }); modal().hide(); toast(data.message || 'Command queued'); await load(); }
    catch (e) { toast(e.message, true); }
    finally { $('actionSave').disabled = false; }
  }
  async function history(device) {
    try {
      const data = await request('/devices/'+device.id+'/history');
      $('actionTitle').textContent = 'Router command history';
      $('actionBody').innerHTML = (data.history || []).length ? '<div class="list-group">'+data.history.map(h => '<div class="list-group-item"><strong>'+esc(h.action)+'</strong><div class="small text-muted">'+esc(new Date(h.created_at).toLocaleString())+' · '+esc(h.result)+' · '+esc(h.task_id || '')+'</div></div>').join('')+'</div>' : '<p class="text-muted">No history yet.</p>';
      $('actionSave').hidden = true; modal().show();
    } catch (e) { toast(e.message, true); }
  }
  async function refreshDevice(device) {
    try { const data = await request('/devices/'+device.id+'/refresh', { method: 'POST', body: '{}' }); toast(data.message || 'Refresh queued'); }
    catch (e) { toast(e.message, true); }
  }
  async function enroll() {
    const company_id = Number($('companyId').value);
    const customer_id = Number($('customerId').value);
    const genieacs_device_id = $('discoveredDevice').value;
    if (!company_id || !customer_id || !genieacs_device_id) return toast('Company, customer and ACS device select করুন', true);
    try { await request('/enroll', { method: 'POST', body: JSON.stringify({ company_id, customer_id, genieacs_device_id }) }); toast('Router linked successfully'); $('customerSearch').value=''; $('customerId').value=''; $('customerResults').innerHTML=''; await load(); }
    catch (e) { toast(e.message, true); }
  }
  document.addEventListener('DOMContentLoaded', () => {
    $('refreshBtn').addEventListener('click', load);
    $('routerSearch').addEventListener('input', render);
    $('routerStatus').addEventListener('change', render);
    $('discoverBtn').addEventListener('click', discover);
    $('enrollBtn').addEventListener('click', enroll);
    $('actionSave').addEventListener('click', saveAction);
    $('routerRows').addEventListener('click', e => {
      const b = e.target.closest('[data-action]'); if (!b) return;
      const device = state.devices.find(d => String(d.id) === b.dataset.id); if (!device) return;
      if (b.dataset.action === 'refresh') refreshDevice(device);
      if (b.dataset.action === 'pppoe' || b.dataset.action === 'wifi') openAction(device, b.dataset.action);
      if (b.dataset.action === 'history') history(device);
    });
    $('customerSearch').addEventListener('input', async e => {
      const q = e.target.value.trim(); $('customerId').value=''; $('enrollBtn').disabled = true;
      if (q.length < 2) { $('customerResults').innerHTML=''; return; }
      try { await searchCustomers(q); } catch (err) { $('customerResults').innerHTML='<small class="text-danger">'+esc(err.message)+'</small>'; }
    });
    $('customerResults').addEventListener('click', e => {
      const b = e.target.closest('[data-customer]'); if (!b) return;
      $('customerId').value = b.dataset.customer; $('customerSearch').value = b.dataset.name+' · '+b.dataset.code;
      $('customerResults').innerHTML=''; $('enrollBtn').disabled = !$('discoveredDevice').value;
    });
    $('discoveredDevice').addEventListener('change', () => { $('enrollBtn').disabled = !($('customerId').value && $('discoveredDevice').value); });
    $('companyId').addEventListener('change', () => { state.selectedCustomer = null; $('customerId').value=''; $('customerSearch').value=''; $('customerResults').innerHTML=''; load(); });
    fetch('/api/auth/permissions', { credentials: 'same-origin', cache: 'no-store' })
      .then(r => r.ok ? r.json() : {})
      .then(data => {
        const role = String(data.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
        if (role === 'super_admin') $('enrollPanel').hidden = false;
      })
      .catch(() => {});
    load();
  });
})();
