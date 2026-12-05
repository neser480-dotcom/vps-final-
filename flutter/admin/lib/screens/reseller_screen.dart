import 'package:material_ui/material_ui.dart';
import '../core/theme.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class ResellerScreen extends StatefulWidget {
  const ResellerScreen({super.key});

  @override
  State<ResellerScreen> createState() => _ResellerScreenState();
}

class _ResellerScreenState extends State<ResellerScreen> {
  final _search = TextEditingController();
  Map<String, dynamic> _result = {};
  bool _loading = false;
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
      final data = await ApiService.resellers(search: _search.text.trim());
      if (!mounted) return;
      setState(() => _result = data);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  String _v(Map<String, dynamic> row, String key) => row[key]?.toString() ?? '';
  String _money(dynamic value) => '৳ ${(num.tryParse('${value ?? 0}') ?? 0).toStringAsFixed(2)}';

  Future<void> _create() async {
    final name = TextEditingController();
    final mobile = TextEditingController();
    final nid = TextEditingController();
    final address = TextEditingController();
    final email = TextEditingController();
    final website = TextEditingController();
    String status = 'active';
    final saved = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, refresh) => AlertDialog(
          title: const Text('Add Reseller'),
          content: SizedBox(
            width: 440,
            child: SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                for (final field in <(String, TextEditingController, TextInputType)>[
                  ('Name *', name, TextInputType.name),
                  ('Mobile *', mobile, TextInputType.phone),
                  ('NID No *', nid, TextInputType.text),
                  ('Address *', address, TextInputType.streetAddress),
                  ('E-mail *', email, TextInputType.emailAddress),
                  ('Website', website, TextInputType.url),
                ]) ...[
                  TextField(controller: field.$2, keyboardType: field.$3,
                    decoration: InputDecoration(labelText: field.$1, border: const OutlineInputBorder())),
                  const SizedBox(height: 10),
                ],
                DropdownButtonFormField<String>(
                  value: status,
                  decoration: const InputDecoration(labelText: 'Status', border: OutlineInputBorder()),
                  items: const [
                    DropdownMenuItem(value: 'active', child: Text('Active')),
                    DropdownMenuItem(value: 'inactive', child: Text('Inactive')),
                  ],
                  onChanged: (v) { if (v != null) refresh(() => status = v); },
                ),
              ]),
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(dialogContext, false), child: const Text('Cancel')),
            FilledButton(onPressed: () {
              if ([name, mobile, nid, address, email].any((c) => c.text.trim().isEmpty)) {
                ScaffoldMessenger.of(dialogContext).showSnackBar(
                  const SnackBar(content: Text('সব * চিহ্নিত তথ্য পূরণ করুন।')));
                return;
              }
              Navigator.pop(dialogContext, true);
            }, child: const Text('Save')),
          ],
        ),
      ),
    );
    if (saved != true) return;
    try {
      await ApiService.createReseller({
        'name': name.text.trim(), 'mobile': mobile.text.trim(),
        'nid_no': nid.text.trim(), 'address': address.text.trim(),
        'email': email.text.trim(), 'website': website.text.trim(),
        'status': status, 'commission_type': 'global',
        'areas': [], 'packages': [], 'permissions': [],
      });
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Reseller created successfully.')));
      _load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))));
    }
  }

  Future<void> _delete(Map<String, dynamic> row) async {
    final id = int.tryParse(_v(row, 'id')) ?? 0;
    if (id <= 0) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(_v(row, 'name')),
        content: const Text('এই Reseller মুছে ফেলবেন?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('না')),
          TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('মুছুন')),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await ApiService.deleteReseller(id);
      _load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final rows = (_result['data'] as List? ?? const [])
        .whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    final summary = _result['summary'] is Map
        ? Map<String, dynamic>.from(_result['summary']) : <String, dynamic>{};
    return AdminScaffold(
      current: 'reseller',
      title: 'Reseller',
      actions: [
        IconButton(onPressed: _load, icon: const Icon(Icons.refresh)),
        IconButton(onPressed: _create, icon: const Icon(Icons.add)),
      ],
      body: Column(children: [
        Padding(
          padding: const EdgeInsets.all(12),
          child: TextField(
            controller: _search,
            onSubmitted: (_) => _load(),
            decoration: InputDecoration(
              hintText: 'Search reseller...',
              prefixIcon: const Icon(Icons.search),
              suffixIcon: IconButton(icon: const Icon(Icons.search), onPressed: _load),
              border: const OutlineInputBorder(),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Row(children: [
            Expanded(child: _summary('Resellers', summary['total_resellers'] ?? 0)),
            const SizedBox(width: 8),
            Expanded(child: _summary('Customers', summary['total_customers'] ?? 0)),
            const SizedBox(width: 8),
            Expanded(child: _summary('Balance', _money(summary['total_balance']))),
          ]),
        ),
        const SizedBox(height: 8),
        Expanded(child: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
            ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                Text(_error!, textAlign: TextAlign.center),
                TextButton(onPressed: _load, child: const Text('Retry')),
              ]))
            : rows.isEmpty
              ? const Center(child: Text('কোনো Reseller পাওয়া যায়নি।'))
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView.separated(
                    itemCount: rows.length,
                    separatorBuilder: (_, __) => const Divider(height: 1),
                    itemBuilder: (context, index) {
                      final row = rows[index];
                      final active = _v(row, 'status') == 'active';
                      return ListTile(
                        leading: CircleAvatar(child: Text(_v(row, 'name').isEmpty ? 'R' : _v(row, 'name')[0].toUpperCase())),
                        title: Text(_v(row, 'name'), style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: Text('${_v(row, 'mobile')} · ${_v(row, 'total_customers')} customers\n${_money(row['balance'])} · ${active ? 'Active' : 'Inactive'}'),
                        isThreeLine: true,
                        trailing: PopupMenuButton<String>(
                          onSelected: (v) { if (v == 'delete') _delete(row); },
                          itemBuilder: (_) => const [PopupMenuItem(value: 'delete', child: Text('Delete'))],
                        ),
                      );
                    },
                  ),
                )),
      ]),
    );
  }

  Widget _summary(String label, dynamic value) => Card(
    child: Padding(
      padding: const EdgeInsets.all(10),
      child: Column(children: [
        Text('$value'.replaceFirst('$', ''), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold, color: AppColors.navy)),
        const SizedBox(height: 4),
        Text(label, style: const TextStyle(fontSize: 12, color: AppColors.muted)),
      ]),
    ),
  );
}
