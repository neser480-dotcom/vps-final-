import 'package:flutter_test/flutter_test.dart';
import 'package:amaderbill_sms_responder/main.dart';

void main() {
  testWidgets('shows AmaderBill SMS Responder pairing screen', (tester) async {
    await tester.pumpWidget(const ResponderApp());
    expect(find.text('AmaderBill SMS Responder'), findsOneWidget);
    expect(find.text('ডিভাইস যুক্ত করুন'), findsOneWidget);
  });
}
