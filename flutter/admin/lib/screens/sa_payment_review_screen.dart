import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class SaPaymentReviewScreen extends StatefulWidget {
  const SaPaymentReviewScreen({super.key});
  @override
  State<SaPaymentReviewScreen> createState() => _SaPaymentReviewScreenState();
}

class _SaPaymentReviewScreenState extends State<SaPaymentReviewScreen> with SingleTickerProviderStateMixin {
  late final TabController _tabs = TabController(length: 3, vsync: this)..addListener(_tabChanged);
  bool _loading = false;
  String _filter = 'attention', _smsFilter = 'pending';
  List<Map<String,dynamic>> _payments=[], _refunds=[], _sms=[];
  String? _error;
  @override void initState(){super.initState();_load();}
  @override void dispose(){_tabs.removeListener(_tabChanged);_tabs.dispose();super.dispose();}
  void _tabChanged(){if(!_tabs.indexIsChanging)_load();}
  String _v(Map<String,dynamic> r,String k)=>r[k]?.toString()??'';
  String _money(dynamic v)=>'৳ ${(num.tryParse('${v??0}')??0).toStringAsFixed(2)}';
  void _msg(String s,{bool error=false}){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(s),backgroundColor:error?Colors.red.shade700:null));}
  Future<void> _load() async{
    setState(()=>_loading=true);_error=null;
    try{
      if(_tabs.index==0)_payments=await ApiService.saPaymentReviewList(_filter);
      if(_tabs.index==1)_refunds=await ApiService.saRefundList();
      if(_tabs.index==2)_sms=await ApiService.saPaymentSmsList(_smsFilter);
    }catch(e){_error=e.toString().replaceFirst('Exception: ','');}
    finally{if(mounted)setState(()=>_loading=false);}
  }
  Future<String?> _note(String title,{String hint='Review note'})async{
    final c=TextEditingController();
    final ok=await showDialog<bool>(context:context,builder:(ctx)=>AlertDialog(
      title:Text(title),content:TextField(controller:c,maxLines:3,decoration:InputDecoration(labelText:hint,border:const OutlineInputBorder())),
      actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:Text(tr('বাতিল','Cancel'))),
        FilledButton(onPressed:()=>Navigator.pop(ctx,true),child:Text(tr('চালিয়ে যান','Continue')))]));
    final value=c.text.trim();c.dispose();return ok==true?value:null;
  }
  Future<void> _paymentAction(Map<String,dynamic> row,String action)async{
    final note=action=='resolve'?await _note(tr('যাচাই নিষ্পত্তি','Resolve review'),hint:tr('কী যাচাই বা সংশোধন করা হয়েছে?','What was checked or corrected?')): '';
    if(action=='resolve'&&(note==null||note.length<3)){_msg(tr('কমপক্ষে ৩ অক্ষরের নোট দিন।','Enter a note with at least 3 characters.'),error:true);return;}
    try{await ApiService.saPaymentReviewAction((row['id'] as num).toInt(),action,note:note??'');_msg(tr('কাজটি সংরক্ষণ হয়েছে।','Action saved.'));await _load();}
    catch(e){_msg(e.toString(),error:true);}
  }
  Future<void> _requestRefund(Map<String,dynamic> row)async{
    final reason=await _note(tr('রিফান্ডের অনুরোধ','Request refund'),hint:tr('রিফান্ডের কারণ','Reason for refund'));
    if (!mounted) return;
    if(reason==null||reason.length<3){_msg(tr('রিফান্ডের কারণ কমপক্ষে ৩ অক্ষরের হতে হবে।','Refund reason must be at least 3 characters.'),error:true);return;}
    final yes=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:Text(tr('রিফান্ডের অনুরোধ করবেন?','Request refund?')),
      content:Text('${tr('ট্রানজেকশন','Transaction')} #${row['id']} — ${_money(row['amount'])}. ${tr('এটি রিফান্ড অনুরোধ তৈরি করবে; সঙ্গে সঙ্গে লেজার পরিবর্তন হবে না।','This creates a refund request; it does not immediately alter the ledger.')} '),
      actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:Text(tr('বাতিল','Cancel'))),FilledButton(onPressed:()=>Navigator.pop(c,true),child:Text(tr('অনুরোধ','Request')))]));
    if (!mounted || yes != true) return;
    try{await ApiService.saRefundRequest((row['id'] as num).toInt(),reason);_msg(tr('রিফান্ডের অনুরোধ জমা হয়েছে।','Refund request submitted.'));_tabs.animateTo(1);await _load();}
    catch(e){_msg(e.toString(),error:true);}
  }
  Future<void> _refundAction(Map<String,dynamic> row,String action)async{
    final id=(row['id'] as num).toInt();
    try{
      if(action=='reconcile'){
        final yes=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:Text(tr('Provider রিফান্ড যাচাই করবেন?','Check provider refund?')),
          content:Text(tr('এটি Provider-এর রিফান্ড স্ট্যাটাস যাচাই করবে।','This checks the provider refund status.')),actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:Text(tr('বাতিল','Cancel'))),FilledButton(onPressed:()=>Navigator.pop(c,true),child:Text(tr('যাচাই করুন','Check')))]));
        if (!mounted || yes != true) return;
        await ApiService.saRefundReconcile(id);
      }else{
        final ref=await _note(tr('Provider রিফান্ড রেফারেন্স','Provider refund reference'),hint:tr('Provider রিফান্ড রেফারেন্স','Provider refund reference'));
        if (!mounted) return;
        final note=await _note(tr('লেজার সমন্বয় নোট','Ledger reconciliation note'),hint:tr('সমন্বয়ের রেফারেন্স ও পরিবর্তনের বিবরণ','Adjustment reference and what was changed'));
        if (!mounted) return;
        if(ref==null||ref.length<3||note==null||note.length<5){_msg(tr('Provider reference এবং reconciliation note আবশ্যক।','Provider reference and reconciliation note are required.'),error:true);return;}
        final yes=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:Text(tr('ম্যানুয়াল সমন্বয় নিশ্চিত করবেন?','Confirm manual reconciliation?')),
          content:Text(tr('Provider রিফান্ড এবং গ্রাহক/SaaS লেজার সমন্বয় সম্পন্ন হওয়ার পরই চালিয়ে যান।','Continue only after the provider refund and customer/SaaS ledger adjustment are completed.')),
          actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:Text(tr('বাতিল','Cancel'))),FilledButton(onPressed:()=>Navigator.pop(c,true),child:Text(tr('নিশ্চিত করুন','Confirm')))]));
        if (!mounted || yes != true) return;
        await ApiService.saRefundResolve(id,note,ref);
      }
      _msg(tr('রিফান্ড আপডেট হয়েছে।','Refund updated.'));await _load();
    }catch(e){_msg(e.toString(),error:true);}
  }
  Future<void> _smsAction(Map<String,dynamic> row,String action)async{
    final note=await _note(action=='reviewed'?tr('SMS প্রমাণ যাচাই','Verify SMS evidence'):tr('SMS বাতিল','Reject SMS'),hint:tr('Provider portal বা bank statement যাচাই নোট','Provider portal/bank statement review note'));
    if(note==null||note.length<3){_msg(tr('কমপক্ষে ৩ অক্ষরের নোট দিন।','Enter a note with at least 3 characters.'),error:true);return;}
    try{await ApiService.saPaymentSmsReview((row['id'] as num).toInt(),action,note);_msg(tr('SMS যাচাই সংরক্ষণ হয়েছে। কোনো পেমেন্ট যোগ হয়নি।','SMS review saved. No payment was applied.'));await _load();}
    catch(e){_msg(e.toString(),error:true);}
  }
  Widget _empty(String text)=>Center(child:Text(text));
  Widget _paymentList()=>ListView(children:[
    Padding(padding:const EdgeInsets.all(10),child:DropdownButtonFormField<String>(initialValue:_filter,decoration:InputDecoration(labelText:tr('ট্রানজেকশন ফিল্টার','Transaction filter')),
      items:[DropdownMenuItem(value:'attention',child:Text(tr('মনোযোগ প্রয়োজন','Attention'))),DropdownMenuItem(value:'needs_review',child:Text(tr('যাচাই প্রয়োজন','Needs review'))),DropdownMenuItem(value:'all',child:Text(tr('সব','All')))],
      onChanged:(v){setState(()=>_filter=v??'attention');_load();})),
    if(_payments.isEmpty)_empty(tr('যাচাই করার মতো কিছু নেই।','Nothing to review.')),
    for(final r in _payments)Card(margin:const EdgeInsets.symmetric(horizontal:10,vertical:5),child:Padding(padding:const EdgeInsets.all(12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
      Text('#${r['id']}  ${_v(r,'transaction_id')}',style:const TextStyle(fontWeight:FontWeight.bold)),
      Text('${_v(r,'gateway')} • ${_v(r,'scope')} • ${_money(r['amount'])}'),
      Text('${tr('স্ট্যাটাস','Status')}: ${trStatus(_v(r,'status'))} • ${tr('কোম্পানি','Company')}: ${_v(r,'company_id')}'),
      Text('${tr('গেটওয়ে রেফারেন্স','Gateway ref')}: ${_v(r,'gateway_transaction_id')}'),
      Text('${tr('তৈরি','Created')}: ${_v(r,'created_at')}'),
      Wrap(children:[
        if(['pending','verified'].contains(_v(r,'status')))TextButton(onPressed:()=>_paymentAction(r,'retry'),child:Text(tr('সেটেলমেন্ট আবার চেষ্টা','Retry settlement'))),
        if(_v(r,'status')=='needs_review'&&r['review_done']!=true)TextButton(onPressed:()=>_paymentAction(r,'resolve'),child:Text(tr('যাচাই নিষ্পত্তি','Resolve review'))),
        TextButton(onPressed:()=>_requestRefund(r),child:Text(tr('রিফান্ড অনুরোধ','Request refund'))),
      ]),
    ]))),
  ]);
  Widget _refundList()=>ListView(children:[
    if(_refunds.isEmpty)_empty(tr('কোনো রিফান্ড রেকর্ড নেই।','No refund records.')),
    for(final r in _refunds)Card(margin:const EdgeInsets.symmetric(horizontal:10,vertical:5),child:Padding(padding:const EdgeInsets.all(12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
      Text('#${r['id']} • ${_v(r,'refund_transaction_id')}',style:const TextStyle(fontWeight:FontWeight.bold)),
      Text('${_v(r,'gateway')} • ${_money(r['amount'])} • ${trStatus(_v(r,'status'))}'),
      Text('${tr('পেমেন্ট','Payment')}: ${_v(r,'transaction_id')} • ${tr('কোম্পানি','Company')}: ${_v(r,'company_id')}'),
      Text('${tr('Provider রেফারেন্স','Provider ref')}: ${_v(r,'provider_refund_id')}'),
      Wrap(children:[
        if(['processing','needs_review'].contains(_v(r,'status'))&&_v(r,'provider_refund_id').isNotEmpty)TextButton(onPressed:()=>_refundAction(r,'reconcile'),child:Text(tr('Provider যাচাই','Check provider'))),
        if(_v(r,'status')=='needs_review')TextButton(onPressed:()=>_refundAction(r,'resolve'),child:Text(tr('ম্যানুয়ালি নিষ্পত্তি','Resolve manually'))),
      ]),
    ]))),
  ]);
  Widget _smsList()=>ListView(children:[
    Padding(padding:const EdgeInsets.all(10),child:DropdownButtonFormField<String>(initialValue:_smsFilter,decoration:InputDecoration(labelText:tr('SMS ফিল্টার','SMS filter')),
      items:[DropdownMenuItem(value:'pending',child:Text(tr('যাচাই অপেক্ষমাণ','Pending review'))),DropdownMenuItem(value:'reviewed',child:Text(tr('যাচাই হয়েছে','Reviewed'))),DropdownMenuItem(value:'rejected',child:Text(tr('বাতিল','Rejected'))),DropdownMenuItem(value:'all',child:Text(tr('সব','All')))],
      onChanged:(v){setState(()=>_smsFilter=v??'pending');_load();})),
    if(_sms.isEmpty)_empty(tr('কোনো SMS পাওয়া যায়নি।','No SMS messages.')),
    for(final r in _sms)Card(margin:const EdgeInsets.symmetric(horizontal:10,vertical:5),child:Padding(padding:const EdgeInsets.all(12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
      Text('${_v(r,'sender')} • ${_v(r,'provider')}',style:const TextStyle(fontWeight:FontWeight.bold)),
      Text(_v(r,'message_body')),
      Text('${tr('পরিমাণ','Amount')}: ${_money(r['amount'])} • ${tr('প্রেরক','Payer')}: ${_v(r,'payer_phone')}'),
      Text('${tr('ট্রানজেকশন রেফারেন্স','Transaction ref')}: ${_v(r,'provider_trx_id')} • ${tr('স্ট্যাটাস','Status')}: ${trStatus(_v(r,'review_status'))}'),
      if(r['candidate_transactions'] is List)Text('${tr('সম্ভাব্য মিল','Candidates')}: ${(r['candidate_transactions'] as List).length}'),
      if(_v(r,'review_status')=='pending_review')Wrap(children:[
        TextButton(onPressed:()=>_smsAction(r,'reviewed'),child:Text(tr('যাচাই সম্পন্ন চিহ্নিত করুন','Mark reviewed'))),
        TextButton(onPressed:()=>_smsAction(r,'rejected'),child:Text(tr('বাতিল করুন','Reject'))),
      ]) else Text(_v(r,'review_note')),
    ]))),
  ]);
  @override Widget build(BuildContext context)=>AdminScaffold(current:'sa_payment_review',title:tr('পেমেন্ট যাচাই','Payment Review'),
    actions:[IconButton(onPressed:_load,icon:const Icon(Icons.refresh))],
    bottom:TabBar(controller:_tabs,tabs:[Tab(text:tr('পেমেন্ট','Payments')),Tab(text:tr('রিফান্ড','Refunds')),Tab(text:tr('SMS ইনবক্স','SMS Inbox'))]),
    body:_loading?const Center(child:CircularProgressIndicator()):
      _error!=null?Center(child:Column(mainAxisSize:MainAxisSize.min,children:[Text(_error!,textAlign:TextAlign.center),TextButton(onPressed:_load,child:Text(tr('আবার চেষ্টা করুন','Retry')))])):
      TabBarView(controller:_tabs,children:[_paymentList(),_refundList(),_smsList()]),
  );
}
