import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';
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
    if (file.path == null) { _message('এই ফাইলটি পড়া যাচ্ছে না। আবার নির্বাচন করুন।', error: true); return; }
    setState(() => _file = file);
  }

  Future<void> _upload() async {
    final path = _file?.path, name = _versionName.text.trim();
    final code = int.tryParse(_versionCode.text.trim());
    if (path == null || !path.toLowerCase().endsWith('.apk')) { _message('একটি APK ফাইল নির্বাচন করুন।', error: true); return; }
    if (name.isEmpty || code == null || code <= 0) { _message('Version name এবং সঠিক Version code দিন।', error: true); return; }
    setState(() { _uploading = true; _progress = 0; });
    try {
      await ApiService.uploadSaApk(path: path, appType: _appType, versionName: name,
          versionCode: code, releaseNotes: _notes.text.trim(), publish: _publish,
          onSendProgress: (sent, total) { if (mounted && total > 0) setState(() => _progress = sent / total); });
      if (!mounted) return;
      _versionName.clear(); _notes.clear(); _file = null;
      _message('APK আপলোড সফল হয়েছে।');
      await _load();
    } catch (e) { _message(e.toString().replaceFirst('Exception: ', ''), error: true); }
    finally { if (mounted) setState(() => _uploading = false); }
  }

  Future<void> _toggle(Map<String, dynamic> row) async {
    final published = row['is_published'] == true;
    final action = published ? 'Unpublish' : 'Publish';
    final yes = await showDialog<bool>(context: context, builder: (ctx) => AlertDialog(
      title: Text('$action APK?'),
      content: Text('${row['app_name'] ?? row['app_type']} — ${row['version_name']} (${row['version_code']})'),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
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
      _message('Delete করার আগে APK-টি Unpublish করুন।', error: true);
      return;
    }
    final yes = await showDialog<bool>(context: context, builder: (ctx) => AlertDialog(
      title: const Text('APK স্থায়ীভাবে Delete করবেন?'),
      content: Text(
        '${row['app_name'] ?? row['app_type']} — ${row['version_name']} (${row['version_code']})\n\n'
        'Database record এবং সার্ভারের APK ফাইল দুটোই মুছে যাবে। এই কাজটি ফেরানো যাবে না।',
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: Colors.red.shade700),
          onPressed: () => Navigator.pop(ctx, true),
          child: const Text('Delete permanently'),
        ),
      ],
    ));
    if (yes != true) return;
    try {
      await ApiService.deleteSaApkRelease((row['id'] as num).toInt());
      _message('APK release Delete হয়েছে।');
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
    current: 'sa_updates', title: 'APK Management',
    body: RefreshIndicator(onRefresh: _load, child: ListView(padding: const EdgeInsets.all(16), children: [
      Card(child: Padding(padding: const EdgeInsets.all(16), child: Column(
        crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Upload New Release', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(initialValue: _appType, decoration: const InputDecoration(labelText: 'App'),
            items: const [DropdownMenuItem(value: 'admin', child: Text('Amader Bill Admin')),
              DropdownMenuItem(value: 'customer', child: Text('Amader Bill Customer')),
              DropdownMenuItem(value: 'responder', child: Text('AmaderBill SMS Responder'))],
            onChanged: _uploading ? null : (v) => setState(() { _appType = v ?? 'admin'; _versionCode.clear(); })),
          TextField(controller: _versionName, decoration: const InputDecoration(labelText: 'Version name', hintText: '1.0.3')),
          TextField(controller: _versionCode, keyboardType: TextInputType.number,
              decoration: const InputDecoration(labelText: 'Version code')),
          TextField(controller: _notes, maxLines: 3, decoration: const InputDecoration(labelText: 'Release notes')),
          const SizedBox(height: 10),
          OutlinedButton.icon(onPressed: _uploading ? null : _pickApk,
              icon: const Icon(Icons.file_open), label: Text(_file?.name ?? 'Select APK file')),
          SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('Upload and publish now'),
              value: _publish, onChanged: _uploading ? null : (v) => setState(() => _publish = v)),
          if (_uploading) ...[LinearProgressIndicator(value: _progress == 0 ? null : _progress),
            const SizedBox(height: 6), Text('${(_progress * 100).round()}% uploaded')],
          SizedBox(width: double.infinity, child: FilledButton.icon(onPressed: _uploading ? null : _upload,
              icon: const Icon(Icons.upload), label: Text(_uploading ? 'Uploading…' : 'Upload APK'))),
        ],
      ))),
      const SizedBox(height: 12),
      Row(children: [
        const Expanded(child: Text('Releases', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold))),
        SizedBox(width: 145, child: DropdownButtonFormField<String>(initialValue: _filter,
          decoration: const InputDecoration(isDense: true, labelText: 'App filter'),
          items: const [DropdownMenuItem(value: '', child: Text('All apps')),
            DropdownMenuItem(value: 'admin', child: Text('Admin')),
            DropdownMenuItem(value: 'customer', child: Text('Customer')),
            DropdownMenuItem(value: 'responder', child: Text('SMS Responder'))],
          onChanged: (v) { setState(() => _filter = v ?? ''); _load(); })),
      ]),
      if (_loading) const Padding(padding: EdgeInsets.all(28), child: Center(child: CircularProgressIndicator())),
      if (_error != null) Card(child: ListTile(leading: const Icon(Icons.error_outline, color: Colors.red),
          title: Text(_error!), trailing: IconButton(icon: const Icon(Icons.refresh), onPressed: _load))),
      if (!_loading && _error == null && _rows.isEmpty)
        const Padding(padding: EdgeInsets.all(28), child: Center(child: Text('কোনো APK release নেই।'))),
      for (final row in _rows) Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(
        crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [Expanded(child: Text('${row['app_name'] ?? row['app_type']}',
              style: const TextStyle(fontWeight: FontWeight.bold))),
            Chip(label: Text(row['is_published'] == true ? 'Published' : 'Unpublished'),
              backgroundColor: row['is_published'] == true ? Colors.green.shade100 : Colors.grey.shade200)]),
          Text('Version ${row['version_name']} (${row['version_code']})'),
          Text('Size: ${row['file_size_label'] ?? '-'}  •  ${row['created_at'] ?? ''}'),
          if ('${row['release_notes'] ?? ''}'.isNotEmpty) Text('${row['release_notes']}'),
          Wrap(alignment: WrapAlignment.end, spacing: 8, children: [
            OutlinedButton(
              onPressed: () => _toggle(row),
              child: Text(row['is_published'] == true ? 'Unpublish' : 'Publish'),
            ),
            OutlinedButton.icon(
              onPressed: row['is_published'] == true ? null : () => _delete(row),
              icon: const Icon(Icons.delete_outline),
              label: const Text('Delete'),
              style: OutlinedButton.styleFrom(foregroundColor: Colors.red.shade700),
            ),
          ]),
        ],
      ))),
    ])),
  );
}
