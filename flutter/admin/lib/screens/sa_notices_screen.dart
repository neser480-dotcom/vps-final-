import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class SaNoticesScreen extends StatefulWidget {
  final bool addOnly;
  const SaNoticesScreen({super.key, this.addOnly = false});

  @override
  State<SaNoticesScreen> createState() => _SaNoticesScreenState();
}

class _SaNoticesScreenState extends State<SaNoticesScreen> {
  List<Map<String, dynamic>> _rows = [];
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.addOnly) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _editNotice();
      });
    } else {
      _load();
    }
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final rows = await ApiService.superNoticesList();
      if (!mounted) return;
      setState(() => _rows = rows);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  String _v(Map<String, dynamic> row, String key) => row[key]?.toString() ?? '';

  String _dateText(String value) {
    if (value.isEmpty) return '—';
    return value.replaceFirst('T', ' ');
  }

  Color _stateColor(String state) {
    switch (state) {
      case 'live':
        return Colors.green;
      case 'scheduled':
        return Colors.blue;
      case 'expired':
        return Colors.grey;
      default:
        return Colors.orange;
    }
  }

  Future<void> _editNotice([Map<String, dynamic>? row]) async {
    final title = TextEditingController(text: _v(row ?? {}, 'title'));
    final message = TextEditingController(text: _v(row ?? {}, 'message'));
    final company = TextEditingController(text: _v(row ?? {}, 'company_id'));
    DateTime? start = DateTime.tryParse(
      _v(row ?? {}, 'starts_at').replaceFirst(' ', 'T'),
    );
    DateTime? end = DateTime.tryParse(
      _v(row ?? {}, 'ends_at').replaceFirst(' ', 'T'),
    );
    start ??= DateTime.now();
    end ??= start.add(const Duration(days: 1));
    String status =
        _v(row ?? {}, 'status') == 'inactive' ? 'inactive' : 'active';
    bool saving = false;

    String formatDate(DateTime value) {
      String two(int n) => n.toString().padLeft(2, '0');
      return '${value.year}-${two(value.month)}-${two(value.day)}T${two(value.hour)}:${two(value.minute)}';
    }

    Future<DateTime?> chooseDateTime(
      BuildContext dialogContext,
      DateTime initial,
    ) async {
      final date = await showDatePicker(
        context: dialogContext,
        initialDate: initial,
        firstDate: DateTime(2020),
        lastDate: DateTime(2100),
      );
      if (date == null || !dialogContext.mounted) return null;
      final time = await showTimePicker(
        context: dialogContext,
        initialTime: TimeOfDay.fromDateTime(initial),
      );
      if (time == null) return null;
      return DateTime(date.year, date.month, date.day, time.hour, time.minute);
    }

    try {
      final saved = await showDialog<bool>(
        context: context,
        barrierDismissible: false,
        builder: (dialogContext) => StatefulBuilder(
          builder: (context, refresh) => AlertDialog(
            title: Text(row == null ? tr('নতুন রক্ষণাবেক্ষণ নোটিশ','New Maintenance Notice') : tr('নোটিশ সম্পাদনা','Edit Notice')),
            content: SizedBox(
              width: 480,
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(tr('নোটিশের ধরন','Notice type')),
                    const SizedBox(height: 6),
                    InputDecorator(
                      decoration: const InputDecoration(
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      child: Text(tr('রক্ষণাবেক্ষণ নোটিশ','Maintenance notice')),
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      initialValue: status,
                      decoration: InputDecoration(
                        labelText: tr('স্ট্যাটাস','Status'),
                        border: OutlineInputBorder(),
                      ),
                      items: [
                        DropdownMenuItem(value: 'active', child: Text(tr('সক্রিয়','Active'))),
                        DropdownMenuItem(value: 'inactive', child: Text(tr('নিষ্ক্রিয়','Inactive'))),
                      ],
                      onChanged: (v) {
                        if (v != null) refresh(() => status = v);
                      },
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: title,
                      maxLength: 190,
                      decoration: InputDecoration(
                        labelText: tr('শিরোনাম','Title'),
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: message,
                      maxLength: 3000,
                      maxLines: 4,
                      decoration: InputDecoration(
                        labelText: tr('মেসেজ','Message'),
                        alignLabelWithHint: true,
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: company,
                      keyboardType: TextInputType.number,
                      decoration: InputDecoration(
                        labelText: tr('Company ID (ফাঁকা রাখলে সব কোম্পানি)','Company ID (blank = all companies)'),
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 14),
                    OutlinedButton.icon(
                      icon: const Icon(Icons.calendar_month),
                      label: Text(
                          '${tr('শুরু','Start')}: ${formatDate(start!).replaceFirst('T', ' ')}'),
                      onPressed: () async {
                        final picked = await chooseDateTime(context, start!);
                        if (picked != null) refresh(() => start = picked);
                      },
                    ),
                    OutlinedButton.icon(
                      icon: const Icon(Icons.event_available),
                      label: Text(
                          '${tr('শেষ','End')}: ${formatDate(end!).replaceFirst('T', ' ')}'),
                      onPressed: () async {
                        final picked = await chooseDateTime(context, end!);
                        if (picked != null) refresh(() => end = picked);
                      },
                    ),
                    const SizedBox(height: 6),
                    Text(
                      tr('নোটিশটি শুধু শুরুর সময় থেকে শেষ সময় পর্যন্ত দেখা যাবে।','The notice appears only between its start and end time.'),
                      style: TextStyle(fontSize: 12, color: Colors.grey),
                    ),
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed:
                    saving ? null : () => Navigator.pop(dialogContext, false),
                child: Text(tr('বাতিল','Cancel')),
              ),
              FilledButton(
                onPressed: saving
                    ? null
                    : () async {
                        final t = title.text.trim();
                        final m = message.text.trim();
                        final c = company.text.trim();
                        if (t.isEmpty || t.length > 190) {
                          ScaffoldMessenger.of(dialogContext).showSnackBar(
                            SnackBar(content: Text(tr('শিরোনাম আবশ্যক (সর্বোচ্চ ১৯০ অক্ষর)।','Title is required (max 190 characters).'))),
                          );
                          return;
                        }
                        if (m.isEmpty || m.length > 3000) {
                          ScaffoldMessenger.of(dialogContext).showSnackBar(
                            SnackBar(content: Text(tr('মেসেজ আবশ্যক (সর্বোচ্চ ৩০০০ অক্ষর)।','Message is required (max 3000 characters).'))),
                          );
                          return;
                        }
                        if (c.isNotEmpty &&
                            (int.tryParse(c) == null || int.parse(c) <= 0)) {
                          ScaffoldMessenger.of(dialogContext).showSnackBar(
                            SnackBar(content: Text(tr('Company ID ধনাত্মক সংখ্যা হতে হবে অথবা ফাঁকা রাখুন।','Company ID must be a positive number or blank.'))),
                          );
                          return;
                        }
                        if (!end!.isAfter(start!)) {
                          ScaffoldMessenger.of(dialogContext).showSnackBar(
                            SnackBar(content: Text(tr('শেষ সময় শুরুর সময়ের পরে হতে হবে।','End time must be after start time.'))),
                          );
                          return;
                        }

                        refresh(() => saving = true);
                        final body = {
                          'notice_type': 'maintenance',
                          'status': status,
                          'title': t,
                          'message': m,
                          'company_id': c,
                          'starts_at': formatDate(start!),
                          'ends_at': formatDate(end!),
                        };
                        try {
                          if (row == null) {
                            await ApiService.superNoticeCreate(body);
                          } else {
                            final id = int.tryParse(_v(row, 'id'));
                            if (id == null) {
                              throw Exception(tr('নোটিশ ID সঠিক নয়।','Invalid notice ID.'));
                            }
                            await ApiService.superNoticeUpdate(id, body);
                          }
                          if (dialogContext.mounted) {
                            Navigator.pop(dialogContext, true);
                          }
                        } catch (e) {
                          refresh(() => saving = false);
                          if (dialogContext.mounted) {
                            ScaffoldMessenger.of(dialogContext).showSnackBar(
                              SnackBar(
                                  content: Text(e
                                      .toString()
                                      .replaceFirst('Exception: ', ''))),
                            );
                          }
                        }
                      },
                child: saving
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : Text(row == null ? tr('নোটিশ তৈরি করুন','Create Notice') : tr('পরিবর্তন সংরক্ষণ','Save Changes')),
              ),
            ],
          ),
        ),
      );

      if (saved == true && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
              content:
                  Text(row == null ? tr('নোটিশ তৈরি হয়েছে।','Notice created.') : tr('নোটিশ আপডেট হয়েছে।','Notice updated.'))),
        );
        await _load();
      }
    } finally {
      title.dispose();
      message.dispose();
      company.dispose();
    }
  }

  Future<void> _deleteNotice(Map<String, dynamic> row) async {
    final id = int.tryParse(_v(row, 'id'));
    if (id == null) return;

    final confirm = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(tr('নোটিশ ডিলিট করবেন?','Delete Notice?')),
        content: Text('${tr('ডিলিট করবেন','Delete')} "${_v(row, 'title')}"? ${tr('এটি ফেরানো যাবে না।','This cannot be undone.')}'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(tr('বাতিল','Cancel')),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Colors.red),
            onPressed: () => Navigator.pop(context, true),
            child: Text(tr('ডিলিট','Delete')),
          ),
        ],
      ),
    );
    if (confirm != true || !mounted) return;

    try {
      await ApiService.superNoticeDelete(id);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(tr('নোটিশ ডিলিট হয়েছে।','Notice deleted.'))),
      );
      await _load();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    }
  }

  Widget _noticeCard(Map<String, dynamic> row) {
    final state = _v(row, 'state');
    final company = _v(row, 'company_id');
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    _v(row, 'title'),
                    style: const TextStyle(
                        fontSize: 17, fontWeight: FontWeight.bold),
                  ),
                ),
                Chip(
                  label: Text(
                      state.isEmpty ? _v(row, 'status') : state.toUpperCase()),
                  backgroundColor: _stateColor(state).withValues(alpha: 0.12),
                  labelStyle: TextStyle(
                    color: _stateColor(state),
                    fontWeight: FontWeight.bold,
                    fontSize: 11,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(_v(row, 'message')),
            const Divider(height: 22),
            Text('${tr('ধরন','Type')}: ${tr('রক্ষণাবেক্ষণ','Maintenance')}'),
            Text('${tr('শুরু','Start')}: ${_dateText(_v(row, 'starts_at'))}'),
            Text('${tr('শেষ','End')}: ${_dateText(_v(row, 'ends_at'))}'),
            Text(
                '${tr('কোম্পানি','Company')}: ${company.isEmpty || company == 'null' ? tr('সব কোম্পানি','All companies') : '#$company'}'),
            const SizedBox(height: 10),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                TextButton.icon(
                  onPressed: () => _editNotice(row),
                  icon: const Icon(Icons.edit_outlined),
                  label: Text(tr('এডিট','Edit')),
                ),
                TextButton.icon(
                  onPressed: () => _deleteNotice(row),
                  icon: const Icon(Icons.delete_outline, color: Colors.red),
                  label:
                      Text(tr('ডিলিট','Delete'), style: const TextStyle(color: Colors.red)),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return AdminScaffold(
      current: widget.addOnly ? 'sa_notice_add' : 'sa_notices',
      title: widget.addOnly ? tr('নতুন নোটিশ','New Notice') : tr('সব নোটিশ','All Notices'),
      actions: widget.addOnly
          ? const []
          : [
              IconButton(
                tooltip: tr('রিফ্রেশ','Refresh'),
                onPressed: _loading ? null : _load,
                icon: const Icon(Icons.refresh),
              ),
            ],
      body: widget.addOnly
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.campaign_outlined,
                        size: 56, color: Colors.blueGrey),
                    const SizedBox(height: 14),
                    Text(
                      tr('রক্ষণাবেক্ষণ নোটিশ প্রকাশ করুন','Publish a maintenance notice'),
                      textAlign: TextAlign.center,
                      style: TextStyle(
                          fontSize: 18, fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      tr('সব কোম্পানির জন্য অথবা নির্দিষ্ট কোম্পানির জন্য নোটিশ তৈরি করুন। সক্রিয় সময় ও স্ট্যাটাস নির্ধারণ করুন।','Create a notice for all companies or target one company. Set its active period and status.'),
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 18),
                    FilledButton.icon(
                      onPressed: () => _editNotice(),
                      icon: const Icon(Icons.add),
                      label: Text(tr('নতুন নোটিশ','New Notice')),
                    ),
                    const SizedBox(height: 8),
                    TextButton(
                      onPressed: () => Navigator.pushReplacement(
                        context,
                        MaterialPageRoute(
                          builder: (_) => const SaNoticesScreen(),
                        ),
                      ),
                      child: Text(tr('সব নোটিশ দেখুন','View All Notices')),
                    ),
                  ],
                ),
              ),
            )
          : _loading && _rows.isEmpty
              ? const Center(child: CircularProgressIndicator())
              : _error != null && _rows.isEmpty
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
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView(
                        padding: const EdgeInsets.all(14),
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  tr('রক্ষণাবেক্ষণ নোটিশ','Maintenance notices'),
                                  style: TextStyle(
                                      fontSize: 18,
                                      fontWeight: FontWeight.bold),
                                ),
                              ),
                              FilledButton.icon(
                                onPressed: () => _editNotice(),
                                icon: const Icon(Icons.add),
                                label: Text(tr('নতুন নোটিশ','New Notice')),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          if (_error != null)
                            Padding(
                              padding: const EdgeInsets.all(8),
                              child: Text(_error!,
                                  style: const TextStyle(color: Colors.red)),
                            ),
                          if (_rows.isEmpty)
                            Padding(
                              padding: const EdgeInsets.only(top: 50),
                              child: Center(child: Text(tr('কোনো নোটিশ পাওয়া যায়নি।','No notices found.'))),
                            )
                          else
                            ..._rows.map(_noticeCard),
                        ],
                      ),
                    ),
    );
  }
}
