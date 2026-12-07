import 'dart:async';
import 'package:material_ui/material_ui.dart';
import '../core/format.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class WebModuleScreen extends StatefulWidget {
  final String module;
  const WebModuleScreen({super.key, required this.module});

  @override
  State<WebModuleScreen> createState() => _WebModuleScreenState();
}

class _WebModuleScreenState extends State<WebModuleScreen> {
  final _search = TextEditingController();
  Timer? _debounce;
  List<Map<String, dynamic>> _rows = [];
  List<Map<String, dynamic>> _bandwidthOptions = [];
  List<Map<String, dynamic>> _resellerOptions = [];
  bool _loading = false;
  bool _hasMore = false;
  int _page = 1;
  int _tab = 0;
  String? _error;

  String get _title => (Lang.i.bn ? const { 'other_customers': 'অন্যান্য গ্রাহক', 'bandwidth_items': 'ব্যান্ডউইথ', 'bandwidth_resellers': 'ব্যান্ডউইথ রিসেলার', 'bandwidth_collections': 'ব্যান্ডউইথ কালেকশন', 'support_numbers': 'সাপোর্ট নম্বর', 'amaderbill_numbers': 'আমাদের বিল সাপোর্ট নম্বর', 'package_changes': 'প্যাকেজ পরিবর্তনের অনুরোধ', 'invoices': 'ইনভয়েস', 'reseller_collection': 'রিসেলার কালেকশন', 'tutorial': 'টিউটোরিয়াল' } : const { 'other_customers': 'Other Customers', 'bandwidth_items': 'Bandwidth', 'bandwidth_resellers': 'Bandwidth Reseller', 'bandwidth_collections': 'Bandwidth Collection', 'support_numbers': 'Support Numbers', 'amaderbill_numbers': 'AmaderBill Support Numbers', 'package_changes': 'Package Change Requests', 'invoices': 'Invoices', 'reseller_collection': 'Reseller Collection', 'tutorial': 'Tutorial' })[
    'other_customers': 'Other Customers',
    'bandwidth_items': 'Bandwidth',
    'bandwidth_resellers': 'Bandwidth Reseller',
    'bandwidth_collections': 'Bandwidth Collection',
    'support_numbers': 'Support Numbers',
    'amaderbill_numbers': 'AmaderBill Support Numbers',
    'package_changes': 'Package Change Requests',
    'invoices': 'Invoices',
    'reseller_collection': 'Reseller Collection',
    'tutorial': 'Tutorial',
  }[widget.module] ?? 'Admin';


  String _fieldLabel(String value) {
    const labels = <String, String>{
      'Bandwidth Name': 'ব্যান্ডউইথের নাম',
      'Category': 'ক্যাটাগরি',
      'Rate per Unit': 'প্রতি ইউনিট রেট',
      'Unit (Mbps/Gbps)': 'ইউনিট (Mbps/Gbps)',
      'Status (active/inactive)': 'স্ট্যাটাস (সক্রিয়/নিষ্ক্রিয়)',
      'Reseller Name': 'রিসেলারের নাম',
      'Phone': 'ফোন',
      'NID': 'জাতীয় পরিচয়পত্র',
      'Address': 'ঠিকানা',
      'Email': 'ই-মেইল',
      'Allocated Mbps': 'বরাদ্দ Mbps',
      'Rate per Mbps': 'প্রতি Mbps রেট',
      'Opening Due': 'প্রারম্ভিক বকেয়া',
      'NTTN Info': 'NTTN তথ্য',
      'SCR / Link ID': 'SCR / Link ID',
      'Activation Date (YYYY-MM-DD)': 'সংযোগের তারিখ (YYYY-MM-DD)',
      'Collection Amount': 'কালেকশনের পরিমাণ',
      'Payment Method': 'পেমেন্ট মাধ্যম',
      'Reference No': 'রেফারেন্স নম্বর',
      'Note': 'নোট',
    };
    return Lang.i.bn ? (labels[value] ?? value) : value;
  }

  bool get _canAdd => const {
    'bandwidth_items', 'bandwidth_resellers', 'support_numbers'
  }.contains(widget.module);

  @override
  void initState() {
    super.initState();
    if (widget.module != 'tutorial') _load(reset: true);
    if (widget.module == 'bandwidth_resellers') _loadBandwidthOptions();
    if (widget.module == 'bandwidth_collections') _loadResellerOptions();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  Future<void> _loadBandwidthOptions() async {
    try {
      final d = await ApiService.webModuleList('bandwidth_items');
      final raw = d['data'] is List ? d['data'] as List : const [];
      if (!mounted) return;
      setState(() => _bandwidthOptions =
          raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList());
    } catch (_) {}
  }

  Future<void> _loadResellerOptions() async {
    try {
      final d = await ApiService.webModuleList('bandwidth_resellers');
      final raw = d['data'] is List ? d['data'] as List : const [];
      if (!mounted) return;
      setState(() => _resellerOptions =
          raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList());
    } catch (_) {}
  }

  Future<void> _load({bool reset = false}) async {
    if (_loading) return;
    if (reset) {
      _page = 1;
      _rows = [];
      _hasMore = false;
      _error = null;
    } else if (!_hasMore) {
      return;
    }
    setState(() => _loading = true);
    try {
      final d = await ApiService.webModuleList(
        widget.module,
        search: _search.text.trim(),
        page: _page,
        limit: widget.module == 'other_customers' ? 500 : 100,
      );
      final List raw;
      if (widget.module == 'invoices') {
        raw = d['rows'] is List ? d['rows'] as List : const [];
      } else if (widget.module == 'reseller_collection') {
        raw = d['collections'] is List ? d['collections'] as List : const [];
      } else {
        raw = d['data'] is List ? d['data'] as List : const [];
      }
      final list = raw.whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e)).toList();
      final pagination = d['pagination'] is Map
          ? Map<String, dynamic>.from(d['pagination'])
          : <String, dynamic>{};
      if (!mounted) return;
      setState(() {
        if (reset) {
          _rows = list;
        } else {
          _rows.addAll(list);
        }
        final pages = int.tryParse('${pagination['totalPages'] ?? ''}') ?? 1;
        _hasMore = (widget.module == 'other_customers' ||
            widget.module == 'reseller_collection') && _page < pages;
        _page++;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  String _s(Map<String, dynamic> r, String key, [String fallback = '—']) {
    final v = r[key];
    if (v == null || v.toString().trim().isEmpty) return fallback;
    return v.toString();
  }

  String _money(dynamic value) => '৳${numOf(value).toStringAsFixed(2)}';

  List<Map<String, dynamic>> get _visibleRows {
    if (widget.module == 'invoices') {
      final q = _search.text.trim().toLowerCase();
      if (q.isEmpty) return _rows;
      return _rows.where((r) => [
        r['id'], r['type'], r['message_type'], r['amount'], r['status'],
        r['user_id'], r['customer_id'], r['user_name'], r['name'], r['username'],
        r['company_name']
      ].join(' ').toLowerCase().contains(q)).toList();
    }
    if (widget.module != 'other_customers') return _rows;
    final now = DateTime.now();
    return _rows.where((r) {
      final status = _s(r, 'status', '').toLowerCase();
      final payment = _s(r, 'payment_status', 'unpaid').toLowerCase();
      if (_tab == 0) {
        final created = DateTime.tryParse(_s(r, 'created_at', ''));
        return created != null && created.year == now.year && created.month == now.month;
      }
      if (_tab == 1) return status == 'inactive';
      return payment == 'unpaid' && status != 'inactive';
    }).toList();
  }

  String _rowTitle(Map<String, dynamic> r) {
    switch (widget.module) {
      case 'other_customers':
        return _s(r, 'name', _s(r, 'customer_name'));
      case 'bandwidth_items':
        return _s(r, 'name');
      case 'bandwidth_resellers':
        return _s(r, 'reseller_name');
      case 'bandwidth_collections':
        return _s(r, 'reseller_name');
      case 'support_numbers':
        return _s(r, 'name');
      case 'package_changes':
        return '${_s(r, 'customer_name')} (#${_s(r, 'customer_id')})';
      case 'invoices':
        return '${_s(r, 'user_name', _s(r, 'name'))} · #${_s(r, 'id')}';
      case 'reseller_collection':
        final info = r['name_info'] is Map
            ? Map<String, dynamic>.from(r['name_info'])
            : <String, dynamic>{};
        return _s(info, 'name', 'Customer #${_s(r, 'customer_id')}');
      case 'tutorial':
        return 'Tutorial';
      default:
        return _s(r, 'name');
    }
  }

  String _rowSubtitle(Map<String, dynamic> r) {
    switch (widget.module) {
      case 'other_customers':
        return [
          _s(r, 'customer_id', ''),
          _s(r, 'phone', ''),
          _s(r, 'package_name', ''),
          _s(r, 'status', ''),
          _s(r, 'payment_status', ''),
        ].where((v) => v.isNotEmpty).join(' · ');
      case 'bandwidth_items':
        return '${_s(r, 'category')} · ${_s(r, 'unit_rate', '0')} / ${_s(r, 'unit', 'Mbps')} · ${_s(r, 'status')}';
      case 'bandwidth_resellers':
        return '${_s(r, 'phone')} · ${_s(r, 'bandwidth_name')} · ${_s(r, 'allocated_mbps', '0')} Mbps · Due ${_money(r['due_amount'])}';
      case 'bandwidth_collections':
        return '${_s(r, 'bandwidth_name')} · ${_s(r, 'payment_method')} · ${_money(r['amount'])} · ${_s(r, 'collected_at')}';
      case 'support_numbers':
        return '${_s(r, 'mobile')} · ${_s(r, 'start_time')} - ${_s(r, 'end_time')}';
      case 'package_changes':
        return '${_s(r, 'mobile')} · ${_s(r, 'previous_package')} → ${_s(r, 'requested_package')} · ${_s(r, 'status')}';
      case 'invoices':
        return '${_s(r, 'type')} · ${_s(r, 'message_type')} · ${_money(r['amount'])} · ${_s(r, 'status')}';
      case 'reseller_collection':
        final info = r['name_info'] is Map
            ? Map<String, dynamic>.from(r['name_info'])
            : <String, dynamic>{};
        return '${_s(info, 'pppoe', '')} · ${_s(info, 'area', '')} · ${_money(r['collected'])} · ${_s(r, 'date')}';
      default:
        return '';
    }
  }

  Future<void> _message(String message) async {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _openForm([Map<String, dynamic>? row]) async {
    final fields = <String, TextEditingController>{};
    final specs = switch (widget.module) {
      'bandwidth_items' => const [
        ('name', 'Bandwidth Name'), ('category', 'Category'),
        ('unit_rate', 'Rate per Unit'), ('unit', 'Unit (Mbps/Gbps)'),
        ('status', 'Status (active/inactive)'),
      ],
      'bandwidth_resellers' => const [
        ('reseller_name', 'Reseller Name'), ('phone', 'Phone'),
        ('nid_no', 'NID'), ('address', 'Address'), ('email', 'Email'),
        ('allocated_mbps', 'Allocated Mbps'), ('rate_per_mbps', 'Rate per Mbps'),
        ('due_amount', 'Opening Due'), ('nttn_info', 'NTTN Info'),
        ('scr_or_link_id', 'SCR / Link ID'), ('activation_date', 'Activation Date (YYYY-MM-DD)'),
      ],
      'support_numbers' => const [
        ('name', 'Contact Name'), ('mobile', 'Mobile'),
        ('start_time', 'Start Time (HH:MM)'), ('end_time', 'End Time (HH:MM)'),
      ],
      'bandwidth_collections' => const [
        ('amount', 'Collection Amount'),
        ('payment_method', 'Payment Method'), ('reference_no', 'Reference No'),
        ('note', 'Note'),
      ],
      _ => const <(String, String)>[],
    };
    for (final spec in specs) {
      fields[spec.$1] = TextEditingController(text: row == null ? '' : _s(row, spec.$1, ''));
    }
    if (widget.module == 'bandwidth_items') {
      fields['category']!.text = fields['category']!.text.isEmpty ? 'General' : fields['category']!.text;
      fields['unit']!.text = fields['unit']!.text.isEmpty ? 'Mbps' : fields['unit']!.text;
      fields['status']!.text = fields['status']!.text.isEmpty ? 'active' : fields['status']!.text;
    }
    if (widget.module == 'support_numbers') {
      fields['start_time']!.text = fields['start_time']!.text.isEmpty ? '09:00' : fields['start_time']!.text;
      fields['end_time']!.text = fields['end_time']!.text.isEmpty ? '18:00' : fields['end_time']!.text;
    }
    int? selectedBandwidthId = int.tryParse('${row?['bandwidth_id'] ?? ''}');
    int? selectedResellerId = int.tryParse('${row?['reseller_id'] ?? ''}');
    bool saving = false;
    final ok = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, refresh) => AlertDialog(
          title: Text(row == null ? '${tr('নতুন যোগ করুন','Add')} $_title' : '${tr('এডিট করুন','Edit')} $_title'),
          content: SizedBox(
            width: 460,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (widget.module == 'bandwidth_resellers')
                    DropdownButtonFormField<int>(
                      initialValue: selectedBandwidthId,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: tr('ব্যান্ডউইথ আইটেম (ঐচ্ছিক)','Bandwidth Item (optional)'),
                        border: OutlineInputBorder(),
                      ),
                      items: [
                        DropdownMenuItem<int>(value: null, child: Text(tr('নির্বাচিত নয়','Not selected'))),
                        ..._bandwidthOptions.map((item) => DropdownMenuItem<int>(
                          value: int.tryParse('${item['id']}'),
                          child: Text('${item['name'] ?? 'Bandwidth'}'),
                        )),
                      ],
                      onChanged: (v) => refresh(() => selectedBandwidthId = v),
                    ),
                  if (widget.module == 'bandwidth_resellers') const SizedBox(height: 10),
                  if (widget.module == 'bandwidth_collections')
                    DropdownButtonFormField<int>(
                      initialValue: selectedResellerId,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: tr('ব্যান্ডউইথ রিসেলার','Bandwidth Reseller'),
                        border: OutlineInputBorder(),
                      ),
                      items: _resellerOptions.map((item) => DropdownMenuItem<int>(
                        value: int.tryParse('${item['id']}'),
                        child: Text('${item['reseller_name'] ?? 'Reseller'}'),
                      )).toList(),
                      onChanged: (v) => refresh(() => selectedResellerId = v),
                    ),
                  if (widget.module == 'bandwidth_collections') const SizedBox(height: 10),
                  for (final spec in specs) ...[
                    TextField(
                      controller: fields[spec.$1],
                      maxLines: spec.$1 == 'address' || spec.$1 == 'note' ? 2 : 1,
                      keyboardType: const ['unit_rate','allocated_mbps','rate_per_mbps','due_amount','amount','reseller_id'].contains(spec.$1)
                          ? TextInputType.number
                          : TextInputType.text,
                      decoration: InputDecoration(
                        labelText: _fieldLabel(spec.$2),
                        border: const OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 10),
                  ],
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: saving ? null : () => Navigator.pop(dialogContext, false),
              child: Text(tr('বাতিল','Cancel')),
            ),
            FilledButton(
              onPressed: saving ? null : () async {
                final body = <String, dynamic>{};
                for (final entry in fields.entries) {
                  body[entry.key] = entry.value.text.trim();
                }
                if (widget.module == 'bandwidth_resellers' && selectedBandwidthId != null) {
                  body['bandwidth_id'] = selectedBandwidthId;
                }
                if (widget.module == 'bandwidth_collections') {
                  if (selectedResellerId == null) {
                    _message('একটি Bandwidth Reseller নির্বাচন করুন।');
                    return;
                  }
                  body['reseller_id'] = selectedResellerId;
                }
                for (final k in ['unit_rate','allocated_mbps','rate_per_mbps','due_amount','amount','reseller_id']) {
                  if (body.containsKey(k)) body[k] = num.tryParse('${body[k]}') ?? 0;
                }
                refresh(() => saving = true);
                try {
                  await ApiService.webModuleSave(widget.module, body,
                      id: row == null ? null : int.tryParse('${row['id']}'));
                  if (dialogContext.mounted) Navigator.pop(dialogContext, true);
                } catch (e) {
                  refresh(() => saving = false);
                  _message(e.toString().replaceFirst('Exception: ', ''));
                }
              },
              child: Text(saving ? tr('সংরক্ষণ হচ্ছে…','Saving…') : tr('সেভ','Save')),
            ),
          ],
        ),
      ),
    );
    for (final c in fields.values) {
      c.dispose();
    }
    if (ok == true) _load(reset: true);
  }

  Future<void> _delete(Map<String, dynamic> row) async {
    final id = int.tryParse('${row['id']}') ?? 0;
    if (id <= 0) return;
    final yes = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(tr('রেকর্ড মুছে ফেলবেন?','Delete record?')),
        content: Text(_rowTitle(row)),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(tr('ডিলিট','Delete'))),
        ],
      ),
    );
    if (yes != true) return;
    try {
      await ApiService.webModuleDelete(widget.module, id);
      _load(reset: true);
    } catch (e) {
      _message(e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _packageAction(Map<String, dynamic> row, String action) async {
    final id = int.tryParse('${row['id']}') ?? 0;
    if (id <= 0) return;
    final yes = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(action == 'accepted' ? tr('প্যাকেজ পরিবর্তন অনুমোদন করবেন?','Accept package change?') : tr('প্যাকেজ পরিবর্তন বাতিল করবেন?','Reject package change?')),
        content: Text('${_rowTitle(row)}\n${_s(row, 'requested_package')}'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(action == 'accepted' ? tr('অনুমোদন','Accept') : tr('বাতিল','Reject'))),
        ],
      ),
    );
    if (yes != true) return;
    try {
      await ApiService.decidePackageChange(id, action, _s(row, 'source', 'legacy'));
      _load(reset: true);
    } catch (e) {
      _message(e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _invoiceDetail(Map<String, dynamic> row) async {
    final id = int.tryParse('${row['id']}') ?? 0;
    if (id <= 0) return;
    try {
      final d = await ApiService.webModuleInvoice(id);
      final inv = d['invoice'] is Map ? Map<String, dynamic>.from(d['invoice']) : row;
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text('${tr('ইনভয়েস','Invoice')} #${_s(inv, 'id')}'),
          content: SizedBox(
            width: 420,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final pair in <(String,String)>[
                  (tr('গ্রাহক','Customer'), 'user_name'), (tr('ইউজারনেম','Username'), 'username'),
                  (tr('ধরন','Type'), 'type'), (tr('মেসেজের ধরন','Message Type'), 'message_type'),
                  (tr('পরিমাণ','Amount'), 'amount'), (tr('স্ট্যাটাস','Status'), 'status'),
                  (tr('ইনভয়েসের তারিখ','Invoice Date'), 'invoice_date'), (tr('শেষ তারিখ','Due Date'), 'due_date'),
                  (tr('পরিশোধের তারিখ','Paid Date'), 'paid_date'),
                ])
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Text('${pair.$1}: ${_s(inv, pair.$2)}'),
                  ),
              ],
            ),
          ),
          actions: [TextButton(onPressed: () => Navigator.pop(c), child: Text(tr('বন্ধ করুন','Close')))],
        ),
      );
    } catch (e) {
      _message(e.toString().replaceFirst('Exception: ', ''));
    }
  }

  void _onSearch(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () => _load(reset: true));
  }

  @override
  Widget build(BuildContext context) {
    final rows = _visibleRows;
    return AdminScaffold(
      current: widget.module,
      title: _title,
      actions: [
        IconButton(onPressed: _loading ? null : () => _load(reset: true),
            icon: const Icon(Icons.refresh)),
        if (_canAdd)
          IconButton(onPressed: () => _openForm(), icon: const Icon(Icons.add)),
      ],
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
            child: TextField(
              controller: _search,
              onChanged: _onSearch,
              decoration: InputDecoration(
                hintText: '${tr('খুঁজুন','Search')} $_title',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: _search.text.isEmpty ? null : IconButton(
                  onPressed: () { _search.clear(); _load(reset: true); },
                  icon: const Icon(Icons.close)),
                border: const OutlineInputBorder(),
                isDense: true,
              ),
            ),
          ),
          if (widget.module == 'other_customers')
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              child: SegmentedButton<int>(
                segments: const [
                  ButtonSegment(value: 0, label: Text(tr('এই মাসে নতুন','New This Month'))),
                  ButtonSegment(value: 1, label: Text(tr('নিষ্ক্রিয়','Inactive'))),
                  ButtonSegment(value: 2, label: Text(tr('বকেয়া','Due'))),
                ],
                selected: {_tab},
                onSelectionChanged: (v) => setState(() => _tab = v.first),
              ),
            ),
          if (_loading && _rows.isEmpty)
            const Expanded(child: Center(child: CircularProgressIndicator()))
          else if (_error != null && _rows.isEmpty)
            Expanded(child: Center(child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                Text(_error!, textAlign: TextAlign.center),
                TextButton(onPressed: () => _load(reset: true), child: Text(tr('আবার চেষ্টা করুন','Retry'))),
              ]),
            )))
          else if (widget.module == 'tutorial')
            Expanded(child: ListView(
              children: const [
                _TutorialTile(title: 'মোবাইলে ব্যবহার করার নিয়ম'),
                _TutorialTile(title: 'এডমিন প্যানেল ড্যাশবোর্ড'),
                _TutorialTile(title: 'সাপোর্ট টিউটোরিয়াল'),
                _TutorialTile(title: 'এডমিন প্যানেল টিউটোরিয়াল'),
                _TutorialTile(title: 'এডমিন প্যানেল এরিয়া'),
                _TutorialTile(title: 'MikroTik কনফিগারেশন'),
                Padding(
                  padding: EdgeInsets.all(16),
                  child: Text(tr('এই ভিডিওগুলোর জন্য Web Tutorial-এ একই placeholder YouTube ID দেওয়া আছে। আসল ভিডিও লিংক যোগ না হওয়া পর্যন্ত এখানে ভুল ভিডিও চালানো হবে না.','The Web Tutorial currently uses placeholder YouTube IDs. Videos will remain disabled until real links are added.'),
                    style: TextStyle(color: Colors.orange, fontSize: 13)),
                ),
              ],
            ))
          else
            Expanded(child: RefreshIndicator(
              onRefresh: () => _load(reset: true),
              child: ListView.separated(
                physics: const AlwaysScrollableScrollPhysics(),
                itemCount: rows.length + (_hasMore ? 1 : 0),
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (context, i) {
                  if (i >= rows.length) {
                    return Center(child: TextButton(
                      onPressed: _loading ? null : () => _load(),
                      child: Text(tr('আরও দেখুন','Load More')),
                    ));
                  }
                  final row = rows[i];
                  final canDelete = const {'bandwidth_items','bandwidth_resellers','support_numbers'}.contains(widget.module);
                  final actions = <PopupMenuEntry<String>>[];
                  if (widget.module == 'bandwidth_items') {
                    actions.add(PopupMenuItem(value: 'edit', child: Text(tr('এডিট','Edit'))));
                  }
                  if (canDelete) actions.add(PopupMenuItem(value: 'delete', child: Text(tr('ডিলিট','Delete'))));
                  if (widget.module == 'package_changes' && _s(row, 'status').toLowerCase() == 'pending') {
                    actions.add(PopupMenuItem(value: 'accept', child: Text(tr('অনুমোদন','Accept'))));
                    actions.add(PopupMenuItem(value: 'reject', child: Text(tr('বাতিল','Reject'))));
                  }
                  return ListTile(
                    leading: CircleAvatar(child: Icon(
                      widget.module == 'invoices' ? Icons.receipt_long :
                      widget.module == 'support_numbers' ? Icons.support_agent :
                      widget.module == 'package_changes' ? Icons.swap_horiz :
                      widget.module == 'other_customers' ? Icons.person :
                      widget.module == 'reseller_collection' || widget.module == 'bandwidth_collections' ? Icons.payments :
                      Icons.storage)),
                    title: Text(_rowTitle(row), style: const TextStyle(fontWeight: FontWeight.w600)),
                    subtitle: Text(_rowSubtitle(row), maxLines: 3, overflow: TextOverflow.ellipsis),
                    onTap: widget.module == 'invoices' ? () => _invoiceDetail(row) : null,
                    trailing: actions.isEmpty ? null : PopupMenuButton<String>(
                      onSelected: (v) {
                        if (v == 'edit') _openForm(row);
                        if (v == 'delete') _delete(row);
                        if (v == 'accept') _packageAction(row, 'accepted');
                        if (v == 'reject') _packageAction(row, 'rejected');
                      },
                      itemBuilder: (_) => actions,
                    ),
                  );
                },
              ),
            )),
          if (_loading && _rows.isNotEmpty)
            const Padding(padding: EdgeInsets.all(10), child: LinearProgressIndicator()),
        ],
      ),
    );
  }
}

class _TutorialTile extends StatelessWidget {
  final String title;
  const _TutorialTile({required this.title});
  @override
  Widget build(BuildContext context) => ListTile(
    leading: const Icon(Icons.play_circle_outline, color: Colors.blueGrey),
    title: Text(title),
    subtitle: Text(tr('ভিডিও লিংক সেট করা হয়নি','Video link not configured')),
  );
}
