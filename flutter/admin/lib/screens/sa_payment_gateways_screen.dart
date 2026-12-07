import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class SaPaymentGatewaysScreen extends StatefulWidget {
  const SaPaymentGatewaysScreen({super.key});

  @override
  State<SaPaymentGatewaysScreen> createState() =>
      _SaPaymentGatewaysScreenState();
}

class _SaPaymentGatewaysScreenState extends State<SaPaymentGatewaysScreen> {
  final _companyController = TextEditingController();
  final _slugController = TextEditingController();
  final Map<String, Map<String, TextEditingController>> _fields = {};
  final Map<String, Map<String, dynamic>> _configs = {};
  final Map<String, bool> _enabled = {};
  final Map<String, String> _environment = {};
  final Map<String, Map<String, dynamic>> _saved = {};
  final Set<String> _saving = {};
  String _scope = 'central';
  bool _loading = false;
  String? _error;

  static const _gateways = <String, Map<String, dynamic>>{
    'bkash': {
      'title': 'bKash',
      'fields': ['app_key', 'app_secret', 'username', 'password'],
      'labels': ['App Key', 'App Secret', 'Username', 'Password'],
      'secrets': ['app_secret', 'password'],
    },
    'nagad': {
      'title': 'Nagad',
      'fields': ['merchantId', 'merchantNumber', 'publicKey', 'privateKey'],
      'labels': [
        'Merchant ID',
        'Merchant Wallet Number',
        'Public Key',
        'Private Key'
      ],
      'secrets': ['publicKey', 'privateKey'],
    },
    'rocket': {
      'title': 'Rocket',
      'fields': ['merchant_id', 'api_key'],
      'labels': ['Merchant / Account ID', 'API Key'],
      'secrets': ['api_key'],
    },
    'bank': {
      'title': 'Bank',
      'fields': [
        'bank_name',
        'branch',
        'account_name',
        'account_number',
        'instructions'
      ],
      'labels': [
        'Bank Name',
        'Branch',
        'Account Name',
        'Account Number',
        'Instructions'
      ],
      'secrets': [],
    },
    'sslcommerz': {
      'title': 'SSLCommerz',
      'fields': ['store_id', 'store_password'],
      'labels': ['Store ID', 'Store Password'],
      'secrets': ['store_password'],
    },
    'shurjopay': {
      'title': 'ShurjoPay',
      'fields': ['username', 'password', 'prefix'],
      'labels': ['Username', 'Password', 'Prefix'],
      'secrets': ['password'],
    },
  };

  String _gatewayFieldLabel(String value) {
    const labels = <String, String>{
      'App Key': 'অ্যাপ কী',
      'App Secret': 'অ্যাপ সিক্রেট',
      'Username': 'ইউজারনেম',
      'Password': 'পাসওয়ার্ড',
      'Merchant ID': 'মার্চেন্ট ID',
      'Merchant Wallet Number': 'মার্চেন্ট ওয়ালেট নম্বর',
      'Public Key': 'পাবলিক কী',
      'Private Key': 'প্রাইভেট কী',
      'Merchant / Account ID': 'মার্চেন্ট / অ্যাকাউন্ট ID',
      'API Key': 'API কী',
      'Bank Name': 'ব্যাংকের নাম',
      'Branch': 'শাখা',
      'Account Name': 'অ্যাকাউন্টের নাম',
      'Account Number': 'অ্যাকাউন্ট নম্বর',
      'Instructions': 'নির্দেশনা',
      'Store ID': 'স্টোর ID',
      'Store Password': 'স্টোর পাসওয়ার্ড',
      'Prefix': 'প্রিফিক্স',
    };
    return tr(labels[value] ?? value, value);
  }

  @override
  void initState() {
    super.initState();
    for (final entry in _gateways.entries) {
      final map = <String, TextEditingController>{};
      for (final key in entry.value['fields'] as List) {
        map[key] = TextEditingController();
      }
      _fields[entry.key] = map;
      _enabled[entry.key] = false;
      _environment[entry.key] = 'sandbox';
    }
    _load();
  }

  @override
  void dispose() {
    _companyController.dispose();
    _slugController.dispose();
    for (final map in _fields.values) {
      for (final controller in map.values) {
        controller.dispose();
      }
    }
    super.dispose();
  }

  Future<void> _load() async {
    final companyId = int.tryParse(_companyController.text.trim());
    if (_scope == 'customer' && (companyId == null || companyId <= 0)) {
      setState(() {
        _error = tr('ISP অ্যাকাউন্ট দেখতে Company ID লিখুন।','Enter a Company ID to view ISP account gateways.');
        _configs.clear();
      });
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final result = await ApiService.superPaymentGateways(
        _scope,
        companyId: _scope == 'customer' ? companyId : null,
      );
      final rows = (result['gateways'] as List? ?? []);
      for (final item in rows) {
        final row = Map<String, dynamic>.from(item as Map);
        final gateway = row['gateway'].toString();
        if (!_gateways.containsKey(gateway)) continue;
        _configs[gateway] = row;
        _enabled[gateway] = row['enabled'] == true || row['enabled'] == 1;
        _environment[gateway] =
            row['environment']?.toString() == 'live' ? 'live' : 'sandbox';
        final publicValues = Map<String, dynamic>.from(
          row['credentials_public'] as Map? ?? {},
        );
        final savedValues = Map<String, dynamic>.from(
          row['credentials_set'] as Map? ?? {},
        );
        _saved[gateway] = savedValues;
        for (final entry in publicValues.entries) {
          _fields[gateway]?[entry.key]?.text = entry.value.toString();
        }
        for (final key in (_gateways[gateway]!['secrets'] as List)) {
          _fields[gateway]?[key]?.clear();
        }
      }
      final centralConfig = _configs['nagad'];
      final settings = Map<String, dynamic>.from(
        centralConfig?['settings'] as Map? ?? {},
      );
      if (_scope == 'customer') {
        _slugController.text = settings['slug']?.toString() ?? '';
      } else {
        _slugController.clear();
      }
      if (mounted) setState(() {});
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _save(String gateway) async {
    if (gateway == 'rocket' || gateway == 'bank') return;
    final companyId = int.tryParse(_companyController.text.trim());
    if (_scope == 'customer' && (companyId == null || companyId <= 0)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(tr('সঠিক Company ID দিন।','Enter a valid Company ID.'))),
      );
      return;
    }
    setState(() => _saving.add(gateway));
    try {
      final credentials = <String, String>{};
      for (final entry in _fields[gateway]!.entries) {
        credentials[entry.key] = entry.value.text.trim();
      }
      final result = await ApiService.superSavePaymentGateway(
        scope: _scope,
        gateway: gateway,
        companyId: _scope == 'customer' ? companyId : null,
        enabled: _enabled[gateway] ?? false,
        environment: _environment[gateway] ?? 'sandbox',
        credentials: credentials,
        settings: _scope == 'customer' && _slugController.text.trim().isNotEmpty
            ? {'slug': _slugController.text.trim()}
            : {},
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(result['message']?.toString() ?? tr('সংরক্ষণ হয়েছে','Saved'))),
      );
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _saving.remove(gateway));
    }
  }

  Widget _gatewayCard(String gateway, Map<String, dynamic> info) {
    final title = info['title'].toString();
    final fields = info['fields'] as List;
    final labels = info['labels'] as List;
    final secrets = info['secrets'] as List;
    final readOnly = gateway == 'rocket' || gateway == 'bank';
    final saved = _saved[gateway] ?? {};
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: ExpansionTile(
        initiallyExpanded: gateway == 'bkash',
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.bold)),
        subtitle: Text(gateway == 'rocket'
            ? tr('SSLCommerz DBBL Mobile Banking ব্যবহার করে','Uses SSLCommerz DBBL Mobile Banking')
            : readOnly
                ? tr('শুধু ম্যানুয়াল সাবমিট','Manual Submit only')
                : ((_enabled[gateway] ?? false) ? tr('চালু','Enabled') : tr('বন্ধ','Disabled'))),
        trailing: Icon(
          readOnly
              ? Icons.info_outline
              : ((_enabled[gateway] ?? false)
                  ? Icons.check_circle
                  : Icons.radio_button_unchecked),
        ),
        childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        children: [
          if (readOnly)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text(
                gateway == 'rocket'
                    ? 'Rocket-এর আলাদা DBBL merchant API এখানে configured নয়। Rocket checkout চালু করতে SSLCommerz account configure করুন এবং merchant-এর কাছ থেকে dbblmobilebanking method enable করান।'
                    : 'Bank transfer Manual Submit-এ থাকবে; provider-side automatic confirmation configured নয়।',
              ),
            )
          else ...[
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(tr('পেমেন্ট গেটওয়ে চালু করুন','Enable gateway')),
              value: _enabled[gateway] ?? false,
              onChanged: (value) => setState(() => _enabled[gateway] = value),
            ),
            DropdownButtonFormField<String>(
              initialValue: _environment[gateway],
              decoration: InputDecoration(labelText: tr('পরিবেশ','Environment')),
              items: [
                DropdownMenuItem(value: 'sandbox', child: Text(tr('পরীক্ষামূলক','Sandbox'))),
                DropdownMenuItem(value: 'live', child: Text(tr('লাইভ','Live'))),
              ],
              onChanged: (value) {
                if (value != null) {
                  setState(() => _environment[gateway] = value);
                }
              },
            ),
            const SizedBox(height: 12),
            for (var i = 0; i < fields.length; i++)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: TextField(
                  controller: _fields[gateway]![fields[i]],
                  obscureText: secrets.contains(fields[i]),
                  minLines: fields[i] == 'instructions' ? 2 : 1,
                  maxLines: fields[i] == 'instructions' ? 4 : 1,
                  decoration: InputDecoration(
                    labelText: _gatewayFieldLabel(labels[i]),
                    border: const OutlineInputBorder(),
                    helperText: secrets.contains(fields[i]) &&
                            (saved[fields[i]] == true || saved[fields[i]] == 1)
                        ? tr('গোপন তথ্য সংরক্ষিত আছে। ফাঁকা রাখলে আগের মান থাকবে।','Secret is already saved. Leave blank to keep the existing value.')
                        : null,
                  ),
                ),
              ),
            if (gateway == 'sslcommerz')
              Align(
                alignment: Alignment.centerLeft,
                child: Text('${tr('মুদ্রা','Currency')}: BDT'),
              ),
            if (gateway == 'nagad')
              Align(
                alignment: Alignment.centerLeft,
                child: Text('${tr('কলব্যাক URL','Callback URL')}: ${tr('সার্ভার দ্বারা পরিচালিত','Server managed')}'),
              ),
            if (gateway == 'bkash' || gateway == 'shurjopay')
              Align(
                alignment: Alignment.centerLeft,
                child: Text('${tr('কলব্যাক URL','Callback URL')}: ${tr('সার্ভার নিয়ন্ত্রিত','Server managed')}'),
              ),
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed:
                    _saving.contains(gateway) ? null : () => _save(gateway),
                child: Text(_saving.contains(gateway) ? tr('সংরক্ষণ হচ্ছে...','Saving...') : tr('সংরক্ষণ','Save ')),
              ),
            ),
          ],
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AdminScaffold(
      current: 'payment_gateways',
      title: tr('পেমেন্ট গেটওয়ে','Payment Gateways'),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              tr('মার্চেন্ট অ্যাকাউন্ট','Merchant Account'),
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 17),
            ),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              initialValue: _scope,
              decoration: InputDecoration(
                border: const OutlineInputBorder(),
                labelText: tr('অ্যাকাউন্টের ধরন','Account scope'),
              ),
              items: [
                DropdownMenuItem(
                  value: 'central',
                  child:
                      Text(tr('কেন্দ্রীয় - সফটওয়্যার ফি (রেজিস্ট্রেশন / মাসিক)','Central - Software fee (registration / monthly)')),
                ),
                DropdownMenuItem(
                  value: 'customer',
                  child: Text(tr('ISP অ্যাকাউন্ট - গ্রাহকের বিল','ISP account - Customer bills')),
                ),
              ],
              onChanged: _loading
                  ? null
                  : (value) {
                      if (value == null) return;
                      setState(() {
                        _scope = value;
                        _configs.clear();
                        _saved.clear();
                      });
                      _load();
                    },
            ),
            if (_scope == 'customer') ...[
              const SizedBox(height: 12),
              TextField(
                controller: _companyController,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                  labelText: tr('কোম্পানি ID','Company ID'),
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _slugController,
                decoration: InputDecoration(
                  labelText: tr('গ্রাহক পেমেন্ট লিংকের নাম (ঐচ্ছিক)','Customer Payment Link Name (optional)'),
                  hintText: tr('৩-৪০টি ছোট হাতের অক্ষর, সংখ্যা বা হাইফেন','3-40 lowercase letters, digits or hyphens'),
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              FilledButton.tonal(
                onPressed: _loading ? null : _load,
                child: Text(tr('ISP গেটওয়ে লোড করুন','Load ISP Gateways')),
              ),
            ],
            const SizedBox(height: 16),
            const Card(
              child: Padding(
                padding: EdgeInsets.all(12),
                child: Text(
                  'Security: Secret credentials are never displayed after loading. Leave a secret field blank to keep its saved value. Rocket আলাদা API নয়; SSLCommerz account-এর DBBL mobile-banking method enable থাকলে সেই route ব্যবহার করবে। Bank transfer Manual Submit-এ থাকবে।',
                ),
              ),
            ),
            if (_loading)
              const Center(
                child: Padding(
                  padding: EdgeInsets.all(24),
                  child: CircularProgressIndicator(),
                ),
              ),
            if (_error != null)
              Card(
                child: ListTile(
                  leading: const Icon(Icons.error_outline, color: Colors.red),
                  title: Text(_error!),
                  trailing: IconButton(
                    icon: const Icon(Icons.refresh),
                    onPressed: _load,
                  ),
                ),
              ),
            for (final entry in _gateways.entries)
              _gatewayCard(entry.key, entry.value),
          ],
        ),
      ),
    );
  }
}
