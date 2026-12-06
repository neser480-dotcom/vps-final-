import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:telephony/telephony.dart';
import 'package:uuid/uuid.dart';

const apiBase = 'https://app.amaderbill.com';
const secureStore = FlutterSecureStorage();
final telephony = Telephony.instance;

@pragma('vm:entry-point')
void smsBackgroundHandler(SmsMessage message) async {
  WidgetsFlutterBinding.ensureInitialized();
  await _forwardSms(message);
}

Future<void> _forwardSms(SmsMessage sms) async {
  final sender = (sms.address ?? '').trim();
  final body = (sms.body ?? '').trim();
  if (sender.isEmpty || body.isEmpty || body.length > 4000) return;
  if (RegExp(r'\b(otp|one[ -]?time password|verification code|login code|password|pin)\b|ওটিপি|পিন|পাসওয়ার্ড', caseSensitive: false).hasMatch(body)) return;
  if (!RegExp(r'bkash|b-kash|nagad|rocket|dbbl', caseSensitive: false).hasMatch('$sender $body')) return;

  final deviceId = await secureStore.read(key: 'device_id');
  final token = await secureStore.read(key: 'api_token');
  if (deviceId == null || token == null) return;

  final prefs = await SharedPreferences.getInstance();
  final fingerprint = '${sender}_${body}_${sms.date ?? 0}';
  final seen = prefs.getStringList('sent_fingerprints') ?? <String>[];
  if (seen.contains(fingerprint)) return;

  final response = await http.post(
    Uri.parse('$apiBase/api/payment-gateway/sms/inbox'),
    headers: {'Authorization': 'Bearer $token', 'Content-Type': 'application/json'},
    body: jsonEncode({
      'device_id': deviceId,
      'sender': sender,
      'message': body,
      'received_at': DateTime.fromMillisecondsSinceEpoch(sms.date ?? DateTime.now().millisecondsSinceEpoch).toUtc().toIso8601String(),
    }),
  ).timeout(const Duration(seconds: 15));
  if (response.statusCode == 202) {
    seen.add(fingerprint);
    if (seen.length > 500) seen.removeRange(0, seen.length - 500);
    await prefs.setStringList('sent_fingerprints', seen);
  }
}

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const ResponderApp());
}

class ResponderApp extends StatelessWidget {
  const ResponderApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'AmaderBill SMS Responder',
    debugShowCheckedModeBanner: false,
    theme: ThemeData(colorSchemeSeed: const Color(0xff1769aa), useMaterial3: true),
    home: const PairingPage(),
  );
}

class PairingPage extends StatefulWidget {
  const PairingPage({super.key});
  @override
  State<PairingPage> createState() => _PairingPageState();
}

class _PairingPageState extends State<PairingPage> {
  final code = TextEditingController();
  String deviceId = '';
  String status = 'ডিভাইস যুক্ত করা হয়নি';
  bool busy = false;
  bool paired = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    deviceId = await secureStore.read(key: 'device_id') ?? const Uuid().v4();
    final token = await secureStore.read(key: 'api_token');
    if (token != null) {
      setState(() { paired = true; status = 'ডিভাইস যুক্ত আছে'; });
      await _startListening();
    } else {
      await secureStore.write(key: 'device_id', value: deviceId);
      setState(() {});
    }
  }

  Future<void> _startListening() async {
    final granted = await telephony.requestPhoneAndSmsPermissions ?? false;
    if (!granted) {
      setState(() => status = 'SMS permission প্রয়োজন');
      return;
    }
    telephony.listenIncomingSms(
      onNewMessage: (message) => _forwardSms(message),
      onBackgroundMessage: smsBackgroundHandler,
      listenInBackground: true,
    );
    setState(() => status = 'সংযুক্ত • ইনকামিং SMS পর্যবেক্ষণ চলছে');
  }

  Future<void> _pair() async {
    if (code.text.trim().length != 6) {
      setState(() => status = '৬ সংখ্যার Pairing Code দিন');
      return;
    }
    setState(() => busy = true);
    try {
      final response = await http.post(
        Uri.parse('$apiBase/api/sms-responder/claim'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'code': code.text.trim(), 'device_id': deviceId, 'device_name': 'Android SMS Responder'}),
      ).timeout(const Duration(seconds: 20));
      final data = jsonDecode(response.body) as Map<String, dynamic>;
      if (response.statusCode != 200 || data['success'] != true) {
        throw Exception(data['message'] ?? 'Pairing failed');
      }
      await secureStore.write(key: 'api_token', value: data['api_token'] as String);
      await secureStore.write(key: 'device_id', value: deviceId);
      if (!mounted) return;
      setState(() { paired = true; status = 'ISP অ্যাকাউন্টের সঙ্গে যুক্ত হয়েছে'; });
      await _startListening();
    } catch (e) {
      if (mounted) setState(() => status = 'যুক্ত করা যায়নি: $e');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _unlink() async {
    final token = await secureStore.read(key: 'api_token');
    if (token != null) {
      try {
        final response = await http.post(
          Uri.parse('$apiBase/api/sms-responder/devices/${Uri.encodeComponent(deviceId)}/revoke'),
          headers: {'Authorization': 'Bearer $token'},
        ).timeout(const Duration(seconds: 15));
        if (response.statusCode != 200) {
          final data = jsonDecode(response.body);
          throw Exception(data is Map ? (data['message'] ?? 'ডিভাইস বিচ্ছিন্ন করা যায়নি') : 'ডিভাইস বিচ্ছিন্ন করা যায়নি');
        }
      } catch (e) {
        if (mounted) setState(() => status = 'সার্ভার থেকে বিচ্ছিন্ন করা যায়নি: $e');
        return;
      }
    }
    await secureStore.delete(key: 'api_token');
    if (!mounted) return;
    setState(() { paired = false; status = 'ডিভাইস বিচ্ছিন্ন করা হয়েছে'; });
  }

  @override
  void dispose() { code.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('AmaderBill SMS Responder')),
    body: ListView(padding: const EdgeInsets.all(20), children: [
      const Icon(Icons.sms_outlined, size: 64),
      const SizedBox(height: 16),
      Text(status, textAlign: TextAlign.center, style: Theme.of(context).textTheme.titleMedium),
      const SizedBox(height: 12),
      SelectableText('Device ID: $deviceId', textAlign: TextAlign.center),
      const SizedBox(height: 24),
      if (!paired) ...[
        TextField(controller: code, keyboardType: TextInputType.number, maxLength: 6, decoration: const InputDecoration(labelText: 'ISP Admin-এর Pairing Code', border: OutlineInputBorder())),
        const SizedBox(height: 12),
        FilledButton(onPressed: busy ? null : _pair, child: Text(busy ? 'যুক্ত হচ্ছে…' : 'ডিভাইস যুক্ত করুন')),
      ] else ...[
        const ListTile(leading: Icon(Icons.verified_user), title: Text('ডিভাইস Pair করা হয়েছে'), subtitle: Text('শুধু সমর্থিত পেমেন্ট SMS সার্ভারে পাঠানো হবে।')),
        OutlinedButton(onPressed: _startListening, child: const Text('SMS permission / service চালু করুন')),
        TextButton(onPressed: _unlink, child: const Text('এই ফোন বিচ্ছিন্ন করুন')),
      ],
      const SizedBox(height: 20),
      const Text('নিরাপত্তা: OTP, PIN ও verification code পাঠানো হয় না। পেমেন্ট SMS সার্ভারে যাচাই না হওয়া পর্যন্ত স্বয়ংক্রিয় রিচার্জ হবে না.', textAlign: TextAlign.center),
    ]),
  );
}
