import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../widgets/page_scaffold.dart';

class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  late Future<Map<String, dynamic>> _future;

  @override
  void initState() {
    super.initState();
    _future = ApiService.notifications();
  }

  Future<void> _reload() async {
    setState(() => _future = ApiService.notifications());
    await _future;
  }

  Future<void> _markAll() async {
    try {
      await ApiService.markAllNotificationsRead();
      await _reload();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    }
  }

  Future<void> _markOne(int id) async {
    try {
      await ApiService.markNotificationRead(id);
      await _reload();
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    return PageScaffold(
      title: 'Notifications',
      actions: [
        IconButton(
          tooltip: 'সব পড়া হয়েছে',
          icon: const Icon(Icons.done_all, color: Colors.white),
          onPressed: _markAll,
        ),
      ],
      body: FutureBuilder<Map<String, dynamic>>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) {
            return const Center(child: CircularProgressIndicator());
          }
          if (snap.hasError) {
            return Center(
              child: Text(snap.error.toString().replaceFirst('Exception: ', '')),
            );
          }
          final rows = (snap.data?['notifications'] as List? ?? const [])
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();
          if (rows.isEmpty) {
            return const Center(child: Text('কোনো নোটিফিকেশন নেই'));
          }
          return RefreshIndicator(
            onRefresh: _reload,
            child: ListView.separated(
              itemCount: rows.length,
              separatorBuilder: (_, __) => const Divider(height: 1),
              itemBuilder: (_, i) {
                final row = rows[i];
                final id = int.tryParse('${row['id']}') ?? 0;
                final read = row['is_read'] == true || row['is_read'] == 1;
                return ListTile(
                  tileColor: read ? Colors.white : const Color(0xFFEEF6FF),
                  leading: Icon(
                    read ? Icons.notifications_none : Icons.notifications_active,
                    color: read ? Colors.grey : const Color(0xFF1769D2),
                  ),
                  title: Text('${row['title'] ?? ''}',
                      style: TextStyle(fontWeight: read ? FontWeight.normal : FontWeight.bold)),
                  subtitle: Text('${row['body'] ?? ''}\n${row['created_at'] ?? ''}'),
                  isThreeLine: true,
                  onTap: read || id <= 0 ? null : () => _markOne(id),
                );
              },
            ),
          );
        },
      ),
    );
  }
}
