import 'lang.dart';

/// বর্তমান ভাষা অনুযায়ী লেখা (বাংলা / English)
String tr(String bn, String en) => Lang.i.bn ? bn : en;

/// yyyy-MM-dd (Backend-এর তারিখ ফরম্যাট)
String ymd(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// API থেকে আসা সাধারণ status-কে বর্তমান UI ভাষায় দেখায়।
String trStatus(String value) {
  const bn = <String, String>{
    'active': 'সক্রিয়',
    'inactive': 'নিষ্ক্রিয়',
    'paid': 'পরিশোধিত',
    'unpaid': 'বকেয়া',
    'pending': 'অপেক্ষমাণ',
    'pending_review': 'যাচাই অপেক্ষমাণ',
    'approved': 'অনুমোদিত',
    'rejected': 'বাতিল',
    'failed': 'ব্যর্থ',
    'sent': 'পাঠানো হয়েছে',
    'success': 'সফল',
    'processing': 'প্রক্রিয়াধীন',
    'resolved': 'সমাধান হয়েছে',
    'open': 'খোলা',
    'closed': 'বন্ধ',
    'verified': 'যাচাইকৃত',
    'needs_review': 'যাচাই প্রয়োজন',
    'waiting_user': 'গ্রাহকের অপেক্ষায়',
    'in_progress': 'চলমান',
    'expired': 'মেয়াদ শেষ',
    'disabled': 'নিষ্ক্রিয়',
    'enabled': 'সক্রিয়',
  };
  const en = <String, String>{
    'pending_review': 'Pending review',
    'needs_review': 'Needs review',
    'waiting_user': 'Waiting for user',
    'in_progress': 'In progress',
  };
  final key = value.trim().toLowerCase();
  if (Lang.i.bn) return bn[key] ?? value;
  return en[key] ?? (key.isEmpty ? value : key[0].toUpperCase() + key.substring(1));
}
