import 'package:material_ui/material_ui.dart';
import '../core/lang.dart';
import 'app_drawer.dart';

/// নীল অ্যাপ বার + হ্যামবার্গার ড্রয়ার সহ কমন পেজ লেআউট
class AdminScaffold extends StatelessWidget {
  final String current; // ড্রয়ারে হাইলাইট/চেনার জন্য key
  final String title;
  final List<Widget> actions;
  final Widget body;
  final Widget? titleWidget; // দিলে সাধারণ টাইটেল টেক্সটের বদলে এটা দেখায়
  final PreferredSizeWidget? bottom; // অ্যাপ বারের নিচের অংশ (যেমন Area ফিল্টার)

  static const Map<String, String> _bnTitles = {
    'dashboard': 'ড্যাশবোর্ড',
    'area': 'এরিয়া',
    'package': 'প্যাকেজ',
    'customer': 'গ্রাহক (PPPoE)',
    'manager': 'ম্যানেজার',
    'collector': 'কালেক্টর',
    'reseller': 'রিসেলার',
    'deposit': 'ডিপোজিট',
    'report': 'বিল রিপোর্ট',
    'expenditure': 'খরচের রিপোর্ট',
    'employee': 'কর্মচারী',
    'salary': 'বেতন',
    'mikrotik': 'MikroTik রাউটারসমূহ',
    'customer_routers': 'গ্রাহকের রাউটার',
    'olt': 'OLT তালিকা',
    'onu': 'ONU তালিকা',
    'olt_monitor': 'OLT মনিটর',
    'interface_monitor': 'ইন্টারফেস মনিটর',
    'customer_traffic': 'গ্রাহক ট্রাফিক',
    'other_customers': 'অন্যান্য গ্রাহক',
    'reseller_collection': 'রিসেলার কালেকশন',
    'bandwidth_items': 'ব্যান্ডউইথ',
    'bandwidth_resellers': 'ব্যান্ডউইথ রিসেলার',
    'bandwidth_collections': 'ব্যান্ডউইথ কালেকশন',
    'support_numbers': 'সাপোর্ট নম্বর',
    'package_changes': 'প্যাকেজ পরিবর্তনের অনুরোধ',
    'amaderbill_numbers': 'আমাদের বিল সাপোর্ট নম্বর',
    'amaderbill_support': 'আমাদের বিল সাপোর্ট',
    'invoices': 'ইনভয়েস',
    'sa_apk': 'APK পরিচালনা',
    'sa_support_numbers': 'সাপোর্ট নম্বর পরিচালনা',
    'sa_support_tickets': 'সাপোর্ট টিকিট',
    'live_fault': 'লাইভ ফল্ট',
    'active_pppoe': 'সক্রিয় PPPoE',
    'activity_log': 'অ্যাক্টিভিটি লগ',
    'recharge': 'গ্রাহক রিচার্জ',
    'bulk_recharge': 'বাল্ক রিচার্জ',
    'customer_notifications': 'গ্রাহক নোটিফিকেশন',
    'support_tickets': 'সাপোর্ট টিকিট',
    'purpose': 'খরচের খাত',
    'message_send': 'বাল্ক মেসেজ পাঠান',
    'message_template': 'SMS টেমপ্লেট',
    'message_accounts': 'SMS অ্যাকাউন্ট',
    'message_log': 'মেসেজ লগ',
    'deposit_report': 'ডিপোজিট রিপোর্ট',
    'package_upgrade': 'প্যাকেজ আপগ্রেড',
    'netfee_bill': 'আমাদের বিল',
    'last_bill': 'সর্বশেষ বিল',
    'isp_support': 'ISP সাপোর্ট',
    'sa_users': 'ইউজার পরিচালনা',
    'sa_permissions': 'অনুমতি পরিচালনা',
    'sa_registration_invoices': 'রেজিস্ট্রেশন ইনভয়েস',
    'sa_billing': 'সফটওয়্যার বিল',
    'sa_manual_payment': 'ম্যানুয়াল পেমেন্ট',
    'sa_payment_review': 'পেমেন্ট যাচাই',
    'payment_gateways': 'পেমেন্ট গেটওয়ে',
    'sa_pricing': 'বিশেষ মূল্য',
    'sa_billing_extend': 'বিলের সময় বাড়ান',
    'sa_website': 'ওয়েবসাইট পরিচালনা',
    'sa_updates': 'APK পরিচালনা',
    'sa_notices': 'সব নোটিশ',
    'sa_notice_add': 'নতুন নোটিশ',
    'sa_upgrade': 'প্যাকেজ আপগ্রেড অনুরোধ',
    'sa_ai_chat': 'AI সহায়তা চ্যাট',
    'sa_ai_settings': 'AI সহায়তা সেটিংস',
    'sa_isp_support': 'ISP সাপোর্ট',
  };

  const AdminScaffold({
    super.key,
    required this.current,
    required this.title,
    required this.body,
    this.actions = const [],
    this.bottom,
    this.titleWidget,
  });

  @override
  Widget build(BuildContext context) {
    final pageTitle = Lang.i.bn ? (_bnTitles[current] ?? title) : title;
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        title: titleWidget ?? Text(pageTitle, style: const TextStyle(fontSize: 22)),
        actions: actions,
        bottom: bottom,
      ),
      drawer: AppDrawer(current: current),
      body: body,
    );
  }
}
