import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// বাংলা/ইংরেজি ভাষা পরিবর্তন। UI-তে Lang.i.t('key') ব্যবহার করুন।
class Lang extends ChangeNotifier {
  static final Lang i = Lang._();
  Lang._();

  bool bn = true;

  Future<void> load() async {
    final p = await SharedPreferences.getInstance();
    bn = p.getBool('lang_bn') ?? true;
  }

  Future<void> toggle() async {
    bn = !bn;
    notifyListeners();
    final p = await SharedPreferences.getInstance();
    await p.setBool('lang_bn', bn);
  }

  String t(String key, [String? fallback]) => (bn ? _bn : _en)[key] ?? fallback ?? key;

  /// ভাষা বাটনে অন্য ভাষার নাম দেখায়
  String get toggleLabel => bn ? 'English' : 'বাংলা';

  /// বাংলা মোডে ইংরেজি সংখ্যা -> বাংলা সংখ্যা
  String digits(String s) {
    if (!bn) return s;
    const d = '০১২৩৪৫৬৭৮৯';
    return s.replaceAllMapped(RegExp(r'[0-9]'), (m) => d[int.parse(m[0]!)]);
  }

  List<String> get months => bn ? _bnMonths : _enMonths;

  static const _bnMonths = [
    'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
    'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
  ];
  static const _enMonths = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  static const _bn = {
    'support_tickets': 'সাপোর্ট টিকিট',
    'customer_notifications': 'গ্রাহক নোটিফিকেশন',
    'purpose': 'খাত',
    'deposit_report': 'ডিপোজিট রিপোর্ট',
    'message_send': 'মেসেজ পাঠান',
    'message_template': 'এসএমএস টেমপ্লেট',
    'message_accounts': 'অ্যাকাউন্টস',
    'message_log': 'মেসেজ লগ',
    'onu': 'ONU তালিকা',
    'mikrotik': 'MikroTik',
    'bandwidth_items': 'ব্যান্ডউইথ',
    'bandwidth_resellers': 'ব্যান্ডউইথ রিসেলার',
    'bandwidth_collections': 'ব্যান্ডউইথ কালেকশন',
    'support_numbers': 'সাপোর্ট নম্বর',
    'package_changes': 'প্যাকেজ পরিবর্তনের অনুরোধ',
    'amaderbill_numbers': 'আমাদের বিল সাপোর্ট নম্বর',
    'amaderbill_support': 'আমাদের বিল সাপোর্ট পোর্টাল',
    'invoices': 'ইনভয়েস',
    'sa_users': 'ইউজার',
    'sa_permissions': 'অনুমতি',
    'sa_registration_invoices': 'রেজিস্ট্রেশন ইনভয়েস',
    'sa_billing': 'পেমেন্ট করুন',
    'sa_manual_payment': 'ম্যানুয়াল পেমেন্ট',
    'sa_payment_review': 'পেমেন্ট যাচাই',
    'payment_gateways': 'পেমেন্ট গেটওয়ে',
    'sa_pricing': 'বিশেষ মূল্য',
    'sa_billing_extend': 'বিলের সময় বাড়ান',
    'sa_website': 'ওয়েবসাইট পরিচালনা',
    'sa_apk': 'APK পরিচালনা',
    'sa_support_numbers': 'সাপোর্ট নম্বর',
    'sa_notices': 'সব নোটিশ',
    'sa_notice_add': 'নতুন নোটিশ',
    'sa_upgrade': 'প্যাকেজ আপগ্রেড অনুরোধ',
    'sa_ai_chat': 'AI সহায়তা চ্যাট',
    'sa_ai_settings': 'AI সহায়তা সেটিংস',
    'sa_isp_support': 'ISP সাপোর্ট',
    'sa_support_tickets': 'সাপোর্ট টিকিট',
    'tutorial': 'টিউটোরিয়াল',
    'potential': 'সম্ভাব্য',
    'collection': 'কালেকশন',
    'total_customers': 'মোট গ্রাহক',
    'connected_customers': 'সংযোগ গ্রাহক',
    'paid_customers': 'পরিশোধ গ্রাহক',
    'new_customers': 'নতুন গ্রাহক',
    'medium': 'মাধ্যম',
    'all': 'সব',
    'amount': 'Amount',
    'bill_count': 'Bill Count',
    'chart': 'চার্ট',
    'balance': 'ব্যালেন্সঃ',
    'menu_title': '\u0986\u09AE\u09BE\u09A6\u09C7\u09B0 \u09AC\u09BF\u09B2 \u09AE\u09C7\u09A8\u09C1',
    'admin': 'এডমিন',
    'dashboard': 'ড্যাশবোর্ড',
    'area': 'এরিয়া',
    'package': 'প্যাকেজ',
    'customer': 'গ্রাহক(PPPoE)',
    'manager': 'ম্যানেজার',
    'collector': 'কালেক্টর',
    'reseller': 'রিসেলার',
    'deposit': 'ডিপোজিট',
    'report': 'রিপোর্ট',
    'expenditure': 'খরচ',
    'message': 'মেসেজ',
    'netfee_bill': '\u0986\u09AE\u09BE\u09A6\u09C7\u09B0 \u09AC\u09BF\u09B2',
    'last_bill': 'সর্বশেষ বিল',
    'recharge': 'রিচার্জ',
    'bulk_recharge': 'বাল্ক রিচার্জ',
    'active_pppoe': 'অ্যাক্টিভ PPPoE',
    'employee': 'কর্মচারী',
    'olt': 'OLT',
    'olt_monitor': 'OLT মনিটর',
    'interface_monitor': 'ইন্টারফেস মনিটর',
    'customer_traffic': 'গ্রাহক ট্রাফিক',
    'live_fault': 'লাইভ ফল্ট',
    'activity_log': 'অ্যাক্টিভিটি লগ',
    'logout': 'লগ আউট',
    'login': 'লগইন',
    'view_pw': 'পাসওয়ার্ড দেখুন',
    'save_pw': 'পাসওয়ার্ড সেভ করুন',
    'new_acc': 'আপনি কি নতুন একাউন্ট করতে চান?',
    'register': 'রেজিস্ট্রেশন',
    'fill_all': 'ফোন নম্বর ও পাসওয়ার্ড দিন',
    'packages_count': 'প্যাকেজ:',
    'add': 'যোগ করুন',
    'edit': 'এডিট',
    'delete': 'ডিলিট',
    'cancel': 'বাতিল',
    'save': 'সেভ',
    'name': 'নাম',
    'description': 'বিবরণ',
    'confirm_delete': 'ডিলিট করতে চান?',
    'coming_soon': 'শীঘ্রই আসছে',
    'retry': 'আবার চেষ্টা করুন',
    'no_data': 'কোনো তথ্য নেই',
  };

  static const _en = {
    'support_tickets': 'Support Tickets',
    'customer_notifications': 'Customer Notifications',
    'purpose': 'Purpose',
    'deposit_report': 'Deposit Report',
    'message_send': 'Send Message',
    'message_template': 'SMS Template',
    'message_accounts': 'Accounts',
    'message_log': 'Message Log',
    'onu': 'ONU List',
    'mikrotik': 'MikroTik',
    'bandwidth_items': 'Bandwidth',
    'bandwidth_resellers': 'Bandwidth Reseller',
    'bandwidth_collections': 'Bandwidth Collection',
    'support_numbers': 'Support Numbers',
    'package_changes': 'Package Change Requests',
    'amaderbill_numbers': 'AmaderBill Support Numbers',
    'amaderbill_support': 'AmaderBill Support Portal',
    'invoices': 'Invoices',
    'sa_users': 'Users',
    'sa_permissions': 'Permissions',
    'sa_registration_invoices': 'Registration Invoices',
    'sa_billing': 'Pay Now',
    'sa_manual_payment': 'Manual Payment',
    'sa_payment_review': 'Payment Review',
    'payment_gateways': 'Payment Gateways',
    'sa_pricing': 'Negotiated Pricing',
    'sa_billing_extend': 'Extend Due Date',
    'sa_website': 'Manage Website',
    'sa_apk': 'APK Management',
    'sa_support_numbers': 'Support Numbers',
    'sa_notices': 'All Notices',
    'sa_notice_add': 'New Notice',
    'sa_upgrade': 'Package Upgrade Requests',
    'sa_ai_chat': 'AI Help Chat',
    'sa_ai_settings': 'AI Help Settings',
    'sa_isp_support': 'ISP Support',
    'sa_support_tickets': 'Support Tickets',
    'tutorial': 'Tutorial',
    'potential': 'Potential',
    'collection': 'Collection',
    'total_customers': 'Total Customers',
    'connected_customers': 'Connected Customers',
    'paid_customers': 'Paid Customers',
    'new_customers': 'New Customers',
    'medium': 'Medium',
    'all': 'All',
    'amount': 'Amount',
    'bill_count': 'Bill Count',
    'chart': 'Chart',
    'balance': 'Balance:',
    'menu_title': 'Amader Bill Menu',
    'admin': 'Admin',
    'dashboard': 'Dashboard',
    'area': 'Area',
    'package': 'Package',
    'customer': 'Customer(PPPoE)',
    'manager': 'Manager',
    'collector': 'Collector',
    'reseller': 'Reseller',
    'deposit': 'Deposit',
    'report': 'Report',
    'expenditure': 'Expenditure',
    'message': 'Message',
    'netfee_bill': 'Amader Bill',
    'last_bill': 'Last Bill',
    'recharge': 'Recharge',
    'bulk_recharge': 'Bulk Recharge',
    'active_pppoe': 'Active PPPoE',
    'employee': 'Employee',
    'olt': 'OLT',
    'olt_monitor': 'OLT Monitor',
    'interface_monitor': 'Interface Monitor',
    'customer_traffic': 'Customer Traffic',
    'live_fault': 'Live Fault',
    'activity_log': 'Activity Log',
    'logout': 'Logout',
    'login': 'LOGIN',
    'view_pw': 'View Password',
    'save_pw': 'Save Password',
    'new_acc': 'Do you open new account?',
    'register': 'REGISTRATION',
    'fill_all': 'Enter phone and password',
    'packages_count': 'Packages:',
    'add': 'Add',
    'edit': 'Edit',
    'delete': 'Delete',
    'cancel': 'Cancel',
    'save': 'Save',
    'name': 'Name',
    'description': 'Description',
    'confirm_delete': 'Do you want to delete?',
    'coming_soon': 'Coming soon',
    'retry': 'Retry',
    'no_data': 'No Data Found!',
  };
}

/// ভারতীয় গ্রুপিং: 285800 -> 2,85,800
String inr(num v) {
  final s = v.round().toString();
  if (s.length <= 3) return s;
  final last3 = s.substring(s.length - 3);
  final rest = s
      .substring(0, s.length - 3)
      .replaceAllMapped(RegExp(r'\B(?=(\d{2})+(?!\d))'), (m) => ',');
  return '$rest,$last3';
}

/// আন্তর্জাতিক গ্রুপিং: 40000 -> 40,000
String intl(num v) => v
    .round()
    .toString()
    .replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (m) => ',');
