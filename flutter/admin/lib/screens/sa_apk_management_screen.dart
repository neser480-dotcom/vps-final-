import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class SaApkManagementScreen extends StatefulWidget {
  const SaApkManagementScreen({super.key});
  @override
  State<SaApkManagementScreen> createState() => _SaApkManagementScreenState();
}

class _SaApkManagementScreenState extends State<SaApkManagementScreen> {
  bool _loading = true, _uploading = false, _publish = false;
  String? _error;
  String _filter = '', _appType = 'admin';
  double _progress = 0;
  List<Map<String, dynamic>> _rows = [];
  PlatformFile? _file;
  final _versionName = TextEditingController();
  final _versionCode = TextEditingController();
  final _notes = TextEditingController();

  @override
  void initState() { super.initState(); _load(); }
  @override
  void dispose() { _versionName.dispose(); _versionCode.dispose(); _notes.dispose(); super.dispose(); }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final rows = await ApiService.saApkReleases(appType: _filter);
      if (!mounted) return;
      setState(() => _rows = rows);
      final maxCode = rows.where((r) => r['app_type'] == _appType)
          .fold<int>(0, (m, r) => (r['version_code'] as num?)?.toInt() ?? m);
      if (_versionCode.text.isEmpty) _versionCode.text = '${maxCode + 1}';
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally { if (mounted) setState(() => _loading = false); }
  }

  Future<void> _pickApk() async {
    final files = await FilePicker.pickFiles(type: FileType.custom,
        allowedExtensions: ['apk']);
    if (files.isEmpty) return;
    final file = files.single;
    if (file.path == null) { _message(tr('এই ফাইলটি পড়া যাচ্ছে না। আবার নির্বাচন করুন।', 'This file cannot be read. Please select it again.'), error: true); return; }
    setState(() => _file = file);
  }

  Future<void> _upload() async {
    final path = _file?.path, name = _versionName.text.trim();
    final code = int.tryParse(_versionCode.text.trim());
    if (path == null || !path.toLowerCase().endsWith('.apk')) { _message(tr('একটি APK ফাইল নির্বাচন করুন।', 'Select an APK file.'), error: true); return; }
    if (name.isEmpty || code == null || code <= 0) { _message(tr('Version name এবং সঠিক Version code দিন।', 'Enter a version name and a valid version code.'), error: true); return; }
    setState(() { _uploading = true; _progress = 0; });
    try {
      await ApiService.uploadSaApk(path: path, appType: _appType, versionName: name,
          versionCode: code, releaseNotes: _notes.text.trim(), publish: _publish,
          onSendProgress: (sent, total) { if (mounted && total > 0) setState(() => _progress = sent / total); });
      if (!mounted) return;
      _versionName.clear(); _notes.clear(); _file = null;
      _message(tr('APK আপলোড সফল হয়েছে।', 'APK uploaded successfully.'));
      await _load();
    } catch (e) { _message(e.toString().replaceFirst('Exception: ', ''), error: true); }
    finally { if (mounted) setState(() => _uploading = false); }
  }

  Future<void> _toggle(Map<String, dynamic> row) async {
    final published = row['is_published'] == true;
    final action = published ? tr('প্রকাশ বন্ধ', 'Unpublish') : tr('প্রকাশ করুন', 'Publish');
    final yes = await showDialog<bool>(context: context, builder: (ctx) => AlertDialog(
      title: Text(published ? tr('APK প্রকাশ বন্ধ করবেন?','Unpublish APK?') : tr('APK প্রকাশ করবেন?','Publish APK?')),
      content: Text('${row['app_name'] ?? row['app_type']} — ${row['version_name']} (${row['version_code']})'),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('বাতিল', 'Cancel'))),
        FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(action)),
      ],
    ));
    if (yes != true) return;
    try {
      await ApiService.updateSaApkRelease((row['id'] as num).toInt(), {'is_published': !published});
      await _load();
    } catch (e) { _message(e.toString(), error: true); }
  }

  Future<void> _delete(Map<String, dynamic> row) async {
    if (row['is_published'] == true) {
      _message(tr('ডিলিট করার আগে APK-টির প্রকাশ বন্ধ করুন।', 'Unpublish this APK before deleting it.'), error: true);
      return;
    }
    final yes = await showDialog<bool>(context: context, builder: (ctx) => AlertDialog(
      title: Text(tr('APK স্থায়ীভাবে ডিলিট করবেন?', 'Permanently delete this APK?')),
      content: Text(
        '${row['app_name'] ?? row['app_type']} — ${row['version_name']} (${row['version_code']})\n\n' +
        tr('ডাটাবেজ রেকর্ড এবং সার্ভারের APK ফাইল দুটোই মুছে যাবে। এই কাজটি ফেরানো যাবে না।','Both the database record and server APK file will be deleted. This cannot be undone.'),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('বাতিল', 'Cancel'))),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: Colors.red.shade700),
          onPressed: () => Navigator.pop(ctx, true),
          child: Text(tr('স্থায়ীভাবে ডিলিট', 'Delete permanently')),
        ),
      ],
    ));
    if (yes != true) return;
    try {
      await ApiService.deleteSaApkRelease((row['id'] as num).toInt());
      _message(tr('APK Release ডিলিট হয়েছে।', 'APK release deleted.'));
      await _load();
    } catch (e) {
      _message(e.toString().replaceFirst('Exception: ', ''), error: true);
    }
  }

  void _message(String value, {bool error = false}) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(value),
        backgroundColor: error ? Colors.red.shade700 : null));
  }

  @override
  Widget build(BuildContext context) => AdminScaffold(
    current: 'sa_updates', title: tr('APK পরিচালনা', 'APK Management'),
    body: RefreshIndicator(onRefresh: _load, child: ListView(padding: const EdgeInsets.all(16), children: [
      Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(
        crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(tr('নতুন Release আপলোড', 'Upload New Release'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(initialValue: _appType, decoration: InputDecoration(labelText: tr('অ্যাপ', 'App')),
            items: [DropdownMenuItem(value: 'admin', child: Text(tr('আমাদের বিল এডমিন', 'Amader Bill Admin'))),
              DropdownMenuItem(value: 'customer', child: Text(tr('আমাদের বিল গ্রাহক', 'Amader Bill Customer'))),
              DropdownMenuItem(value: 'responder', child: Text(tr('আমাদের বিল SMS Responder', 'AmaderBill SMS Responder')))],
            onChanged: _uploading ? null : (v) => setState(() { _appType = v ?? 'admin'; _versionCode.clear(); })),
          TextField(controller: _versionName, decoration: InputDecoration(labelText: tr('Version name', 'Version name'), hintText: '1.0.3')),
          TextField(controller: _versionCode, keyboardType: TextInputType.number,
              decoration: InputDecoration(labelText: tr('Version code', 'Version code'))),
          TextField(controller: _notes, maxLines: 3, decoration: InputDecoration(labelText: tr('রিলিজ নোট', 'Release notes'))),
          const SizedBox(height: 10),
          OutlinedButton.icon(onPressed: _uploading ? null : _pickApk,
              icon: const Icon(Icons.file_open), label: Text(_file?.name ?? tr('APK ফাইল নির্বাচন করুন', 'Select APK file'))),
          SwitchListTile(contentPadding: EdgeInsets.zero, title: Text(tr('এখনই আপলোড ও প্রকাশ করুন', 'Upload and publish now')),
              value: _publish, onChanged: _uploading ? null : (v) => setState(() => _publish = v)),
          if (_uploading) ...[LinearProgressIndicator(value: _progress == 0 ? null : _progress),
            const SizedBox(height: 6), Text('${(_progress * 100).round()}% uploaded')],
          SizedBox(width: double.infinity, child: FilledButton.icon(onPressed: _uploading ? null : _upload,
              icon: const Icon(Icons.upload), label: Text(_uploading ? tr('আপলোড হচ্ছে…', 'Uploading…') : tr('APK আপলোড', 'Upload APK')))),
        ],
      ))),
      const SizedBox(height: 12),
      Row(children: [
        Expanded(child: Text(tr('রিলিজসমূহ', 'Releases'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold))),
        SizedBox(width: 145, child: DropdownButtonFormField<String>(initialValue: _filter,
          decoration: InputDecoration(isDense: true, labelText: tr('অ্যাপ ফিল্টার', 'App filter')),
          items: [DropdownMenuItem(value: '', child: Text(tr('সব অ্যাপ', 'All apps'))),
            DropdownMenuItem(value: 'admin', child: Text(tr('এডমিন', 'Admin'))),
            DropdownMenuItem(value: 'customer', child: Text(tr('গ্রাহক', 'Customer'))),
            DropdownMenuItem(value: 'responder', child: Text(tr('SMS Responder', 'SMS Responder')))],
          onChanged: (v) { setState(() => _filter = v ?? ''); _load(); })),
      ]),
      if (_loading) const Padding(padding: EdgeInsets.all(28), child: Center(child: CircularProgressIndicator())),
      if (_error != null) Card(child: ListTile(leading: const Icon(Icons.error_outline, color: Colors.red),
          title: Text(_error!), trailing: IconButton(icon: const Icon(Icons.refresh), onPressed: _load))),
      if (!_loading && _error == null && _rows.isEmpty)
        Padding(padding: const EdgeInsets.all(28), child: Center(child: Text(tr('কোনো APK Release নেই।', 'No APK releases found.')))),
      for (final row in _rows) Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(
        crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [Expanded(child: Text('${row['app_name'] ?? row['app_type']}',
              style: const TextStyle(fontWeight: FontWeight.bold))),
            Chip(label: Text(row['is_published'] == true ? tr('প্রকাশিত', 'Published') : tr('অপ্রকাশিত', 'Unpublished')),
              backgroundColor: row['is_published'] == true ? Colors.green.shade100 : Colors.grey.shade200)]),
          Text('${tr('ভার্সন','Version')} ${row['version_name']} (${row['version_code']})'),
          Text('${tr('সাইজ','Size')}: ${row['file_size_label'] ?? '-'}  •  ${row['created_at'] ?? ''}'),
          if ('${row['release_notes'] ?? ''}'.isNotEmpty) Text('${row['release_notes']}'),
          Wrap(alignment: WrapAlignment.end, spacing: 8, children: [
            OutlinedButton(
              onPressed: () => _toggle(row),
              child: Text(row['is_published'] == true ? tr('প্রকাশ বন্ধ', 'Unpublish') : tr('প্রকাশ করুন', 'Publish')),
            ),
            OutlinedButton.icon(
              onPressed: row['is_published'] == true ? null : () => _delete(row),
              icon: const Icon(Icons.delete_outline),
              label: Text(tr('ডিলিট', 'Delete')),
              style: OutlinedButton.styleFrom(foregroundColor: Colors.red.shade700),
            ),
          ]),
        ],
      ))),
    ])),
  );
}
