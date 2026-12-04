import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import '../core/api_client.dart';

@pragma('vm:entry-point')
Future<void> customerFirebaseBackgroundHandler(RemoteMessage message) async {
  // Notification payloads are displayed by Android when the app is backgrounded.
}

class CustomerPushService {
  static bool _ready = false;
  static bool _refreshListenerAdded = false;
  static Future<void>? _initFuture;

  static Future<void> initialize() {
    if (_ready) return Future<void>.value();
    return _initFuture ??= _initialize().whenComplete(() => _initFuture = null);
  }

  static Future<void> _initialize() async {
    try {
      // Android Firebase options are generated from android/app/google-services.json.
      await Firebase.initializeApp();
      FirebaseMessaging.onBackgroundMessage(customerFirebaseBackgroundHandler);
      _ready = true;
      if (!_refreshListenerAdded) {
        _refreshListenerAdded = true;
        FirebaseMessaging.instance.onTokenRefresh.listen((token) {
          _sendToken(token);
        });
      }
    } catch (error) {
      // Firebase is optional until the ISP owner configures the Android app.
      // The app and its normal login/dashboard must continue working.
    }
  }

  static Future<void> registerCurrentToken() async {
    if (!_ready) await initialize();
    if (!_ready || !await ApiClient.hasSession()) return;
    try {
      await FirebaseMessaging.instance.requestPermission(
        alert: true, badge: true, sound: true,
      );
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null && token.isNotEmpty) await _sendToken(token);
    } catch (_) {}
  }

  static Future<void> _sendToken(String token) async {
    if (!await ApiClient.hasSession()) return;
    try {
      await ApiClient.dio.post('/customer/notifications/devices', data: {
        'token': token,
        'platform': 'android',
        'device_name': 'AmaderBill Customer App',
      });
    } catch (_) {}
  }

  static Future<void> unregisterCurrentToken() async {
    if (!_ready || !await ApiClient.hasSession()) return;
    try {
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null) {
        await ApiClient.dio.delete('/customer/notifications/devices',
            data: {'token': token});
      }
    } catch (_) {}
  }
}
