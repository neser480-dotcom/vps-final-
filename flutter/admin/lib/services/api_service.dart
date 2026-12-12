import 'package:dio/dio.dart';
import '../core/api_client.dart';
import '../models/models.dart';

/// Auth endpoint (Phase 1, তৈরি): /api/mobile/auth/admin/{login,refresh,logout,me,permissions}
/// নিচের /admin/* endpoint গুলোও এখন Backend-এ আছে (Phase 2):
/// POST /auth/admin/login     {username, password} -> {access_token, refresh_token, user}
/// GET  /dashboard            ?year&month&medium -> {potential, collection, percent,
///                              total_customers, new_customers,
///                              connected_customers, connected_amount, connected_new, connected_new_amount,
///                              paid_customers, paid_new, paid_new_amount}
/// GET  /dashboard/chart      ?year&month&mode(amount|count)&medium -> {values:[31 টি সংখ্যা]}
/// GET  /dashboard/people     ?type(collector|reseller)&year&month -> {balance, items:[{name,amount,count}]}
/// GET  /mediums              -> [{id, name}]
/// GET  /areas                -> [{id, name, subtitle, description}]
/// POST /areas                {name, description}
/// PUT  /areas/:id            {name, description}
/// DELETE /areas/:id
/// GET  /packages             ?area_id -> {count, items:[{id, name, created_at, price}]}
class ApiService {
  static String _msg(DioException e) {
    final data = e.response?.data;
    if (data is Map && data['message'] != null) return '${data['message']}';
    return 'সার্ভারের সাথে সংযোগ করা যায়নি';
  }

  static Future<T> _run<T>(Future<T> Function() fn) async {
    try {
      return await fn();
    } on DioException catch (e) {
      throw Exception(_msg(e));
    }
  }

  static List<Map<String, dynamic>> _list(dynamic data) =>
      (data as List).map((e) => Map<String, dynamic>.from(e)).toList();

  // Public ISP registration: Web session cookie + registration CSRF.
  static final Dio _registrationDio = Dio(
    BaseOptions(
      baseUrl: 'https://amaderbill.com',
      connectTimeout: const Duration(seconds: 20),
      receiveTimeout: const Duration(seconds: 20),
      headers: {
        'Accept': 'application/json',
      },
    ),
  );

  static String? _registrationCookie;

  static void _captureRegistrationCookie(Response response) {
    final values = response.headers.map['set-cookie'];
    if (values == null) return;

    for (final value in values) {
      final cookie = value.split(';').first.trim();
      if (cookie.startsWith('ispbilling.sid=')) {
        _registrationCookie = cookie;
      }
    }
  }

  static Options _registrationOptions({bool form = false}) {
    return Options(
      headers: {
        'Cookie': ?_registrationCookie,
        if (form)
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      },
    );
  }

  static Future<Map<String, dynamic>> registrationData() async {
    try {
      _registrationCookie = null;

      final response = await _registrationDio.get(
        '/api/register/data',
      );

      _captureRegistrationCookie(response);

      final data = Map<String, dynamic>.from(response.data);

      if (data['success'] != true) {
        throw Exception(
          data['message'] ??
              'Registration data পাওয়া যায়নি',
        );
      }

      return data;
    } on DioException catch (e) {
      throw Exception(_msg(e));
    }
  }

  static Future<Map<String, dynamic>> registerIsp(
    Map<String, dynamic> values,
  ) async {
    try {
      if (_registrationCookie == null) {
        throw Exception(
            'Registration session পাওয়া যায়নি। আবার চেষ্টা করুন।');
      }

      final response = await _registrationDio.post(
        '/api/register',
        data: values,
        options: _registrationOptions(form: true),
      );

      _captureRegistrationCookie(response);

      return Map<String, dynamic>.from(response.data);
    } on DioException catch (e) {
      final response = e.response;
      if (response?.data is Map) {
        final data = Map<String, dynamic>.from(response!.data);
        throw Exception(
          data['message'] ?? 'Registration ব্যর্থ হয়েছে',
        );
      }
      throw Exception(_msg(e));
    }
  }

  static Future<void> login(String username, String password) => _run(() async {
        try {
          // 1. Username normalize
          final normalizedUsername = username.trim().toLowerCase();

          // 2. Admin Login
          final r = await ApiClient.dio.post(
            '/auth/admin/login',
            data: {
              'username': normalizedUsername,
              'password': password,
              'device_name': 'amaderbill',
            },
          );

          final accessToken = '${r.data['access_token'] ?? ''}';
          final refreshToken = '${r.data['refresh_token'] ?? ''}';

          if (accessToken.isEmpty ||
              refreshToken.isEmpty ||
              accessToken == 'null' ||
              refreshToken == 'null') {
            throw Exception('Login token পাওয়া যায়নি');
          }

          // 3. Save tokens
          await ApiClient.saveTokens(accessToken, refreshToken);

          // 4. Get Admin Profile
          final meResponse = await ApiClient.dio.get('/auth/admin/me');

          final meData = Map<String, dynamic>.from(meResponse.data);

          final profile = meData['user'] is Map
              ? Map<String, dynamic>.from(meData['user'])
              : meData;

          if (profile['id'] == null || profile['role'] == null) {
            throw Exception('Admin profile পাওয়া যায়নি');
          }

          await ApiClient.saveProfile(profile);

          // 5. Get and save permissions
          final permissionData = await permissions();

          if (permissionData['success'] == false) {
            throw Exception(
                'Permission যাচাই করা যায়নি');
          }

          await ApiClient.savePermissions(permissionData);
        } catch (_) {
          // কোনো ধাপে ব্যর্থ হলে সম্পূর্ণ Session পরিষ্কার
          await ApiClient.clearSession();
          rethrow;
        }
      });

  /// Server-এ Refresh Token বাতিল করে, তারপর লোকাল Token মোছে
  static Future<void> logout() async {
    try {
      final rt = await ApiClient.getRefreshToken();
      if (rt != null) {
        await ApiClient.dio
            .post('/auth/admin/logout', data: {'refresh_token': rt});
      }
    } catch (_) {}
    await ApiClient.clearSession();
  }

  /// Backend থেকে নিজের Permission (UI দেখানোর জন্য; আসল যাচাই Backend-এ)
  // Check current ISP software billing status
  static Future<Map<String, dynamic>> billingStatus() => _run(() async {
        final r = await ApiClient.dio.get('/admin/billing-status');
        return Map<String, dynamic>.from(r.data);
      });
  static Future<Map<String, dynamic>> permissions() => _run(() async {
        final r = await ApiClient.dio.get('/auth/admin/permissions');
        return Map<String, dynamic>.from(r.data);
      });

  static Future<DashboardSummary> dashboard(
          int year, int month, String medium) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/dashboard',
            queryParameters: {'year': year, 'month': month, 'medium': medium});
        return DashboardSummary.fromJson(Map<String, dynamic>.from(r.data));
      });

  static Future<List<double>> chart(
          int year, int month, String mode, String medium) =>
      _run(() async {
        final r =
            await ApiClient.dio.get('/admin/dashboard/chart', queryParameters: {
          'year': year,
          'month': month,
          'mode': mode,
          'medium': medium,
        });
        final raw = (r.data['values'] ?? []) as List;
        final values = raw.map((e) => e is num ? e.toDouble() : 0.0).toList();
        return values;
      });

  static Future<PeopleData> people(String type, int year, int month) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/dashboard/people',
            queryParameters: {'type': type, 'year': year, 'month': month});
        return PeopleData.fromJson(Map<String, dynamic>.from(r.data));
      });

  static Future<List<SimpleOption>> mediums() => _run(() async {
        final r = await ApiClient.dio.get('/admin/mediums');
        return _list(r.data).map(SimpleOption.fromJson).toList();
      });

  static Future<List<AreaItem>> areas() => _run(() async {
        final r = await ApiClient.dio.get('/admin/areas');
        return _list(r.data).map(AreaItem.fromJson).toList();
      });

  static Future<void> saveArea(
          {int? id, required String name, required String description}) =>
      _run(() async {
        final body = {'name': name, 'description': description};
        if (id == null) {
          await ApiClient.dio.post('/admin/areas', data: body);
        } else {
          await ApiClient.dio.put('/admin/areas/$id', data: body);
        }
      });

  static Future<void> deleteArea(int id) =>
      _run(() async => ApiClient.dio.delete('/admin/areas/$id'));

  static Future<PackagesData> packages(int? areaId) => _run(() async {
        final r = await ApiClient.dio.get('/admin/packages',
            queryParameters: {'area_id': ?areaId});
        return PackagesData.fromJson(Map<String, dynamic>.from(r.data));
      });
  // Customer list with search and filters
  static Future<Map<String, dynamic>> customers({
    String search = '',
    String status = '',
    String paymentStatus = '',
    int? areaId,
    int page = 1,
    int limit = 30,
  }) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/customers', queryParameters: {
          'search': search,
          'status': status,
          'payment_status': paymentStatus,
          if (areaId != null && areaId > 0) 'area_id': areaId,
          'page': page,
          'limit': limit,
        });
        return Map<String, dynamic>.from(r.data);
      });

  // Customer detail and recent payments
  static Future<Map<String, dynamic>> customerDetail(int id) => _run(() async {
        final r = await ApiClient.dio.get('/admin/customers/$id');
        return Map<String, dynamic>.from(r.data);
      });

  // Create/reset customer mobile-app account
  static Future<Map<String, dynamic>> resetCustomerMobileAccount(
    int id, {
    String password = '',
  }) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/customers/$id/mobile-account',
          data: {
            if (password.trim().isNotEmpty) 'password': password.trim(),
          },
        );
        return Map<String, dynamic>.from(r.data);
      });

  // Super Admin: Software Billing list

  // Customer form: MikroTik routers
  static Future<Map<String, dynamic>> customerMikrotiks() =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/customers/mikrotiks');
        return Map<String, dynamic>.from(r.data);
      });

  // Customer form: Divisions
  static Future<Map<String, dynamic>> customerDivisions() =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/customers/divisions');
        return Map<String, dynamic>.from(r.data);
      });

  // Customer form: Areas by MikroTik
  static Future<Map<String, dynamic>> customerAreas(int mikrotikId) =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/customers/areas',
          queryParameters: {'mikrotik_id': mikrotikId},
        );
        return Map<String, dynamic>.from(r.data);
      });

  // Customer form: Packages by router
  static Future<Map<String, dynamic>> customerPackages(int routerId) =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/customers/packages',
          queryParameters: {'router_id': routerId},
        );
        return Map<String, dynamic>.from(r.data);
      });

  // Customer form: Sub areas
  static Future<Map<String, dynamic>> customerSubAreas(int areaId) =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/customers/sub-areas',
          queryParameters: {'area_id': areaId},
        );
        return Map<String, dynamic>.from(r.data);
      });

  // Customer form: Districts by division
  static Future<Map<String, dynamic>> customerDistricts(int divisionId) =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/customers/districts',
          queryParameters: {'division_id': divisionId},
        );
        return Map<String, dynamic>.from(r.data);
      });

  // Customer form: Upazilas by district
  static Future<Map<String, dynamic>> customerUpazilas(int districtId) =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/customers/upazilas',
          queryParameters: {'district_id': districtId},
        );
        return Map<String, dynamic>.from(r.data);
      });

  // Create customer
  static Future<Map<String, dynamic>> createCustomer(
    Map<String, dynamic> body,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/customers',
          data: body,
        );
        return Map<String, dynamic>.from(r.data);
      });

  // Update customer
  static Future<Map<String, dynamic>> updateCustomer(
    int id,
    Map<String, dynamic> body,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.put(
          '/admin/customers/$id',
          data: body,
        );
        return Map<String, dynamic>.from(r.data);
      });

  // Delete customer
  static Future<Map<String, dynamic>> deleteCustomer(
    int id, {
    bool deleteMikrotik = false,
  }) =>
      _run(() async {
        final r = await ApiClient.dio.delete(
          '/admin/customers/$id',
          data: {'delete_mikrotik': deleteMikrotik},
        );
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> softwareBills({
    String status = '',
    int page = 1,
  }) =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/super/software-billing',
          queryParameters: {
            if (status.isNotEmpty) 'status': status,
            'page': page,
          },
        );
        return Map<String, dynamic>.from(r.data);
      });

  
  // Super Admin: Company pricing detail and history
  static Future<Map<String, dynamic>> pricingCompanyDetail(
    int companyId,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/super/pricing/companies/$companyId',
        );
        return Map<String, dynamic>.from(r.data);
      });

  static Future<List<Map<String, dynamic>>> pricingCompanies(
    String search,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/super/pricing/companies',
          queryParameters: {'search': search},
        );
        return _list(r.data['companies'] ?? []);
      });

  // Super Admin: Save pricing rule
  static Future<Map<String, dynamic>> pricingSave(
    int companyId,
    Map<String, dynamic> body,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/super/pricing/companies/$companyId/rules',
          data: body,
        );
        return Map<String, dynamic>.from(r.data);
      });

  // Super Admin: Enable/disable pricing rule
  static Future<Map<String, dynamic>> pricingToggle(
    int companyId,
    String fee,
    bool enable,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/super/pricing/companies/$companyId/rules/$fee/toggle',
          data: {'enabled': enable},
        );
        return Map<String, dynamic>.from(r.data);
      });

  // Super Admin: Reset pricing rule
  static Future<Map<String, dynamic>> pricingReset(
    int companyId,
    String fee,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/super/pricing/companies/$companyId/rules/$fee/reset',
          data: {},
        );
        return Map<String, dynamic>.from(r.data);
      });

  // ---------------- Collector / Manager / Report / Deposit / Expenditure ----------------

  static Map<String, dynamic> _q(Map<String, dynamic> m) {
    final out = <String, dynamic>{};
    m.forEach((k, v) {
      if (v == null) return;
      if (v is String && v.trim().isEmpty) return;
      out[k] = v;
    });
    return out;
  }

  /// kind: 'collectors' | 'managers'  (Backend: শুধু Admin)
  static Future<Map<String, dynamic>> staffList(String kind, {String search = ''}) =>
      _run(() async {
        final r = await ApiClient.dio
            .get('/admin/$kind', queryParameters: _q({'search': search}));
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> staffProfile(String kind, int id) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/$kind/$id/profile');
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> collectorBalance(int id) => _run(() async {
        final r = await ApiClient.dio.get('/admin/collectors/$id/balance');
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> collectionReport({
    String search = '',
    String from = '',
    String to = '',
    int page = 1,
    int limit = 30,
  }) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/reports/collection',
            queryParameters: _q({
              'search': search,
              'from_date': from,
              'to_date': to,
              'page': page,
              'limit': limit,
            }));
        return Map<String, dynamic>.from(r.data);
      });

  static Future<List<Map<String, dynamic>>> depositCollectors() => _run(() async {
        final r = await ApiClient.dio.get('/admin/reports/collector-deposit/collectors');
        return _list(r.data['collectors'] ?? []);
      });

  static Future<Map<String, dynamic>> collectorDeposits({
    int? collectorId,
    String from = '',
    String to = '',
    int page = 1,
    int limit = 30,
  }) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/reports/collector-deposit',
            queryParameters: _q({
              'collector_id': collectorId,
              'from_date': from,
              'to_date': to,
              'page': page,
              'limit': limit,
            }));
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> expenditures({
    String from = '',
    String to = '',
  }) =>
      _run(() async {
        final filtered = from.isNotEmpty || to.isNotEmpty;
        final r = await ApiClient.dio.get('/admin/expenditures',
            queryParameters: _q({
              'date_from': from,
              'date_to': to,
              if (filtered) 'filter': '1',
            }));
        return Map<String, dynamic>.from(r.data);
      });

  /// শুধু Admin (Backend যাচাই করে)
  static Future<void> addExpenditure({
    required int typeId,
    required String name,
    required num amount,
  }) =>
      _run(() async {
        await ApiClient.dio.post('/admin/expenditures',
            data: {'type_id': typeId, 'name': name, 'amount': amount});
      });

  // ==================== MikroTik API ====================

  static Future<Map<String, dynamic>> mikrotikRouters() =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/mikrotik');
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> mikrotikCreate(
    Map<String, dynamic> body,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/mikrotik',
          data: body,
        );
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> mikrotikUpdate(
    int id,
    Map<String, dynamic> body,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.put(
          '/admin/mikrotik/$id',
          data: body,
        );
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> mikrotikDelete(int id) =>
      _run(() async {
        final r = await ApiClient.dio.delete('/admin/mikrotik/$id');
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> mikrotikCheck(int id) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/mikrotik/$id/check');
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> mikrotikHistory(int id) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/mikrotik/$id/history');
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> mikrotikPackages(int id) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/mikrotik/$id/packages');
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> mikrotikSyncPackages(int id) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/mikrotik/$id/packages/sync',
          data: {},
        );
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> mikrotikUpdatePackage(
    int id,
    Map<String, dynamic> body,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.put(
          '/admin/mikrotik/packages/$id',
          data: body,
        );
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> mikrotikDeletePackage(int id) =>
      _run(() async {
        final r = await ApiClient.dio.delete('/admin/mikrotik/packages/$id');
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> mikrotikSyncCustomers(
    int id, {
    bool includeInactive = false,
  }) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/mikrotik/$id/customers/sync',
          data: {'include_inactive': includeInactive},
        );
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> mikrotikActiveCustomers(int id) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/mikrotik/$id/customers');
        return Map<String, dynamic>.from(r.data);
      });

  // ==================== Super Admin Users ====================

  static Future<List<Map<String, dynamic>>> superUsers(String search) =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/super/users',
          queryParameters: {'search': search},
        );
        return _list(r.data['users'] ?? r.data['data'] ?? []);
      });

  static Future<Map<String, dynamic>> superUserDetail(int id) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/super/users/$id');
        return Map<String, dynamic>.from(r.data['data']);
      });

  // ==================== Super Admin Permissions ====================

  static Future<Map<String, dynamic>> superUserPermissions(int id) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/super/permissions/$id');
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> superSavePermissions(
    int userId,
    List<String> permissions,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/super/permissions/update',
          data: {
            'user_id': userId,
            'permissions': permissions,
          },
        );
        return Map<String, dynamic>.from(r.data);
      });

  // ==================== Registration Invoices ====================

  static Future<Map<String, dynamic>> registrationInvoices() =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/super/registration-invoices',
        );
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> registrationInvoiceDetail(int id) =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/super/registration-invoices/$id',
        );
        return Map<String, dynamic>.from(r.data['invoice']);
      });

  // ==================== Manual Payments ====================

  static Future<List<Map<String, dynamic>>> manualPendingPayments() =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/super/manual-payments/pending',
        );
        return _list(r.data['rows'] ?? []);
      });

  static Future<Map<String, dynamic>> approveManualPayment(int id) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/super/manual-payments/$id/approve',
          data: {},
        );
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> rejectManualPayment(int id) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/super/manual-payments/$id/reject',
          data: {},
        );
        return Map<String, dynamic>.from(r.data);
      });

  // ==================== Billing Extend ====================

  static Future<List<Map<String, dynamic>>> superBillingExtendList() =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/super/billing-extend/list',
        );
        return _list(r.data['rows'] ?? []);
      });

  static Future<Map<String, dynamic>> superExtendBillingDueDate(
    int billingId,
    String dueDate,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/super/billing-extend',
          data: {
            'billing_id': billingId,
            'due_date': dueDate,
          },
        );
        return Map<String, dynamic>.from(r.data);
      });

  // ==================== Super Admin Notices ====================

  static Future<List<Map<String, dynamic>>> superNoticesList() =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/super/notices/list');
        return _list(r.data['rows'] ?? []);
      });

  static Future<Map<String, dynamic>> superNoticeCreate(
    Map<String, dynamic> body,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/super/notices',
          data: body,
        );
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> superNoticeUpdate(
    int id,
    Map<String, dynamic> body,
  ) =>
      _run(() async {
        final r = await ApiClient.dio.put(
          '/admin/super/notices/$id',
          data: body,
        );
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> superNoticeDelete(int id) =>
      _run(() async {
        final r = await ApiClient.dio.delete('/admin/super/notices/$id');
        return Map<String, dynamic>.from(r.data);
      });

  // ==================== Payment Gateways ====================

  static Future<Map<String, dynamic>> superPaymentGateways(
    String scope, {
    int? companyId,
  }) =>
      _run(() async {
        final r = await ApiClient.dio.get(
          '/admin/super/payment-gateways/list',
          queryParameters: {
            'scope': scope,
            'company_id': ?companyId,
          },
        );
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> superSavePaymentGateway({
    required String scope,
    required String gateway,
    int? companyId,
    required bool enabled,
    required String environment,
    required Map<String, String> credentials,
    required Map<String, dynamic> settings,
  }) =>
      _run(() async {
        final r = await ApiClient.dio.post(
          '/admin/super/payment-gateways/save',
          data: {
            'scope': scope,
            'gateway': gateway,
            'company_id': ?companyId,
            'enabled': enabled,
            'environment': environment,
            'credentials': credentials,
            'settings': settings,
          },
        );
        return Map<String, dynamic>.from(r.data);
      });


  // ISP Support Tickets (Web support/tickets parity: list and status update).
  static Future<List<Map<String,dynamic>>> saSupportCompanies() => _run(() async {
        final r=await ApiClient.dio.get('/admin/super/support/companies');
        return _list(r.data['data'] ?? []);
      });
  static Future<Map<String, dynamic>> supportTickets({String status = '', String search = '', bool superAdmin = false, int companyId = 0}) =>
      _run(() async {
        final r = await ApiClient.dio.get(superAdmin ? '/admin/super/support-tickets' : '/admin/support-tickets',
            queryParameters: _q({'status': status, 'search': search, if(superAdmin) 'company_id': companyId}));
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> updateSupportTicketStatus(int id, String status, {bool superAdmin = false, int companyId = 0}) =>
      _run(() async {
        final r = await ApiClient.dio.patch(superAdmin ? '/admin/super/support-tickets/$id/status' : '/admin/support-tickets/$id/status',
            data: {'status': status, if(superAdmin) 'company_id': companyId});
        return Map<String, dynamic>.from(r.data);
      });
  static Future<List<Map<String, dynamic>>> supportStaff({bool superAdmin = false, int companyId = 0}) => _run(() async {
        final r = await ApiClient.dio.get(superAdmin ? '/admin/super/support/staff' : '/admin/support/staff', queryParameters: superAdmin ? {'company_id':companyId} : null);
        return _list(r.data['data'] ?? []);
      });

  static Future<List<Map<String, dynamic>>> supportCategories({bool superAdmin = false, int companyId = 0}) => _run(() async {
        final r = await ApiClient.dio.get(superAdmin ? '/admin/super/support/categories' : '/admin/support/categories', queryParameters: superAdmin ? {'company_id':companyId} : null);
        return _list(r.data['data'] ?? []);
      });

  static Future<void> createSupportCategory(String name, {bool superAdmin = false, int companyId = 0}) =>
      _run(() async {
        await ApiClient.dio.post(superAdmin ? '/admin/super/support/categories' : '/admin/support/categories', data: {'name': name, if(superAdmin) 'company_id':companyId});
      });

  static Future<void> deleteSupportCategory(int id, {bool superAdmin = false, int companyId = 0}) => _run(() async {
        await ApiClient.dio.delete(superAdmin ? '/admin/super/support/categories/$id?company_id=$companyId' : '/admin/support/categories/$id');
      });

  static Future<void> createSupportTicket(Map<String, dynamic> body, {bool superAdmin = false, int companyId = 0}) =>
      _run(() async {
        await ApiClient.dio.post(superAdmin ? '/admin/super/support-tickets' : '/admin/support-tickets', data: {...body, if(superAdmin) 'company_id':companyId});
      });

  static Future<void> assignSupportTicket(int id, Map<String, dynamic> body, {bool superAdmin = false, int companyId = 0}) =>
      _run(() async {
        await ApiClient.dio.patch(superAdmin ? '/admin/super/support-tickets/$id/assign' : '/admin/support-tickets/$id/assign', data: {...body, if(superAdmin) 'company_id':companyId});
      });

  static Future<void> deleteSupportTicket(int id, {bool superAdmin = false, int companyId = 0}) => _run(() async {
        await ApiClient.dio.delete(superAdmin ? '/admin/super/support-tickets/$id?company_id=$companyId' : '/admin/support-tickets/$id');
      });



  // Native Flutter counterparts for Web Admin modules.
  static Future<Map<String, dynamic>> webModuleList(
    String module, {String search = '', int page = 1, int limit = 100,
    String resellerId = '', String fromDate = '', String toDate = ''}
  ) => _run(() async {
    final paths = <String, String>{
      'other_customers': '/admin/web/other-customers',
      'bandwidth_items': '/admin/web/bandwidth/items',
      'bandwidth_resellers': '/admin/web/bandwidth/resellers',
      'bandwidth_collections': '/admin/web/bandwidth/collections',
      'support_numbers': '/admin/web/support/numbers',
      'amaderbill_numbers': '/admin/web/amaderbill-support/numbers',
      'package_changes': '/admin/web/support/package-changes',
      'invoices': '/admin/web/invoices',
      'reseller_collection': '/admin/web/reseller-collection',
      'bandwidth_reseller_options': '/admin/web/bandwidth/resellers',
    };
    final path = paths[module];
    if (path == null) throw Exception('Unknown module: $module');
    final r = await ApiClient.dio.get(path, queryParameters: {
      if (search.isNotEmpty) 'search': search,
      if (module == 'other_customers' || module == 'reseller_collection') ...{
        'page': page, 'limit': limit,
      },
      if (resellerId.isNotEmpty) 'reseller_id': resellerId,
      if (fromDate.isNotEmpty) 'from_date': fromDate,
      if (toDate.isNotEmpty) 'to_date': toDate,
    });
    return Map<String, dynamic>.from(r.data);
  });

  static Future<Map<String, dynamic>> webModuleInvoice(int id) => _run(() async {
    final r = await ApiClient.dio.get('/admin/web/invoices/$id');
    return Map<String, dynamic>.from(r.data);
  });

  static Future<void> webModuleSave(String module, Map<String, dynamic> body,
      {int? id}) => _run(() async {
    final paths = <String, String>{
      'bandwidth_items': '/admin/web/bandwidth/items',
      'bandwidth_resellers': '/admin/web/bandwidth/resellers',
      'bandwidth_collections': '/admin/web/bandwidth/collections',
      'support_numbers': '/admin/web/support/numbers',
    };
    final path = paths[module];
    if (path == null) throw Exception('This module cannot be edited.');
    if (id != null && module == 'bandwidth_items') {
      await ApiClient.dio.put('$path/$id', data: body);
    } else {
      await ApiClient.dio.post(path, data: body);
    }
  });

  static Future<void> webModuleDelete(String module, int id) => _run(() async {
    final paths = <String, String>{
      'bandwidth_items': '/admin/web/bandwidth/items',
      'bandwidth_resellers': '/admin/web/bandwidth/resellers',
      'support_numbers': '/admin/web/support/numbers',
    };
    final path = paths[module];
    if (path == null) throw Exception('This module cannot be deleted.');
    await ApiClient.dio.delete('$path/$id');
  });

  static Future<void> decidePackageChange(int id, String action, String source) =>
      _run(() async {
        await ApiClient.dio.patch('/admin/web/support/package-changes/$id/action',
            data: {'action': action, 'source': source});
      });

  // Reseller management (Web reseller portal reused by mobile backend).
  static Future<Map<String, dynamic>> resellers({String search = ''}) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/resellers',
            queryParameters: _q({'search': search}));
        return Map<String, dynamic>.from(r.data);
      });

  static Future<Map<String, dynamic>> resellerOptions() => _run(() async {
        final r = await ApiClient.dio.get('/admin/reseller-options');
        return Map<String, dynamic>.from(r.data);
      });

  static Future<void> createReseller(Map<String, dynamic> body) =>
      _run(() async {
        await ApiClient.dio.post('/admin/resellers', data: body);
      });

  static Future<void> deleteReseller(int id) => _run(() async {
        await ApiClient.dio.delete('/admin/resellers/$id');
      });

  static Future<Map<String, dynamic>> resellerRecharges({String search = '', String status = ''}) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/reseller-recharges',
            queryParameters: _q({'search': search, 'status': status}));
        return Map<String, dynamic>.from(r.data);
      });
  static Future<void> updateResellerRechargeStatus(int id, String status) =>
      _run(() async { await ApiClient.dio.patch('/admin/reseller-recharges/$id/status', data: {'status': status}); });
  static Future<List<Map<String, dynamic>>> resellerSmsRequests({String search = ''}) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/reseller-sms-requests', queryParameters: _q({'search': search}));
        return _list(r.data['data'] ?? []);
      });
  static Future<void> updateResellerSmsStatus(int id, String status) =>
      _run(() async { await ApiClient.dio.patch('/admin/reseller-sms-requests/$id/status', data: {'status': status}); });
  static Future<List<Map<String, dynamic>>> resellerWithdrawals({String search = ''}) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/reseller-withdrawals', queryParameters: _q({'search': search}));
        return _list(r.data['data'] ?? []);
      });
  static Future<void> updateResellerWithdrawalStatus(int id, String status) =>
      _run(() async { await ApiClient.dio.patch('/admin/reseller-withdrawals/$id/status', data: {'status': status}); });

  static Future<List<Map<String, dynamic>>> saUpgradeRequests() => _run(() async {
        final r = await ApiClient.dio.get('/admin/super/upgrade-requests');
        return _list(r.data['requests'] ?? []);
      });
  static Future<void> reviewSaUpgradeRequest(int id, String action, {String note = ''}) =>
      _run(() async {
        await ApiClient.dio.post('/admin/super/upgrade-requests/$id/review',
            data: {'action': action, 'note': note});
      });

  static Future<List<Map<String,dynamic>>> saSupportNumbers() => _run(() async {
    final r=await ApiClient.dio.get('/admin/super/support-numbers');
    return _list(r.data['data']??[]);
  });
  static Future<void> createSaSupportNumber(Map<String,dynamic> body) => _run(() async {
    await ApiClient.dio.post('/admin/super/support-numbers',data:body);
  });
  static Future<void> updateSaSupportNumber(int id,Map<String,dynamic> body) => _run(() async {
    await ApiClient.dio.put('/admin/super/support-numbers/$id',data:body);
  });
  static Future<void> deleteSaSupportNumber(int id) => _run(() async {
    await ApiClient.dio.delete('/admin/super/support-numbers/$id');
  });

  static Future<Map<String,dynamic>> softwareBillCurrent() => _run(() async {
    final r=await ApiClient.dio.get('/admin/software-billing/current');
    return Map<String,dynamic>.from(r.data);
  });

  static Future<Map<String, dynamic>> packageUpgradeOptions() => _run(() async {
    final r = await ApiClient.dio.get('/admin/software-billing/upgrade-options');
    return Map<String, dynamic>.from(r.data);
  });

  static Future<void> requestPackageUpgrade(int packageId, String note) => _run(() async {
    await ApiClient.dio.post('/admin/software-billing/upgrade-request', data: {
      'package_id': packageId,
      'note': note,
    });
  });

  static Future<List<Map<String,dynamic>>> softwareBillHistory() => _run(() async {
    final r=await ApiClient.dio.get('/admin/software-billing/history');
    return _list(r.data['payments']??[]);
  });




  // Super Admin APK releases (same app-download release handlers as Web Admin).
  static Future<List<Map<String, dynamic>>> saApkReleases({String appType = ''}) =>
      _run(() async {
        final r = await ApiClient.dio.get('/admin/super/apk/releases',
            queryParameters: _q({'app_type': appType}));
        return _list(r.data['releases'] ?? []);
      });

  static Future<void> updateSaApkRelease(int id, Map<String, dynamic> body) =>
      _run(() async {
        await ApiClient.dio.put('/admin/super/apk/releases/$id', data: body);
      });

  static Future<void> deleteSaApkRelease(int id) =>
      _run(() async {
        await ApiClient.dio.delete('/admin/super/apk/releases/$id');
      });

  static Future<Map<String, dynamic>> uploadSaApk({
    required String path,
    required String appType,
    required String versionName,
    required int versionCode,
    String releaseNotes = '',
    bool publish = false,
    void Function(int, int)? onSendProgress,
  }) => _run(() async {
        final form = FormData.fromMap({
          'app_type': appType,
          'version_name': versionName,
          'version_code': '$versionCode',
          'release_notes': releaseNotes,
          'publish': publish ? '1' : '0',
          'apk': await MultipartFile.fromFile(path,
              filename: path.split(RegExp(r'[/\\\\]')).last),
        });
        final r = await ApiClient.dio.post('/admin/super/apk/upload',
            data: form,
            options: Options(contentType: 'multipart/form-data',
                sendTimeout: const Duration(minutes: 10),
                receiveTimeout: const Duration(minutes: 10)),
            onSendProgress: onSendProgress);
        return Map<String, dynamic>.from(r.data);
      });


  // Super Admin website content editor (same draft/publish controller as Web Admin).
  static Future<Map<String, dynamic>> saWebsiteDraft() => _run(() async {
        final r = await ApiClient.dio.get('/admin/super/website/draft');
        return Map<String, dynamic>.from(r.data);
      });
  static Future<void> saveSaWebsiteDraft(Map<String, dynamic> content) => _run(() async {
        await ApiClient.dio.put('/admin/super/website/draft', data: {'content': content});
      });
  static Future<void> publishSaWebsite() => _run(() async {
        await ApiClient.dio.post('/admin/super/website/publish');
      });
  static Future<void> restoreSaWebsiteBackup() => _run(() async {
        await ApiClient.dio.post('/admin/super/website/restore-backup');
      });


  static Future<List<Map<String, dynamic>>> saPaymentReviewList(String filter) => _run(() async {
        final r = await ApiClient.dio.get('/admin/super/payment-review/list', queryParameters: {'filter': filter});
        return _list(r.data['items'] ?? []);
      });
  static Future<void> saPaymentReviewAction(int id, String action, {String note = ''}) => _run(() async {
        await ApiClient.dio.post('/admin/super/payment-review/action', data: {'id': id, 'action': action, 'note': note});
      });
  static Future<List<Map<String, dynamic>>> saRefundList() => _run(() async {
        final r = await ApiClient.dio.get('/admin/super/payment-review/refunds');
        return _list(r.data['items'] ?? []);
      });
  static Future<void> saRefundRequest(int paymentTransactionId, String reason) => _run(() async {
        await ApiClient.dio.post('/admin/super/payment-review/refunds/request', data: {'payment_transaction_id': paymentTransactionId, 'reason': reason});
      });
  static Future<void> saRefundReconcile(int id) => _run(() async {
        await ApiClient.dio.post('/admin/super/payment-review/refunds/reconcile', data: {'id': id});
      });
  static Future<void> saRefundResolve(int id, String note, String providerRef) => _run(() async {
        await ApiClient.dio.post('/admin/super/payment-review/refunds/resolve', data: {'id': id, 'note': note, 'provider_refund_id': providerRef});
      });
  static Future<List<Map<String, dynamic>>> saPaymentSmsList(String filter) => _run(() async {
        final r = await ApiClient.dio.get('/admin/super/payment-review/sms', queryParameters: {'filter': filter});
        return _list(r.data['items'] ?? []);
      });
  static Future<void> saPaymentSmsReview(int id, String action, String note) => _run(() async {
        await ApiClient.dio.post('/admin/super/payment-review/sms/review', data: {'id': id, 'action': action, 'note': note});
      });


  static Future<Map<String, dynamic>> saAiStatus() => _run(() async {
        final r = await ApiClient.dio.get('/admin/super/ai/status');
        return Map<String, dynamic>.from(r.data);
      });
  static Future<Map<String, dynamic>> saAiSettings() => _run(() async {
        final r = await ApiClient.dio.get('/admin/super/ai/settings');
        return Map<String, dynamic>.from(r.data);
      });
  static Future<void> saveSaAiSettings(List<Map<String, dynamic>> providers) => _run(() async {
        await ApiClient.dio.put('/admin/super/ai/settings', data: {'providers': providers});
      });
  static Future<Map<String, dynamic>> saAiChat(String message, {String conversationId = ''}) => _run(() async {
        final r = await ApiClient.dio.post('/admin/super/ai/chat', data: {
          'message': message, if (conversationId.isNotEmpty) 'conversation_id': conversationId
        });
        return Map<String, dynamic>.from(r.data);
      });
  static Future<List<Map<String, dynamic>>> saAiConversations() => _run(() async {
        final r = await ApiClient.dio.get('/admin/super/ai/conversations');
        return _list(r.data['conversations'] ?? []);
      });
  static Future<List<Map<String, dynamic>>> saAiHistory(String conversationId) => _run(() async {
        final r = await ApiClient.dio.get('/admin/super/ai/history', queryParameters: {'conversation_id': conversationId});
        return _list(r.data['messages'] ?? []);
      });


  // SMS Board: all operations are delegated to the Web SMS router.
  static Future<List<Map<String, dynamic>>> messageAreas() => _run(() async {
        final r = await ApiClient.dio.get('/admin/message/areas');
        return _list(r.data['data'] ?? []);
      });
  static Future<Map<String, dynamic>> messageBalance() => _run(() async {
        final r = await ApiClient.dio.get('/admin/message/balance');
        return Map<String, dynamic>.from(r.data['data'] ?? {});
      });
  static Future<List<Map<String, dynamic>>> messageLog({required String channel, int page=1, String status='', String q=''}) => _run(() async {
        final r = await ApiClient.dio.get('/admin/message/log', queryParameters: _q({
          'channel': channel, 'page': page, 'size': 50, 'status': status, 'q': q
        }));
        return _list(r.data['rows'] ?? []);
      });
  static Future<Map<String, dynamic>> messagePurchasePrice(String type,int count) => _run(() async {
        final r = await ApiClient.dio.get('/admin/message/purchase/price',queryParameters:{'type':type,'count':count});
        return Map<String,dynamic>.from(r.data);
      });
  static Future<Map<String, dynamic>> createMessagePurchase(String type,int count) => _run(() async {
        final r = await ApiClient.dio.post('/admin/message/purchase',data:{'type':type,'count':count});
        return Map<String,dynamic>.from(r.data['data'] ?? {});
      });
  static Future<List<Map<String, dynamic>>> messageTemplates() => _run(() async {
        final r = await ApiClient.dio.get('/admin/message/templates');
        return _list(r.data['data'] ?? []);
      });
  static Future<void> saveMessageTemplate(String event,Map<String,dynamic> body) => _run(() async {
        await ApiClient.dio.put('/admin/message/templates/$event',data:body);
      });
  static Future<Map<String, dynamic>> previewBulkMessage(Map<String,dynamic> body) => _run(() async {
        final r=await ApiClient.dio.post('/admin/message/bulk/preview',data:body);
        return Map<String,dynamic>.from(r.data['data'] ?? {});
      });
  static Future<Map<String, dynamic>> sendBulkMessage(Map<String,dynamic> body) => _run(() async {
        final r=await ApiClient.dio.post('/admin/message/bulk/send',data:body);
        return Map<String,dynamic>.from(r.data['data'] ?? {});
      });


  static Future<Map<String,dynamic>> customerNotificationSettings() => _run(() async {
    final r=await ApiClient.dio.get('/admin/customer-notifications/settings');
    return Map<String,dynamic>.from(r.data['settings'] ?? {});
  });
  static Future<Map<String,dynamic>> saveCustomerNotificationSettings(Map<String,dynamic> body) => _run(() async {
    final r=await ApiClient.dio.put('/admin/customer-notifications/settings',data:body);
    return Map<String,dynamic>.from(r.data['settings'] ?? {});
  });
  static Future<List<Map<String,dynamic>>> customerNotificationHistory() => _run(() async {
    final r=await ApiClient.dio.get('/admin/customer-notifications/history');
    return _list(r.data['data'] ?? []);
  });
  static Future<Map<String,dynamic>> broadcastCustomerNotification(Map<String,dynamic> body) => _run(() async {
    final r=await ApiClient.dio.post('/admin/customer-notifications/broadcast',data:body);
    return Map<String,dynamic>.from(r.data);
  });


  // TR-069 customer CPE remote management (GenieACS).
  static Future<List<Map<String, dynamic>>> customerRouterDevices({int? companyId}) => _run(() async {
    final r = await ApiClient.dio.get('/admin/routers/devices',
      queryParameters: companyId == null ? null : {'company_id': companyId});
    return _list(r.data['devices'] ?? []);
  });
  static Future<List<Map<String, dynamic>>> discoverCustomerRouters() => _run(() async {
    final r = await ApiClient.dio.get('/admin/routers/discover');
    return _list(r.data['devices'] ?? []);
  });
  static Future<List<Map<String, dynamic>>> searchRouterCustomers(String q, {int? companyId}) => _run(() async {
    final r = await ApiClient.dio.get('/admin/routers/customers', queryParameters: {
      'q': q, if (companyId != null) 'company_id': companyId,
    });
    return _list(r.data['customers'] ?? []);
  });
  static Future<void> enrollCustomerRouter({required int companyId, required int customerId, required String deviceId}) => _run(() async {
    await ApiClient.dio.post('/admin/routers/enroll', data: {
      'company_id': companyId, 'customer_id': customerId, 'genieacs_device_id': deviceId,
    });
  });
  static Future<Map<String, dynamic>> setCustomerRouterPppoe(int id, String username, String password) => _run(() async {
    final r = await ApiClient.dio.post('/admin/routers/devices/$id/pppoe', data: {'username': username, 'password': password});
    return Map<String, dynamic>.from(r.data);
  });
  static Future<Map<String, dynamic>> setCustomerRouterWifi(int id, String ssid, String password) => _run(() async {
    final r = await ApiClient.dio.post('/admin/routers/devices/$id/wifi', data: {'ssid': ssid, 'password': password});
    return Map<String, dynamic>.from(r.data);
  });
  static Future<Map<String, dynamic>> refreshCustomerRouter(int id) => _run(() async {
    final r = await ApiClient.dio.post('/admin/routers/devices/$id/refresh');
    return Map<String, dynamic>.from(r.data);
  });
  static Future<List<Map<String, dynamic>>> customerRouterHistory(int id) => _run(() async {
    final r = await ApiClient.dio.get('/admin/routers/devices/$id/history');
    return _list(r.data['history'] ?? []);
  });

}
