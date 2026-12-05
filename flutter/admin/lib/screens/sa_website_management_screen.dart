import 'dart:convert';
import 'package:material_ui/material_ui.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class SaWebsiteManagementScreen extends StatefulWidget {
  const SaWebsiteManagementScreen({super.key});
  @override
  State<SaWebsiteManagementScreen> createState() => _SaWebsiteManagementScreenState();
}

class _SaWebsiteManagementScreenState extends State<SaWebsiteManagementScreen> {
  final _editor = TextEditingController();
  bool _loading = true, _saving = false;
  String? _error, _updatedAt;

  @override
  void initState() { super.initState(); _load(); }
  @override
  void dispose() { _editor.dispose(); super.dispose(); }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final data = await ApiService.saWebsiteDraft();
      final content = data['content'];
      if (content is! Map) throw Exception('Website draft format is invalid.');
      _editor.text = const JsonEncoder.withIndent('  ').convert(content);
      _updatedAt = data['updated_at']?.toString();
    } catch (e) {
      _error = e.toString().replaceFirst('Exception: ', '');
    } finally { if (mounted) setState(() => _loading = false); }
  }

  Map<String, dynamic> _readContent() {
    final decoded = jsonDecode(_editor.text);
    if (decoded is! Map) throw const FormatException('Root JSON must be an object.');
    return Map<String, dynamic>.from(decoded);
  }

  Future<void> _save() async {
    try {
      final content = _readContent();
      setState(() => _saving = true);
      await ApiService.saveSaWebsiteDraft(content);
      if (mounted) _message('Website draft saved.');
    } catch (e) { if (mounted) _message(e.toString().replaceFirst('Exception: ', ''), error: true); }
    finally { if (mounted) setState(() => _saving = false); }
  }

  Future<void> _publish() async {
    final yes = await showDialog<bool>(context: context, builder: (c) => AlertDialog(
      title: const Text('Publish website?'),
      content: const Text('The current saved draft will replace the live public website.'),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Publish')),
      ],
    ));
    if (yes != true) return;
    try {
      _readContent();
      setState(() => _saving = true);
      await ApiService.saveSaWebsiteDraft(_readContent());
      await ApiService.publishSaWebsite();
      if (mounted) _message('Website published successfully.');
      await _load();
    } catch (e) { if (mounted) _message(e.toString().replaceFirst('Exception: ', ''), error: true); }
    finally { if (mounted) setState(() => _saving = false); }
  }

  Future<void> _restore() async {
    final yes = await showDialog<bool>(context: context, builder: (c) => AlertDialog(
      title: const Text('Restore previous backup?'),
      content: const Text('The previous published website will be loaded into the draft. It will not go live until you publish.'),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Restore backup')),
      ],
    ));
    if (yes != true) return;
    try { setState(() => _saving = true); await ApiService.restoreSaWebsiteBackup(); await _load(); }
    catch (e) { if (mounted) _message(e.toString().replaceFirst('Exception: ', ''), error: true); }
    finally { if (mounted) setState(() => _saving = false); }
  }

  void _format() {
    try { _editor.text = const JsonEncoder.withIndent('  ').convert(_readContent()); }
    catch (e) { _message(e.toString().replaceFirst('FormatException: ', ''), error: true); }
  }

  void _message(String text, {bool error = false}) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text),
      backgroundColor: error ? Colors.red.shade700 : null));
  }

  @override
  Widget build(BuildContext context) => AdminScaffold(
    current: 'sa_website', title: 'Manage Website',
    actions: [IconButton(onPressed: _loading || _saving ? null : _load, icon: const Icon(Icons.refresh))],
    body: _loading ? const Center(child: CircularProgressIndicator()) :
      _error != null ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
        Text(_error!, textAlign: TextAlign.center), TextButton(onPressed: _load, child: const Text('Retry')),
      ])) : Column(children: [
        Padding(padding: const EdgeInsets.fromLTRB(12, 10, 12, 4), child: Row(children: [
          Expanded(child: Text('Draft editor  •  Updated: ${_updatedAt ?? '—'}',
            style: const TextStyle(fontSize: 12, color: Colors.grey))),
          TextButton(onPressed: _saving ? null : _format, child: const Text('Format JSON')),
        ])),
        const Padding(padding: EdgeInsets.symmetric(horizontal: 12), child: Text(
          'Edit the complete version-2 website content JSON. Save Draft stores changes only; Publish makes the saved draft live.',
          style: TextStyle(fontSize: 12, color: Colors.grey))),
        const SizedBox(height: 8),
        Expanded(child: Padding(padding: const EdgeInsets.symmetric(horizontal: 12),
          child: TextField(controller: _editor, expands: true, minLines: null, maxLines: null,
            keyboardType: TextInputType.multiline, textAlignVertical: TextAlignVertical.top,
            style: const TextStyle(fontFamily: 'monospace', fontSize: 12),
            decoration: const InputDecoration(border: OutlineInputBorder(), hintText: 'Website content JSON')))),
        Padding(padding: const EdgeInsets.all(12), child: Wrap(spacing: 8, runSpacing: 8, children: [
          OutlinedButton.icon(onPressed: _saving ? null : _restore, icon: const Icon(Icons.restore), label: const Text('Restore Backup')),
          OutlinedButton.icon(onPressed: _saving ? null : _save, icon: const Icon(Icons.save_outlined), label: const Text('Save Draft')),
          FilledButton.icon(onPressed: _saving ? null : _publish, icon: const Icon(Icons.publish), label: const Text('Publish Website')),
        ])),
      ]),
  );
}
