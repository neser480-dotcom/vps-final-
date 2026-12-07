import 'package:material_ui/material_ui.dart';
import '../core/theme.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';
import '../widgets/lang_builder.dart';

String _ticketText(dynamic v, [String fallback = '']) {
  if (v == null || v == 'null') return fallback;
  final s = '$v'.trim();
  return s.isEmpty ? fallback : s;
}

class SupportTicketsScreen extends StatefulWidget {
  final bool superAdmin;
  final String? currentKey;
  const SupportTicketsScreen({super.key, this.superAdmin = false, this.currentKey});

  @override
  State<SupportTicketsScreen> createState() => _SupportTicketsScreenState();
}

class _SupportTicketsScreenState extends State<SupportTicketsScreen> {
  final _search = TextEditingController();
  List<Map<String, dynamic>> _items = [];
  List<Map<String,dynamic>> _companies = [];
  int _companyId = 0;
  List<Map<String, dynamic>> _staff = [];
  List<Map<String, dynamic>> _categories = [];
  String _status = '';
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      if (widget.superAdmin) {
        _companies = await ApiService.saSupportCompanies();
        if (_companyId == 0 && _companies.isNotEmpty) _companyId = (_companies.first['company_id'] as num).toInt();
        if (_companyId == 0) throw Exception('No ISP company is available.');
      }
      final ticketData = await ApiService.supportTickets(status: _status, search: _search.text.trim(), superAdmin: widget.superAdmin, companyId: _companyId);
      final staff = await ApiService.supportStaff(superAdmin: widget.superAdmin, companyId: _companyId);
      final categories = await ApiService.supportCategories(superAdmin: widget.superAdmin, companyId: _companyId);
      if (!mounted) return;
      final raw = ticketData['items'] ?? ticketData['data'];
      setState(() {
        _items = raw is List ? raw.map((e) => Map<String, dynamic>.from(e as Map)).toList() : [];
        _staff = staff;
        _categories = categories;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() { _error = e.toString().replaceFirst('Exception: ', ''); _loading = false; });
    }
  }

  Future<void> _createTicket() async {
    final name = TextEditingController();
    final subject = TextEditingController();
    final message = TextEditingController();
    String type = 'Medium';
    int? staffId;
    int? categoryId;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) => AlertDialog(
        title: Text(tr('নতুন সাপোর্ট টিকিট', 'Create Support Ticket')),
        content: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(controller: name, decoration: InputDecoration(labelText: tr('গ্রাহকের নাম *', 'Customer Name *'))),
          TextField(controller: subject, decoration: InputDecoration(labelText: tr('বিষয়', 'Subject'))),
          TextField(controller: message, minLines: 2, maxLines: 4, decoration: InputDecoration(labelText: tr('সমস্যার বিবরণ *', 'Message *'))),
          DropdownButtonFormField<int?>(initialValue: staffId, decoration: InputDecoration(labelText: tr('দায়িত্বপ্রাপ্ত স্টাফ', 'Assign Staff')),
            items: [DropdownMenuItem<int?>(value: null, child: Text(tr('দায়িত্বহীন','Unassigned'))), ..._staff.map((e) => DropdownMenuItem<int?>(value: (e['id'] as num).toInt(), child: Text(_ticketText(e['name']))))],
            onChanged: (v) => setDialog(() => staffId = v)),
          DropdownButtonFormField<int?>(initialValue: categoryId, decoration: InputDecoration(labelText: tr('ক্যাটাগরি', 'Category')),
            items: [DropdownMenuItem<int?>(value: null, child: Text(tr('কোনো ক্যাটাগরি নেই','No Category'))), ..._categories.map((e) => DropdownMenuItem<int?>(value: (e['id'] as num).toInt(), child: Text(_ticketText(e['name']))))],
            onChanged: (v) => setDialog(() => categoryId = v)),
          DropdownButtonFormField<String>(initialValue: type, decoration: InputDecoration(labelText: tr('অগ্রাধিকার', 'Priority')),
            items: [DropdownMenuItem(value: 'High', child: Text(tr('উচ্চ','High'))), DropdownMenuItem(value: 'Medium', child: Text(tr('মাঝারি','Medium'))), DropdownMenuItem(value: 'Low', child: Text(tr('নিম্ন','Low')))],
            onChanged: (v) => setDialog(() => type = v ?? 'Medium')),
        ])),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('বাতিল', 'Cancel'))),
          ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('তৈরি করুন', 'Create'))),
        ],
      )),
    );
    if (!mounted || ok != true) return;
    if (name.text.trim().isEmpty || message.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('নাম ও বিবরণ আবশ্যক', 'Name and message are required'))));
      return;
    }
    try {
      await ApiService.createSupportTicket({
        'customer_name': name.text.trim(),
        'subject': subject.text.trim(),
        'message': message.text.trim(),
        'ticket_type': type,
        'staff_id': ?staffId,
        'category_id': ?categoryId,
      }, superAdmin: widget.superAdmin, companyId: _companyId);
      await _load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _manageCategories() async {
    final name = TextEditingController();
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(tr('টিকিট ক্যাটাগরি', 'Ticket Categories')),
        content: SizedBox(width: 360, child: Column(mainAxisSize: MainAxisSize.min, children: [
          TextField(controller: name, decoration: InputDecoration(labelText: tr('নতুন ক্যাটাগরি', 'New category'))),
          const SizedBox(height: 8),
          ..._categories.map((c) => ListTile(dense: true, title: Text(_ticketText(c['name'])), trailing: IconButton(
            icon: const Icon(Icons.delete_outline, color: Colors.red),
            onPressed: () async {
              try {
                await ApiService.deleteSupportCategory((c['id'] as num).toInt(), superAdmin: widget.superAdmin, companyId: _companyId);
                if (!mounted || !ctx.mounted) return;
                Navigator.pop(ctx);
                await _load();
                if (!mounted) return;
                await _manageCategories();
              }
              catch (e) { if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e'))); }
            },
          ))),
        ])),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: Text(tr('বন্ধ', 'Close'))),
          ElevatedButton(onPressed: () async {
            if (name.text.trim().isEmpty) return;
            try {
              await ApiService.createSupportCategory(name.text.trim(), superAdmin: widget.superAdmin, companyId: _companyId);
              if (!mounted || !ctx.mounted) return;
              Navigator.pop(ctx);
              await _load();
            }
            catch (e) { if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e'))); }
          }, child: Text(tr('যোগ করুন', 'Add'))),
        ],
      ),
    );
  }

  Future<void> _changeStatus(Map<String, dynamic> ticket) async {
    const statuses = {'open': 'Pending', 'in_progress': 'Process', 'waiting_user': 'Waiting User', 'resolved': 'Completed', 'closed': 'Closed'};
    String selected = _ticketText(ticket['status'], 'open');
    final result = await showDialog<String>(
      context: context,
      builder: (context) => StatefulBuilder(builder: (context, setDialog) => AlertDialog(
        title: Text(tr('টিকিটের অবস্থা পরিবর্তন', 'Update Ticket Status')),
        content: DropdownButtonFormField<String>(
          initialValue: statuses.containsKey(selected) ? selected : 'open',
          items: statuses.entries.map((e) => DropdownMenuItem(value: e.key, child: Text(e.value))).toList(),
          onChanged: (v) { if (v != null) setDialog(() => selected = v); },
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context), child: Text(tr('বাতিল', 'Cancel'))),
          ElevatedButton(onPressed: () => Navigator.pop(context, selected), child: Text(tr('সেভ', 'Save'))),
        ],
      )),
    );
    if (result == null) return;
    try {
      await ApiService.updateSupportTicketStatus((ticket['id'] as num).toInt(), result, superAdmin: widget.superAdmin, companyId: _companyId);
      await _load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
    }
  }

  Future<void> _assign(Map<String, dynamic> ticket) async {
    int? staffId = ticket['staff_id'] is num ? (ticket['staff_id'] as num).toInt() : null;
    int? categoryId = ticket['category_id'] is num ? (ticket['category_id'] as num).toInt() : null;
    String type = _ticketText(ticket['ticket_type'], 'Medium');
    final ok = await showDialog<bool>(context: context, builder: (ctx) => StatefulBuilder(builder: (ctx, setDialog) => AlertDialog(
      title: Text(tr('টিকিট Assign / Update', 'Assign / Update Ticket')),
      content: Column(mainAxisSize: MainAxisSize.min, children: [
        DropdownButtonFormField<int?>(initialValue: staffId, decoration: InputDecoration(labelText: tr('স্টাফ','Staff')),
          items: [DropdownMenuItem<int?>(value: null, child: Text(tr('দায়িত্বহীন','Unassigned'))), ..._staff.map((e) => DropdownMenuItem<int?>(value: (e['id'] as num).toInt(), child: Text(_ticketText(e['name']))))],
          onChanged: (v) => setDialog(() => staffId = v)),
        DropdownButtonFormField<int?>(initialValue: categoryId, decoration: InputDecoration(labelText: tr('ক্যাটাগরি','Category')),
          items: [DropdownMenuItem<int?>(value: null, child: Text(tr('কোনো ক্যাটাগরি নেই','No Category'))), ..._categories.map((e) => DropdownMenuItem<int?>(value: (e['id'] as num).toInt(), child: Text(_ticketText(e['name']))))],
          onChanged: (v) => setDialog(() => categoryId = v)),
        DropdownButtonFormField<String>(initialValue: ['High','Medium','Low'].contains(type) ? type : 'Medium', decoration: InputDecoration(labelText: tr('অগ্রাধিকার','Priority')),
          items: [DropdownMenuItem(value: 'High', child: Text(tr('উচ্চ','High'))), DropdownMenuItem(value: 'Medium', child: Text(tr('মাঝারি','Medium'))), DropdownMenuItem(value: 'Low', child: Text(tr('নিম্ন','Low')))],
          onChanged: (v) => setDialog(() => type = v ?? 'Medium')),
      ]),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('বাতিল', 'Cancel'))), ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('সেভ', 'Save')))],
    )));
    if (ok != true) return;
    try {
      await ApiService.assignSupportTicket((ticket['id'] as num).toInt(), {
        'staff_id': ?staffId,
        'category_id': ?categoryId,
        'ticket_type': type,
      }, superAdmin: widget.superAdmin, companyId: _companyId);
      await _load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
    }
  }

  Future<void> _delete(Map<String, dynamic> ticket) async {
    final yes = await showDialog<bool>(context: context, builder: (ctx) => AlertDialog(
      title: Text(tr('টিকিট মুছবেন?', 'Delete ticket?')),
      content: Text(_ticketText(ticket['ticket_code'], '#${ticket['id']}')),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('না', 'No'))), ElevatedButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('মুছুন', 'Delete')))],
    ));
    if (yes != true) return;
    try { await ApiService.deleteSupportTicket((ticket['id'] as num).toInt(), superAdmin: widget.superAdmin, companyId: _companyId); await _load(); }
    catch (e) { if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e'))); }
  }

  Widget _ticket(Map<String, dynamic> t) {
    final status = _ticketText(t['status'], 'open');
    final statusColor = status == 'resolved' || status == 'closed' ? Colors.green : status == 'in_progress' || status == 'waiting_user' ? AppColors.orange : AppColors.sky;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text(_ticketText(t['ticket_code'], '#${t['id']}'), style: const TextStyle(fontWeight: FontWeight.bold, color: AppColors.navy))),
          Container(padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
            decoration: BoxDecoration(color: statusColor.withValues(alpha: .12), borderRadius: BorderRadius.circular(12)),
            child: Text(status.replaceAll('_', ' ').toUpperCase(), style: TextStyle(color: statusColor, fontSize: 10, fontWeight: FontWeight.bold))),
        ]),
        const SizedBox(height: 5),
        Text(_ticketText(t['subject'], tr('বিষয় নেই', 'No subject')), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
        const SizedBox(height: 4),
        Text('${_ticketText(t['customer_name'])} · ${_ticketText(t['category_name'], '—')}', style: const TextStyle(fontSize: 12, color: AppColors.muted)),
        const SizedBox(height: 5),
        Text(_ticketText(t['message']), maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
        const SizedBox(height: 5),
        Text('${_ticketText(t['staff_name'], '${tr('দায়িত্বহীন','Unassigned')}')} · ${_ticketText(t['ticket_type'], 'Medium')}', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
        Text(_ticketText(t['created_at']).replaceFirst('T', ' ').split('.').first, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
        Wrap(spacing: 8, children: [
          TextButton.icon(onPressed: () => _changeStatus(t), icon: const Icon(Icons.sync_alt), label: Text(tr('স্ট্যাটাস', 'Status'))),
          TextButton.icon(onPressed: () => _assign(t), icon: const Icon(Icons.assignment_ind_outlined), label: Text(tr('Assign', 'Assign'))),
          TextButton.icon(onPressed: () => _delete(t), icon: const Icon(Icons.delete_outline), label: Text(tr('মুছুন', 'Delete'))),
        ]),
      ]),
    );
  }

  Widget _ticketList() {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(_error!, textAlign: TextAlign.center),
            TextButton(onPressed: _load, child: Text(tr('আবার চেষ্টা', 'Retry'))),
          ],
        ),
      );
    }
    if (_items.isEmpty) return Center(child: Text(tr('কোনো টিকিট নেই', 'No tickets found')));
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        itemCount: _items.length,
        separatorBuilder: (_, _) => const Divider(height: 1, color: AppColors.line),
        itemBuilder: (_, i) => _ticket(_items[i]),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => LangBuilder(builder: (_) => AdminScaffold(
    current: widget.currentKey ?? (widget.superAdmin ? 'sa_support_tickets' : 'support_tickets'),
    title: tr('সাপোর্ট টিকিট', 'Support Tickets'),
    actions: [
      IconButton(onPressed: _manageCategories, tooltip: 'Categories', icon: const Icon(Icons.category_outlined)),
      IconButton(onPressed: _createTicket, tooltip: 'New ticket', icon: const Icon(Icons.add_circle_outline)),
      IconButton(onPressed: _load, icon: const Icon(Icons.sync)),
    ],
    body: Column(children: [
      if (widget.superAdmin) Padding(
        padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
        child: DropdownButtonFormField<int>(
          initialValue: _companies.any((c) => (c['company_id'] as num).toInt() == _companyId) ? _companyId : null,
          decoration: InputDecoration(labelText: tr('ISP কোম্পানি','ISP Company'), border: const OutlineInputBorder(), isDense: true),
          items: [for (final c in _companies) DropdownMenuItem(value: (c['company_id'] as num).toInt(), child: Text('${c['company_name'] ?? c['owner_name'] ?? 'Company'} (#${c['company_id']})'))],
          onChanged: (v) { if (v != null) { setState(() => _companyId = v); _load(); } },
        ),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(12, 10, 12, 6),
        child: TextField(
          controller: _search,
          onSubmitted: (_) => _load(),
          decoration: InputDecoration(
            prefixIcon: const Icon(Icons.search),
            hintText: tr('টিকিট/গ্রাহক খুঁজুন', 'Search ticket/customer'),
            border: const OutlineInputBorder(),
            isDense: true,
          ),
        ),
      ),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12),
        child: DropdownButtonFormField<String>(
          initialValue: _status,
          decoration: InputDecoration(labelText: tr('স্ট্যাটাস', 'Status'), border: const OutlineInputBorder(), isDense: true),
          items: const [
            DropdownMenuItem(value: '', child: Text(tr('সব','All'))),
            DropdownMenuItem(value: 'open', child: Text(tr('অপেক্ষমাণ','Pending'))),
            DropdownMenuItem(value: 'in_progress', child: Text(tr('চলমান','Process'))),
            DropdownMenuItem(value: 'waiting_user', child: Text(tr('গ্রাহকের অপেক্ষায়','Waiting User'))),
            DropdownMenuItem(value: 'resolved', child: Text(tr('সম্পন্ন','Completed'))),
            DropdownMenuItem(value: 'closed', child: Text(tr('বন্ধ','Closed'))),
          ],
          onChanged: (v) {
            if (v != null) {
              setState(() => _status = v);
              _load();
            }
          },
        ),
      ),
      const SizedBox(height: 6),
      Expanded(child: _ticketList()),
    ]),
  ));
}
