import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

class SmsForwarderCard extends StatefulWidget {
  const SmsForwarderCard({super.key});

  @override
  State<SmsForwarderCard> createState() => _SmsForwarderCardState();
}

class _SmsForwarderCardState extends State<SmsForwarderCard> {
  static const _channel = MethodChannel('amaderbill/sms_forwarder');
  static const _defaultEndpoint =
      'https://app.amaderbill.com/api/payment-gateway/sms/inbox';

  final _endpoint = TextEditingController(text: _defaultEndpoint);
  final _token = TextEditingController();
  final _senders = TextEditingController(
    text: 'bKash,NAGAD,DBBL,ROCKET',
  );

  bool _enabled = false;
  bool _permission = false;
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _endpoint.dispose();
    _token.dispose();
    _senders.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (defaultTargetPlatform != TargetPlatform.android) return;
    setState(() => _loading = true);
    try {
      final config = await _channel.invokeMapMethod<String, dynamic>('getConfig');
      if (!mounted) return;
      _endpoint.text = (config?['endpoint'] as String?)?.isNotEmpty == true
          ? config!['endpoint'] as String
          : _defaultEndpoint;
      _token.text = config?['token'] as String? ?? '';
      _senders.text = config?['senders'] as String? ?? _senders.text;
      _enabled = config?['enabled'] == true;
      _permission =
          await _channel.invokeMethod<bool>('hasSmsPermission') ?? false;
      setState(() {});
    } on PlatformException catch (e) {
      if (mounted) setState(() => _error = e.message ?? 'SMS settings unavailable');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<bool> _requestPermission() async {
    try {
      final granted =
          await _channel.invokeMethod<bool>('requestSmsPermission') ?? false;
      if (mounted) setState(() => _permission = granted);
      return granted;
    } on PlatformException catch (e) {
      if (mounted) setState(() => _error = e.message ?? 'Permission request failed');
      return false;
    }
  }

  Future<void> _save() async {
    if (defaultTargetPlatform != TargetPlatform.android) return;
    final endpoint = _endpoint.text.trim();
    final token = _token.text.trim();
    if (!endpoint.startsWith('https://')) {
      setState(() => _error = 'শুধু HTTPS endpoint ব্যবহার করুন।');
      return;
    }
    if (token.length < 32) {
      setState(() => _error = 'Gateway token কমপক্ষে ৩২ অক্ষরের হতে হবে।');
      return;
    }
    if (_senders.text.trim().isEmpty) {
      setState(() => _error = 'Payment SMS sender ID allow-list দিন।');
      return;
    }
    if (_enabled && !_permission && !(await _requestPermission())) {
      setState(() => _error = 'SMS permission ছাড়া forwarding চালু করা যাবে না।');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await _channel.invokeMethod<void>('saveConfig', {
        'endpoint': endpoint,
        'token': token,
        'senders': _senders.text.trim(),
        'enabled': _enabled,
      });
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(_enabled
              ? 'SMS forwarding চালু হয়েছে।'
              : 'SMS forwarding settings সংরক্ষিত হয়েছে।'),
        ),
      );
    } on PlatformException catch (e) {
      if (mounted) setState(() => _error = e.message ?? 'Settings save failed');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (defaultTargetPlatform != TargetPlatform.android) {
      return const SizedBox.shrink();
    }
    return Card(
      margin: const EdgeInsets.only(top: 20, bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Row(
              children: [
                Icon(Icons.sms_outlined),
                SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Android Payment SMS Forwarder',
                    style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            const Text(
              'শুধু bKash, Nagad ও Rocket-এর TrxID/Amount-সহ payment notification HTTPS-এ পাঠাবে। OTP, PIN, password ও login message পাঠাবে না।',
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Enable SMS forwarding'),
              subtitle: Text(_permission
                  ? 'SMS permission granted'
                  : 'SMS permission required'),
              value: _enabled,
              onChanged: _loading
                  ? null
                  : (value) => setState(() => _enabled = value),
            ),
            TextField(
              controller: _endpoint,
              keyboardType: TextInputType.url,
              decoration: const InputDecoration(
                labelText: 'HTTPS SMS Inbox Endpoint',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _token,
              obscureText: true,
              autocorrect: false,
              enableSuggestions: false,
              decoration: const InputDecoration(
                labelText: 'SMS Gateway Bearer Token',
                helperText: 'Server-এর PAYMENT_SMS_GATEWAY_TOKEN-এর সঙ্গে মিলতে হবে।',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _senders,
              minLines: 1,
              maxLines: 2,
              decoration: const InputDecoration(
                labelText: 'Allowed SMS sender IDs',
                helperText: 'কমা দিয়ে আলাদা করুন। Numeric sender হলে provider:senderID লিখুন, যেমন bKash:আপনারSenderID।',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 10),
            if (!_permission)
              Align(
                alignment: Alignment.centerLeft,
                child: OutlinedButton.icon(
                  onPressed: _loading ? null : _requestPermission,
                  icon: const Icon(Icons.lock_open),
                  label: const Text('Grant SMS permission'),
                ),
              ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(
                  _error!,
                  style: const TextStyle(color: Colors.red),
                ),
              ),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: _loading ? null : _save,
                icon: const Icon(Icons.save),
                label: Text(_loading ? 'Saving...' : 'Save SMS Forwarder'),
              ),
            ),
            const SizedBox(height: 8),
            const Text(
              'নিরাপত্তা: Token Android Keystore দিয়ে encrypted থাকে। Network না থাকলে Android WorkManager আবার পাঠানোর চেষ্টা করবে। SMS forwarding কেবল অনুমতি দেওয়ার পর চালু হবে।',
              style: TextStyle(fontSize: 12),
            ),
          ],
        ),
      ),
    );
  }
}
