import 'package:material_ui/material_ui.dart';
import '../core/api_client.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';
import '../widgets/lang_builder.dart';

String _routerText(dynamic v, [String fallback = '']) {
  if (v == null || v == 'null') return fallback;
  final s = v.toString().trim();
  return s.isEmpty ? fallback : s;
}

class CustomerRouterScreen extends StatefulWidget {
  const CustomerRouterScreen({super.key});
  @override
  State<CustomerRouterScreen> createState() => _CustomerRouterScreenState();
}

class _CustomerRouterScreenState extends State<CustomerRouterScreen> {
  final _companyC = TextEditingController();
  List<Map<String, dynamic>> _devices = [];
  bool _superAdmin = false;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadProfile();
  }

  @override
  void dispose() {
    _companyC.dispose();
    super.dispose();
  }

  Future<void> _loadProfile() async {
    final profile = await ApiClient.getProfile() ?? {};
    if (!mounted) return;
    _superAdmin = _routerText(profile['role']).toLowerCase() == 'super_admin';
    await _load();
  }

  int? get _companyId {
    final id = int.tryParse(_companyC.text.trim());
    return id != null && id > 0 ? id : null;
  }

  Future<void> _load() async {
    if (_superAdmin && _companyId == null) {
      setState(() {
        _devices = [];
        _loading = false;
        _error = tr('সুপার অ্যাডমিন হিসেবে Company ID লিখে Load করুন।', 'Enter a Company ID and load its routers.');
      });
      return;
    }
    setState(() { _loading = true; _error = null; });
    try {
      final rows = await ApiService.customerRouterDevices(companyId: _superAdmin ? _companyId : null);
      if (!mounted) return;
      setState(() { _devices = rows; _loading = false; });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  bool _online(Map<String, dynamic> d) {
    final raw = DateTime.tryParse(_routerText(d['last_inform']));
    return raw != null && DateTime.now().difference(raw).inMinutes < 15;
  }

  void _message(String text, {bool error = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: Text(text),
      backgroundColor: error ? Colors.red.shade700 : null,
    ));
  }

  Future<void> _discoverAndEnroll() async {
    try {
      final found = await ApiService.discoverCustomerRouters();
      if (!mounted) return;
      if (found.isEmpty) {
        _message(tr('ACS-এ কোনো রাউটার পাওয়া যায়নি।', 'No devices found in ACS.'), error: true);
        return;
      }
      final company = TextEditingController(text: _companyC.text);
      final customer = TextEditingController();
      String? deviceId;
      int? customerId;
      List<Map<String, dynamic>> customers = [];
      bool searching = false;
      await showDialog<void>(
        context: context,
        builder: (dialogContext) => StatefulBuilder(
          builder: (context, setDialog) => AlertDialog(
            title: Text(tr('ACS রাউটার Link করুন', 'Link ACS router')),
            content: SizedBox(
              width: 460,
              child: SingleChildScrollView(
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  TextField(controller: company, keyboardType: TextInputType.number,
                    decoration: InputDecoration(labelText: tr('Company ID', 'Company ID'))),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<String>(
                    initialValue: deviceId, isExpanded: true,
                    decoration: InputDecoration(labelText: tr('Discovered Router', 'Discovered Router')),
                    items: found.map((d) {
                      final id = _routerText(d['id']);
                      final label = [_routerText(d['manufacturer'], 'Unknown'), _routerText(d['model_name'], _routerText(d['product_class'], 'Model unknown')), _routerText(d['hardware_version']), _routerText(d['software_version']), _routerText(d['serial_number']), id].where((s) => s.isNotEmpty).join(' · ');
                      return DropdownMenuItem(value: id, child: Text(label, overflow: TextOverflow.ellipsis));
                    }).toList(),
                    onChanged: (v) => setDialog(() => deviceId = v),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: customer,
                    decoration: InputDecoration(labelText: tr('Customer খুঁজুন', 'Search customer'), hintText: tr('নাম / মোবাইল / Customer ID', 'Name / mobile / Customer ID')),
                    onChanged: (v) async {
                      if (v.trim().length < 2) { setDialog(() { customers = []; customerId = null; }); return; }
                      setDialog(() => searching = true);
                      try {
                        final rows = await ApiService.searchRouterCustomers(v.trim(), companyId: int.tryParse(company.text.trim()));
                        if (!dialogContext.mounted) return;
                        setDialog(() { customers = rows; searching = false; });
                      } catch (_) {
                        if (dialogContext.mounted) setDialog(() => searching = false);
                      }
                    },
                  ),
                  if (searching) const LinearProgressIndicator(),
                  if (customers.isNotEmpty)
                    Container(
                      constraints: const BoxConstraints(maxHeight: 180),
                      margin: const EdgeInsets.only(top: 6),
                      decoration: BoxDecoration(border: Border.all(color: Colors.grey.shade300), borderRadius: BorderRadius.circular(8)),
                      child: ListView(shrinkWrap: true, children: customers.map((c) => ListTile(
                        dense: true,
                        title: Text(_routerText(c['name'])),
                        subtitle: Text('${_routerText(c['customer_id'])} · ${_routerText(c['phone'])}'),
                        onTap: () => setDialog(() {
                          customerId = int.tryParse(c['id'].toString());
                          customer.text = '${_routerText(c['name'])} · ${_routerText(c['customer_id'])}';
                          customers = [];
                        }),
                      )).toList()),
                    ),
                  const SizedBox(height: 8),
                  Text(tr('শুধু Super Admin unassigned ACS device link করতে পারবেন।', 'Only Super Admin can link unassigned ACS devices.'), style: TextStyle(fontSize: 12, color: Colors.grey.shade700)),
                ]),
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(dialogContext), child: Text(tr('বাতিল', 'Cancel'))),
              FilledButton(
                onPressed: deviceId == null || customerId == null || int.tryParse(company.text.trim()) == null ? null : () async {
                  try {
                    await ApiService.enrollCustomerRouter(companyId: int.parse(company.text.trim()), customerId: customerId!, deviceId: deviceId!);
                    if (dialogContext.mounted) Navigator.pop(dialogContext);
                    _message(tr('রাউটার Link হয়েছে', 'Router linked'));
                    _companyC.text = company.text;
                    await _load();
                  } catch (e) {
                    _message(e.toString().replaceFirst('Exception: ', ''), error: true);
                  }
                },
                child: Text(tr('Link করুন', 'Link router')),
              ),
            ],
          ),
        ),
      );
      company.dispose();
      customer.dispose();
    } catch (e) {
      _message(e.toString().replaceFirst('Exception: ', ''), error: true);
    }
  }

  Future<void> _edit(Map<String, dynamic> device, {required bool wifi}) async {
    final id = int.tryParse(device['id'].toString());
    if (id == null) return;
    final first = TextEditingController();
    final second = TextEditingController();
    final saved = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(wifi ? tr('Wi-Fi পরিবর্তন', 'Update Wi-Fi') : tr('PPPoE পরিবর্তন', 'Update PPPoE')),
        content: SizedBox(width: 420, child: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(controller: first, decoration: InputDecoration(labelText: wifi ? 'Wi-Fi SSID' : 'PPPoE Username')),
          const SizedBox(height: 10),
          TextField(controller: second, obscureText: true, decoration: InputDecoration(labelText: wifi ? tr('নতুন Wi-Fi Password', 'New Wi-Fi password') : tr('নতুন PPPoE Password', 'New PPPoE password'))),
        ])),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: Text(tr('বাতিল', 'Cancel'))),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: Text(tr('Queue করুন', 'Queue command'))),
        ],
      ),
    );
    if (saved == true) {
      try {
        final result = wifi
          ? await ApiService.setCustomerRouterWifi(id, first.text.trim(), second.text)
          : await ApiService.setCustomerRouterPppoe(id, first.text.trim(), second.text);
        _message(_routerText(result['message'], tr('কমান্ড Queue হয়েছে', 'Command queued')));
      } catch (e) {
        _message(e.toString().replaceFirst('Exception: ', ''), error: true);
      }
    }
    first.dispose();
    second.dispose();
  }

  Future<void> _history(Map<String, dynamic> device) async {
    try {
      final rows = await ApiService.customerRouterHistory(int.parse(device['id'].toString()));
      if (!mounted) return;
      await showModalBottomSheet<void>(
        context: context, isScrollControlled: true,
        builder: (context) => SafeArea(child: SizedBox(
          height: MediaQuery.of(context).size.height * .65,
          child: Column(children: [
            Padding(padding: const EdgeInsets.all(16), child: Text(tr('Router Command History', 'Router Command History'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold))),
            Expanded(child: rows.isEmpty
              ? Center(child: Text(tr('কোনো History নেই', 'No history found')))
              : ListView.builder(itemCount: rows.length, itemBuilder: (_, i) {
                  final r = rows[i];
                  return ListTile(title: Text(_routerText(r['action'])), subtitle: Text('${_routerText(r['result'])} · ${_routerText(r['created_at'])}\\n${_routerText(r['task_id'])}',));
                })),
          ]),
        )),
      );
    } catch (e) {
      _message(e.toString().replaceFirst('Exception: ', ''), error: true);
    }
  }

  Widget _body() {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null && _devices.isEmpty) {
      return Center(child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text(_error!, textAlign: TextAlign.center),
          const SizedBox(height: 12),
          OutlinedButton(onPressed: _load, child: Text(tr('আবার চেষ্টা করুন', 'Retry'))),
        ]),
      ));
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(12),
        children: [
          if (_superAdmin) ...[
            TextField(controller: _companyC, keyboardType: TextInputType.number,
              decoration: InputDecoration(labelText: tr('Company ID', 'Company ID'), suffixIcon: IconButton(icon: const Icon(Icons.search), onPressed: _load)),
              onSubmitted: (_) => _load()),
            const SizedBox(height: 8),
            FilledButton.icon(onPressed: _discoverAndEnroll, icon: const Icon(Icons.radar), label: Text(tr('ACS Device Discover & Link', 'Discover & Link ACS Device'))),
            const SizedBox(height: 12),
          ],
          if (_devices.isEmpty)
            Padding(padding: const EdgeInsets.all(32), child: Text(tr('কোনো Managed Router পাওয়া যায়নি', 'No managed routers found'), textAlign: TextAlign.center)),
          for (final d in _devices)
            Card(child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  const Icon(Icons.router, color: Colors.blue),
                  const SizedBox(width: 8),
                  Expanded(child: Text(_routerText(d['customer_name'], 'Customer #${_routerText(d['customer_id'])}'), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16))),
                  Chip(label: Text(_online(d) ? 'Online' : _routerText(d['online_status'], 'Unknown')), backgroundColor: _online(d) ? Colors.green.shade50 : Colors.orange.shade50),
                ]),
                Text('${_routerText(d['manufacturer'], 'Unknown')} · ${_routerText(d['model_name'], _routerText(d['product_class'], 'Model unknown'))}'),
                Text('${tr('Hardware', 'Hardware')}: ${_routerText(d['hardware_version'], '-')} · ${tr('Firmware', 'Firmware')}: ${_routerText(d['software_version'], '-')}', style: TextStyle(color: Colors.grey.shade600, fontSize: 12)),
                Builder(builder: (context) {
                  final caps = d['capabilities'] is Map ? Map<String, dynamic>.from(d['capabilities']) : <String, dynamic>{};
                  final config = _routerText(caps['configuration'], 'UNKNOWN');
                  final web = _routerText(caps['nativeWeb'], 'UNSUPPORTED');
                  return Text('${tr('Management', 'Management')}: $config · Web: $web', style: TextStyle(color: Colors.orange.shade800, fontSize: 12));
                }),
                Text('${tr('Serial', 'Serial')}: ${_routerText(d['serial_number'], '-')}', style: TextStyle(color: Colors.grey.shade600, fontSize: 12)),
                Text('${tr('Last Inform', 'Last Inform')}: ${_routerText(d['last_inform'], '-')}', style: TextStyle(color: Colors.grey.shade600, fontSize: 12)),
                const SizedBox(height: 8),
                Wrap(spacing: 8, runSpacing: 6, children: [
                  OutlinedButton.icon(onPressed: () async {
                    try {
                      final result = await ApiService.refreshCustomerRouter(int.parse(d['id'].toString()));
                      _message(_routerText(result['message'], 'Refresh queued'));
                    } catch (e) { _message(e.toString().replaceFirst('Exception: ', ''), error: true); }
                  }, icon: const Icon(Icons.sync, size: 17), label: Text(tr('Refresh', 'Refresh'))),
                  OutlinedButton.icon(onPressed: () => _edit(d, wifi: false), icon: const Icon(Icons.vpn_key, size: 17), label: const Text('PPPoE')),
                  OutlinedButton.icon(onPressed: () => _edit(d, wifi: true), icon: const Icon(Icons.wifi, size: 17), label: Text(tr('Wi-Fi', 'Wi-Fi'))),
                  OutlinedButton.icon(onPressed: () => _history(d), icon: const Icon(Icons.history, size: 17), label: Text(tr('History', 'History'))),
                ]),
              ]),
            )),
          const Padding(padding: EdgeInsets.all(12), child: Text('Remote command applies only when the CPE can contact GenieACS. Factory-reset recovery requires a preconfigured bootstrap path.', style: TextStyle(fontSize: 12, color: Colors.grey))),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return LangBuilder(builder: (_) => AdminScaffold(
      current: 'customer_routers',
      title: tr('গ্রাহকের রাউটার', 'Customer Routers'),
      actions: [IconButton(onPressed: _load, icon: const Icon(Icons.refresh))],
      body: _body(),
    ));
  }
}
