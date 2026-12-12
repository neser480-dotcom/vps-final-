import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../widgets/page_scaffold.dart';

String _routerValue(dynamic v, [String fallback = '']) {
  if (v == null || v == 'null') return fallback;
  final value = v.toString().trim();
  return value.isEmpty ? fallback : value;
}

class CustomerRouterScreen extends StatefulWidget {
  const CustomerRouterScreen({super.key});

  @override
  State<CustomerRouterScreen> createState() => _CustomerRouterScreenState();
}

class _CustomerRouterScreenState extends State<CustomerRouterScreen> {
  Map<String, dynamic> _data = {};
  bool _loading = true;
  bool _working = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final result = await ApiService.customerRouters();
      if (!mounted) return;
      setState(() { _data = result; _loading = false; });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  void _message(String text, {bool error = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: Text(text),
      backgroundColor: error ? Colors.red.shade700 : null,
    ));
  }

  Future<void> _consent() async {
    final accepted = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('রাউটার Remote Management অনুমতি'),
        content: const Text(
          'আপনি অনুমতি দিলে আপনার ISP AmaderBill-এর মাধ্যমে আপনার নিবন্ধিত রাউটারের Wi-Fi নাম ও পাসওয়ার্ড পরিবর্তন করতে পারবে। রাউটার ACS-এ অনলাইন না থাকলে পরিবর্তন কার্যকর হবে না। আপনি যেকোনো সময় অনুমতি বাতিল করতে পারবেন।',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('এখন নয়')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('আমি সম্মতি দিচ্ছি')),
        ],
      ),
    );
    if (accepted != true) return;
    setState(() => _working = true);
    try {
      await ApiService.acceptRouterManagementConsent();
      _message('অনুমতি সংরক্ষণ হয়েছে');
      await _load();
    } catch (e) {
      _message(e.toString().replaceFirst('Exception: ', ''), error: true);
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  Future<void> _revoke() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('অনুমতি বাতিল করবেন?'),
        content: const Text('অনুমতি বাতিল করলে Customer App থেকে Wi-Fi পরিবর্তনের সুবিধা বন্ধ হবে।'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('না')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('বাতিল করুন')),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await ApiService.revokeRouterManagementConsent();
      await _load();
    } catch (e) {
      _message(e.toString().replaceFirst('Exception: ', ''), error: true);
    }
  }

  Future<void> _changeWifi(Map<String, dynamic> router) async {
    final id = int.tryParse(router['id'].toString());
    if (id == null) return;
    final ssid = TextEditingController();
    final password = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Wi-Fi পরিবর্তন'),
        content: SizedBox(
          width: 420,
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: ssid, maxLength: 32, decoration: const InputDecoration(labelText: 'নতুন Wi-Fi নাম')),
            const SizedBox(height: 8),
            TextField(controller: password, obscureText: true, maxLength: 63, decoration: const InputDecoration(labelText: 'নতুন Wi-Fi পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর)')),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('বাতিল')),
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('পরিবর্তনের অনুরোধ')),
        ],
      ),
    );
    if (ok == true) {
      try {
        final result = await ApiService.updateCustomerRouterWifi(id, ssid.text.trim(), password.text);
        _message(_routerValue(result['message'], 'অনুরোধ পাঠানো হয়েছে'));
      } catch (e) {
        _message(e.toString().replaceFirst('Exception: ', ''), error: true);
      }
    }
    ssid.dispose();
    password.dispose();
  }

  Widget _content() {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) {
      return Center(child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text(_error!, textAlign: TextAlign.center),
          const SizedBox(height: 12),
          OutlinedButton(onPressed: _load, child: const Text('আবার চেষ্টা করুন')),
        ]),
      ));
    }
    final consented = _data['consented'] == true;
    final devices = (_data['devices'] is List)
        ? (_data['devices'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList()
        : <Map<String, dynamic>>[];
    if (devices.isEmpty) {
      return RefreshIndicator(
        onRefresh: _load,
        child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.all(24), children: const [
          SizedBox(height: 60),
          Icon(Icons.router_outlined, size: 64, color: Colors.blueGrey),
          SizedBox(height: 16),
          Text('আপনার ISP এখনো কোনো Managed Router আপনার Customer ID-তে যুক্ত করেনি।', textAlign: TextAlign.center, style: TextStyle(fontSize: 16)),
          SizedBox(height: 8),
          Text('রাউটার ACS/Remote Management-এ যুক্ত হলে এখানে দেখা যাবে।', textAlign: TextAlign.center, style: TextStyle(color: Colors.black54)),
        ]),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Row(children: [
                  Icon(Icons.security, color: Colors.blue),
                  SizedBox(width: 8),
                  Expanded(child: Text('আপনার রাউটারের নিরাপদ নিয়ন্ত্রণ', style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold))),
                ]),
                const SizedBox(height: 10),
                const Text('আপনার সম্মতি ছাড়া Customer App থেকে রাউটারের Wi-Fi পরিবর্তন করা যাবে না। ISP-এর Remote Management-এর জন্য রাউটারকে ACS সার্ভারে সংযুক্ত থাকতে হবে।'),
                const SizedBox(height: 12),
                if (!consented)
                  FilledButton.icon(
                    onPressed: _working ? null : _consent,
                    icon: const Icon(Icons.verified_user),
                    label: const Text('Remote Management অনুমতি দিন'),
                  )
                else
                  OutlinedButton.icon(
                    onPressed: _revoke,
                    icon: const Icon(Icons.block),
                    label: const Text('অনুমতি বাতিল করুন'),
                  ),
              ]),
            ),
          ),
          for (final d in devices)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Row(children: [
                    Icon(Icons.router, color: Colors.blue),
                    SizedBox(width: 8),
                    Text('আপনার রাউটার', style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
                  ]),
                  const SizedBox(height: 10),
                  Text(_routerValue(d['manufacturer'], 'Unknown') + ' · ' + _routerValue(d['product_class'], 'Model unknown')),
                  Text('Serial: ' + _routerValue(d['serial_number'], '-'), style: const TextStyle(color: Colors.black54, fontSize: 12)),
                  Text('Last connected: ' + _routerValue(d['last_inform'], 'তথ্য নেই'), style: const TextStyle(color: Colors.black54, fontSize: 12)),
                  const SizedBox(height: 12),
                  FilledButton.icon(
                    onPressed: consented ? () => _changeWifi(d) : null,
                    icon: const Icon(Icons.wifi),
                    label: const Text('Wi-Fi নাম ও পাসওয়ার্ড পরিবর্তন'),
                  ),
                  if (!consented)
                    const Padding(
                      padding: EdgeInsets.only(top: 6),
                      child: Text('এই সুবিধা চালু করতে উপরের সম্মতি দিন।', style: TextStyle(color: Colors.deepOrange, fontSize: 12)),
                    ),
                ]),
              ),
            ),
          const Padding(
            padding: EdgeInsets.all(12),
            child: Text('Wi-Fi পরিবর্তনের পর আপনার ফোন/ডিভাইস নতুন Wi-Fi নাম ও পাসওয়ার্ড দিয়ে আবার সংযুক্ত করতে হবে। রাউটার অফলাইন থাকলে অনুরোধ পরে কার্যকর হতে পারে।', style: TextStyle(fontSize: 12, color: Colors.black54)),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return PageScaffold(
      title: 'আমার রাউটার',
      navIndex: 3,
      withNav: true,
      actions: [IconButton(onPressed: _load, icon: const Icon(Icons.refresh, color: Colors.white))],
      body: _content(),
    );
  }
}
