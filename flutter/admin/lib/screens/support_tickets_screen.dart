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
  const SupportTicketsScreen({super.key});

  @override
  State<SupportTicketsScreen> createState() => _SupportTicketsScreenState();
}

class _SupportTicketsScreenState extends State<SupportTicketsScreen> {
  final _search = TextEditingController();
  List<Map<String, dynamic>> _items = [];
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
      final data = await ApiService.supportTickets(status: _status, search: _search.text.trim());
      if (!mounted) return;
      final raw = data['items'];
      setState(() {
        _items = raw is List ? raw.map((e) => Map<String, dynamic>.from(e as Map)).toList() : [];
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() { _error = e.toString().replaceFirst('Exception: ', ''); _loading = false; });
    }
  }

  Future<void> _changeStatus(Map<String, dynamic> ticket) async {
    const statuses = {'open': 'Pending', 'in_progress': 'Process', 'waiting_user': 'Waiting User', 'resolved': 'Completed', 'closed': 'Closed'};
    String selected = _ticketText(ticket['status'], 'open');
    final result = await showDialog<String>(
      context: context,
      builder: (context) => StatefulBuilder(builder: (context, setDialog) => AlertDialog(
        title: Text(tr('টিকিটের অবস্থা পরিবর্তন', 'Update Ticket Status')),
        content: DropdownButtonFormField<String>(
          value: statuses.containsKey(selected) ? selected : 'open',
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
      await ApiService.updateSupportTicketStatus((ticket['id'] as num).toInt(), result);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('স্ট্যাটাস আপডেট হয়েছে', 'Status updated'))));
      _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))));
    }
  }

  Widget _ticket(Map<String, dynamic> t) {
    final status = _ticketText(t['status'], 'open');
    final statusColor = status == 'resolved' || status == 'closed' ? Colors.green : status == 'in_progress' ? AppColors.orange : AppColors.sky;
    return InkWell(
      onTap: () => _changeStatus(t),
      child: Padding(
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
          Text(_ticketText(t['created_at']).replaceFirst('T', ' ').split('.').first, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
        ]),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => LangBuilder(builder: (_) => AdminScaffold(
    current: 'support_tickets',
    title: tr('সাপোর্ট টিকিট', 'Support Tickets'),
    actions: [IconButton(onPressed: _load, icon: const Icon(Icons.sync))],
    body: Column(children: [
      Padding(padding: const EdgeInsets.fromLTRB(12, 10, 12, 6), child: TextField(
        controller: _search, onSubmitted: (_) => _load(),
        decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: tr('টিকিট/গ্রাহক খুঁজুন', 'Search ticket/customer'), border: const OutlineInputBorder(), isDense: true))),
      Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: DropdownButtonFormField<String>(
        value: _status, decoration: InputDecoration(labelText: tr('স্ট্যাটাস', 'Status'), border: const OutlineInputBorder(), isDense: true),
        items: const [DropdownMenuItem(value: '', child: Text('All')), DropdownMenuItem(value: 'open', child: Text('Pending')), DropdownMenuItem(value: 'in_progress', child: Text('Process')), DropdownMenuItem(value: 'waiting_user', child: Text('Waiting User')), DropdownMenuItem(value: 'resolved', child: Text('Completed')), DropdownMenuItem(value: 'closed', child: Text('Closed'))],
        onChanged: (v) { if (v != null) { setState(() => _status = v); _load(); } })),
      const SizedBox(height: 6),
      Expanded(child: _loading ? const Center(child: CircularProgressIndicator()) : _error != null
        ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [Text(_error!, textAlign: TextAlign.center), TextButton(onPressed: _load, child: Text(tr('আবার চেষ্টা', 'Retry')))]))
        : _items.isEmpty ? Center(child: Text(tr('কোনো টিকিট নেই', 'No tickets found')))
        : RefreshIndicator(onRefresh: _load, child: ListView.separated(itemCount: _items.length, separatorBuilder: (_, __) => const Divider(height: 1, color: AppColors.line), itemBuilder: (_, i) => _ticket(_items[i])))),
    ]),
  ));
}
