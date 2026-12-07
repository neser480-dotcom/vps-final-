import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';
import '../widgets/lang_builder.dart';

class CustomerNotificationsScreen extends StatefulWidget {
  const CustomerNotificationsScreen({super.key});
  @override
  State<CustomerNotificationsScreen> createState() =>
      _CustomerNotificationsScreenState();
}

class _CustomerNotificationsScreenState
    extends State<CustomerNotificationsScreen> {
  static const _switches = [
    ('notifications_enabled', 'All customer notifications', 'সব গ্রাহক নোটিফিকেশন'),
    ('due_reminders_enabled', 'Bill due reminders', 'বিল বকেয়া রিমাইন্ডার'),
    ('recharge_notifications_enabled', 'Recharge notifications', 'রিচার্জ নোটিফিকেশন'),
    ('payment_notifications_enabled', 'Payment notifications', 'পেমেন্ট নোটিফিকেশন'),
    ('ticket_notifications_enabled', 'Support ticket notifications', 'সাপোর্ট টিকিট নোটিফিকেশন'),
    ('package_notifications_enabled', 'Package notifications', 'প্যাকেজ নোটিফিকেশন'),
  ];

  Map<String, dynamic> _settings = {};
  List<Map<String, dynamic>> _history = [];
  bool _loading = true, _saving = false;
  String? _error;
  int _tab = 0;
  final _title = TextEditingController();
  final _body = TextEditingController();
  final _customer = TextEditingController();
  String _audience = 'all';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _title.dispose();
    _body.dispose();
    _customer.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    _error = null;
    try {
      final values = await Future.wait([
        ApiService.customerNotificationSettings(),
        ApiService.customerNotificationHistory(),
      ]);
      _settings = values[0] as Map<String, dynamic>;
      _history = values[1] as List<Map<String, dynamic>>;
    } catch (e) {
      _error = e.toString().replaceFirst('Exception: ', '');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      _settings = await ApiService.saveCustomerNotificationSettings(_settings);
      if (mounted) _toast(tr('নোটিফিকেশন সেটিংস সংরক্ষণ হয়েছে', 'Notification settings saved'), false);
    } catch (e) {
      if (mounted) _toast(e.toString().replaceFirst('Exception: ', ''), true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _broadcast() async {
    if (_title.text.trim().isEmpty || _body.text.trim().isEmpty) {
      _toast(tr('শিরোনাম ও মেসেজ লিখুন', 'Enter a title and message'), true);
      return;
    }
    setState(() => _saving = true);
    try {
      final result = await ApiService.broadcastCustomerNotification({
        'title': _title.text.trim(),
        'body': _body.text.trim(),
        'audience': _audience,
        'customer_id': int.tryParse(_customer.text.trim()),
      });
      _title.clear();
      _body.clear();
      await _load();
      if (mounted) {
        _toast(
          '${tr('প্রাপক', 'Recipients')}: ${result['recipients'] ?? 0}; '
          '${tr('নোটিফিকেশন তৈরি', 'notifications created')}: ${result['notifications_created'] ?? 0}',
          false,
        );
      }
    } catch (e) {
      if (mounted) _toast(e.toString().replaceFirst('Exception: ', ''), true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _toast(String s, bool bad) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(s), backgroundColor: bad ? Colors.red : null),
    );
  }

  @override
  Widget build(BuildContext context) {
    return LangBuilder(
      builder: (_) => AdminScaffold(
        current: 'customer_notifications',
        title: tr('গ্রাহক নোটিফিকেশন', 'Customer Notifications'),
        actions: [
          IconButton(onPressed: _load, icon: const Icon(Icons.refresh)),
        ],
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error!),
                        TextButton(
                          onPressed: _load,
                          child: Text(tr('আবার চেষ্টা করুন', 'Retry')),
                        ),
                      ],
                    ),
                  )
                : Column(
                    children: [
                      SegmentedButton<int>(
                        segments: [
                          ButtonSegment(value: 0, label: Text(tr('সেটিংস', 'Settings'))),
                          ButtonSegment(value: 1, label: Text(tr('নোটিফিকেশন পাঠান', 'Broadcast'))),
                          ButtonSegment(value: 2, label: Text(tr('ইতিহাস', 'History'))),
                        ],
                        selected: {_tab},
                        onSelectionChanged: (v) => setState(() => _tab = v.first),
                      ),
                      Expanded(
                        child: ListView(
                          padding: const EdgeInsets.all(14),
                          children: [
                            if (_tab == 0) ...[
                              for (final item in _switches)
                                SwitchListTile(
                                  title: Text(tr(item.$3, item.$2)),
                                  value: _settings[item.$1] == true ||
                                      _settings[item.$1] == 1 ||
                                      _settings[item.$1] == '1',
                                  onChanged: (v) => setState(() => _settings[item.$1] = v),
                                ),
                              TextFormField(
                                initialValue: '${_settings['due_days_before'] ?? 3}',
                                keyboardType: TextInputType.number,
                                decoration: InputDecoration(
                                  labelText: tr('বিলের তারিখের কত দিন আগে', 'Days before due date'),
                                ),
                                onChanged: (v) => _settings['due_days_before'] = int.tryParse(v) ?? 0,
                              ),
                              TextFormField(
                                initialValue: (_settings['due_reminder_time'] ?? '09:00')
                                    .toString().padRight(5, '0').substring(0, 5),
                                decoration: InputDecoration(
                                  labelText: tr('প্রতিদিন রিমাইন্ডারের সময় (HH:MM)', 'Daily reminder time (HH:MM)'),
                                ),
                                onChanged: (v) => _settings['due_reminder_time'] = v,
                              ),
                              TextFormField(
                                initialValue: '${_settings['overdue_repeat_days'] ?? 1}',
                                keyboardType: TextInputType.number,
                                decoration: InputDecoration(
                                  labelText: tr('বকেয়া রিমাইন্ডার কত দিন পরপর', 'Repeat overdue reminder every (days)'),
                                ),
                                onChanged: (v) => _settings['overdue_repeat_days'] = int.tryParse(v) ?? 1,
                              ),
                              const SizedBox(height: 14),
                              FilledButton(
                                onPressed: _saving ? null : _save,
                                child: Text(_saving ? tr('সংরক্ষণ হচ্ছে…', 'Saving…') : tr('সেটিংস সংরক্ষণ', 'Save Settings')),
                              ),
                            ] else if (_tab == 1) ...[
                              DropdownButtonFormField<String>(
                                initialValue: _audience,
                                decoration: InputDecoration(labelText: tr('প্রাপক', 'Audience')),
                                items: [
                                  DropdownMenuItem(value: 'all', child: Text(tr('সব গ্রাহক', 'All customers'))),
                                  DropdownMenuItem(value: 'due', child: Text(tr('বকেয়া ব্যালেন্স আছে এমন গ্রাহক', 'Customers with due balance'))),
                                  DropdownMenuItem(value: 'single', child: Text(tr('একজন গ্রাহক', 'One customer'))),
                                ],
                                onChanged: (v) => setState(() => _audience = v ?? 'all'),
                              ),
                              if (_audience == 'single')
                                TextField(
                                  controller: _customer,
                                  keyboardType: TextInputType.number,
                                  decoration: InputDecoration(labelText: tr('গ্রাহকের ডাটাবেজ ID', 'Customer database ID')),
                                ),
                              TextField(
                                controller: _title,
                                decoration: InputDecoration(labelText: tr('নোটিফিকেশনের শিরোনাম', 'Notification title')),
                              ),
                              TextField(
                                controller: _body,
                                minLines: 4,
                                maxLines: 8,
                                decoration: InputDecoration(
                                  labelText: tr('নোটিফিকেশন মেসেজ', 'Notification message'),
                                  alignLabelWithHint: true,
                                ),
                              ),
                              const SizedBox(height: 14),
                              FilledButton.icon(
                                onPressed: _saving ? null : _broadcast,
                                icon: const Icon(Icons.send),
                                label: Text(_saving ? tr('পাঠানো হচ্ছে…', 'Sending…') : tr('নোটিফিকেশন পাঠান', 'Send Notification')),
                              ),
                            ] else ...[
                              if (_history.isEmpty)
                                Center(
                                  child: Padding(
                                    padding: const EdgeInsets.all(24),
                                    child: Text(tr('কোনো নোটিফিকেশন ইতিহাস নেই', 'No notification history')),
                                  ),
                                ),
                              for (final n in _history)
                                Card(
                                  child: ListTile(
                                    title: Text('${n['title'] ?? ''}'),
                                    subtitle: Text(
                                      '${n['customer_name'] ?? ''}\n'
                                      '${n['body'] ?? ''}\n'
                                      '${n['sent_at'] ?? n['created_at'] ?? ''}',
                                    ),
                                    isThreeLine: true,
                                    trailing: Icon(
                                      n['is_read'] == 1
                                          ? Icons.mark_email_read
                                          : Icons.mark_email_unread,
                                    ),
                                  ),
                                ),
                            ],
                          ],
                        ),
                      ),
                    ],
                  ),
      ),
    );
  }
}
