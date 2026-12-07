import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class PackageUpgradeScreen extends StatefulWidget {
  const PackageUpgradeScreen({super.key});

  @override
  State<PackageUpgradeScreen> createState() => _PackageUpgradeScreenState();
}

class _PackageUpgradeScreenState extends State<PackageUpgradeScreen> {
  final _note = TextEditingController();
  Map<String, dynamic> _data = {};
  bool _loading = true;
  bool _sending = false;
  String? _error;
  int? _selectedPackage;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await ApiService.packageUpgradeOptions();
      if (!mounted) return;
      final packages = _availablePackages(data);
      setState(() {
        _data = data;
        if (!packages.any((p) => (p['id'] as num?)?.toInt() == _selectedPackage)) {
          _selectedPackage = null;
        }
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  List<Map<String, dynamic>> _availablePackages(Map<String, dynamic> data) {
    final current = data['current'] is Map
        ? Map<String, dynamic>.from(data['current'])
        : <String, dynamic>{};
    final packages = (data['packages'] as List? ?? const [])
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();
    final currentLimit = num.tryParse('${current['customer_limit'] ?? 0}') ?? 0;
    final customerCount = num.tryParse('${data['customer_count'] ?? 0}') ?? 0;
    final maxLimit = packages.fold<num>(0, (m, p) {
      final limit = num.tryParse('${p['customer_limit'] ?? 0}') ?? 0;
      return limit > m ? limit : m;
    });
    final legacy = currentLimit > maxLimit;
    return packages.where((p) {
      final limit = num.tryParse('${p['customer_limit'] ?? 0}') ?? 0;
      return legacy ? limit >= customerCount : limit > currentLimit;
    }).toList();
  }

  String _money(dynamic value) =>
      (num.tryParse('${value ?? 0}') ?? 0).toStringAsFixed(2);

  Future<void> _submit() async {
    final id = _selectedPackage;
    if (id == null) {
      _message('একটি নতুন প্যাকেজ নির্বাচন করুন।');
      return;
    }
    setState(() => _sending = true);
    try {
      await ApiService.requestPackageUpgrade(id, _note.text.trim());
      _note.clear();
      _message('Upgrade Request Super Admin-এর কাছে পাঠানো হয়েছে।');
      await _load();
    } catch (e) {
      _message(e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  void _message(String value) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(value)));
  }

  @override
  Widget build(BuildContext context) {
    final current = _data['current'] is Map
        ? Map<String, dynamic>.from(_data['current'])
        : <String, dynamic>{};
    final packages = _availablePackages(_data);
    final pending = _data['pending_request'] == true;

    return AdminScaffold(
      current: 'package_upgrade',
      title: tr('প্যাকেজ আপগ্রেড','Package Upgrade'),
      actions: [
        IconButton(
          tooltip: tr('রিফ্রেশ','Refresh'),
          onPressed: _loading ? null : _load,
          icon: const Icon(Icons.refresh),
        ),
      ],
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error!, textAlign: TextAlign.center),
                        const SizedBox(height: 12),
                        FilledButton.icon(
                          onPressed: _load,
                          icon: const Icon(Icons.refresh),
                          label: Text(tr('আবার চেষ্টা করুন','Retry')),
                        ),
                      ],
                    ),
                  ),
                )
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(tr('বর্তমান প্যাকেজ','Current Package'),
                                style: TextStyle(fontWeight: FontWeight.bold)),
                            const SizedBox(height: 8),
                            Text(current['package_name']?.toString() ??
                                current['package_code']?.toString() ??
                                'বর্তমান প্যাকেজের তথ্য পাওয়া যায়নি'),
                            const SizedBox(height: 4),
                            Text('${tr('ইউজার সীমা','User Limit')}: ${current['customer_limit'] ?? '—'}'),
                            Text('${tr('বর্তমান গ্রাহক','Current Customers')}: ${_data['customer_count'] ?? 0}'),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    if (pending)
                      const Card(
                        child: Padding(
                          padding: EdgeInsets.all(14),
                          child: Row(
                            children: [
                              Icon(Icons.hourglass_top, color: Colors.orange),
                              SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  'আপনার একটি Upgrade Request ইতিমধ্যে Pending আছে।',
                                ),
                              ),
                            ],
                          ),
                        ),
                      )
                    else ...[
                      Text(tr('নতুন প্যাকেজ নির্বাচন করুন','Select a new package'),
                          style: TextStyle(fontWeight: FontWeight.bold)),
                      const SizedBox(height: 8),
                      if (packages.isEmpty)
                        Card(
                          child: Padding(
                            padding: const EdgeInsets.all(14),
                            child: Text(tr('আপনার জন্য এখন কোনো বড় প্যাকেজ পাওয়া যায়নি।','No higher package is currently available for you.')),
                          ),
                        )
                      else
                        DropdownButtonFormField<int>(
                          initialValue: _selectedPackage,
                          isExpanded: true,
                          decoration: InputDecoration(
                            border: const OutlineInputBorder(),
                            labelText: tr('প্যাকেজ','Package'),
                          ),
                          items: packages.map((p) {
                            final id = (p['id'] as num).toInt();
                            return DropdownMenuItem<int>(
                              value: id,
                              child: Text(
                                '${p['package_name']} — ${p['customer_limit']} Users — ৳${_money(p['monthly_fee'])}/মাস',
                                overflow: TextOverflow.ellipsis,
                              ),
                            );
                          }).toList(),
                          onChanged: (value) => setState(() => _selectedPackage = value),
                        ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _note,
                        maxLength: 500,
                        maxLines: 3,
                        decoration: InputDecoration(
                          labelText: tr('মন্তব্য (ঐচ্ছিক)','Notes (optional)'),
                          border: const OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 8),
                      FilledButton.icon(
                        onPressed: _sending || packages.isEmpty ? null : _submit,
                        icon: _sending
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Icon(Icons.upgrade),
                        label: Text(_sending ? tr('পাঠানো হচ্ছে...','Sending...') : tr('আপগ্রেড অনুরোধ পাঠান','Send Upgrade Request')),
                      ),
                    ],
                    const SizedBox(height: 12),
                    const Text(
                      'এই পেজে কোনো Payment নেওয়া হয় না। নিয়মিত মাসিক বিলের Payment Software Billing পেজে থাকবে।',
                      style: TextStyle(color: Colors.grey, fontSize: 12),
                    ),
                  ],
                ),
    );
  }
}
