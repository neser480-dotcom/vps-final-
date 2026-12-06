import 'package:material_ui/material_ui.dart';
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
      actions:[TextButton(onPressed:()=>Navigator.pop(ctx,false),child:const Text('Cancel')),
        FilledButton(onPressed:()=>Navigator.pop(ctx,true),child:const Text('Continue'))]));
    final value=c.text.trim();c.dispose();return ok==true?value:null;
  }
  Future<void> _paymentAction(Map<String,dynamic> row,String action)async{
    final note=action=='resolve'?await _note('Resolve review',hint:'What was checked or corrected?'): '';
    if(action=='resolve'&&(note==null||note.length<3)){_msg('কমপক্ষে ৩ অক্ষরের নোট দিন।',error:true);return;}
    try{await ApiService.saPaymentReviewAction((row['id'] as num).toInt(),action,note:note??'');_msg('Action saved.');await _load();}
    catch(e){_msg(e.toString(),error:true);}
  }
  Future<void> _requestRefund(Map<String,dynamic> row)async{
    final reason=await _note('Request refund',hint:'Reason for refund');
    if (!mounted) return;
    if(reason==null||reason.length<3){_msg('Refund reason কমপক্ষে ৩ অক্ষরের হতে হবে।',error:true);return;}
    final yes=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:const Text('Request refund?'),
      content:Text('Transaction #${row['id']} — ${_money(row['amount'])}. This creates a refund request; it does not immediately alter the ledger.'),
      actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Request'))]));
    if (!mounted || yes != true) return;
    try{await ApiService.saRefundRequest((row['id'] as num).toInt(),reason);_msg('Refund request submitted.');_tabs.animateTo(1);await _load();}
    catch(e){_msg(e.toString(),error:true);}
  }
  Future<void> _refundAction(Map<String,dynamic> row,String action)async{
    final id=(row['id'] as num).toInt();
    try{
      if(action=='reconcile'){
        final yes=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:const Text('Check provider refund?'),
          content:const Text('This checks the provider refund status.'),actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Check'))]));
        if (!mounted || yes != true) return;
        await ApiService.saRefundReconcile(id);
      }else{
        final ref=await _note('Provider refund reference',hint:'Provider refund reference');
        if (!mounted) return;
        final note=await _note('Ledger reconciliation note',hint:'Adjustment reference and what was changed');
        if (!mounted) return;
        if(ref==null||ref.length<3||note==null||note.length<5){_msg('Provider reference এবং reconciliation note আবশ্যক।',error:true);return;}
        final yes=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(title:const Text('Confirm manual reconciliation?'),
          content:const Text('Continue only after the provider refund and customer/SaaS ledger adjustment are completed.'),
          actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Confirm'))]));
        if (!mounted || yes != true) return;
        await ApiService.saRefundResolve(id,note,ref);
      }
      _msg('Refund updated.');await _load();
    }catch(e){_msg(e.toString(),error:true);}
  }
  Future<void> _smsAction(Map<String,dynamic> row,String action)async{
    final note=await _note(action=='reviewed'?'Verify SMS evidence':'Reject SMS',hint:'Provider portal/bank statement review note');
    if(note==null||note.length<3){_msg('কমপক্ষে ৩ অক্ষরের note দিন।',error:true);return;}
    try{await ApiService.saPaymentSmsReview((row['id'] as num).toInt(),action,note);_msg('SMS review saved. No payment was applied.');await _load();}
    catch(e){_msg(e.toString(),error:true);}
  }
  Widget _empty(String text)=>Center(child:Text(text));
  Widget _paymentList()=>ListView(children:[
    Padding(padding:const EdgeInsets.all(10),child:DropdownButtonFormField<String>(initialValue:_filter,decoration:const InputDecoration(labelText:'Transaction filter'),
      items:const [DropdownMenuItem(value:'attention',child:Text('Attention')),DropdownMenuItem(value:'needs_review',child:Text('Needs review')),DropdownMenuItem(value:'all',child:Text('All'))],
      onChanged:(v){setState(()=>_filter=v??'attention');_load();})),
    if(_payments.isEmpty)_empty('Nothing to review.'),
    for(final r in _payments)Card(margin:const EdgeInsets.symmetric(horizontal:10,vertical:5),child:Padding(padding:const EdgeInsets.all(12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
      Text('#${r['id']}  ${_v(r,'transaction_id')}',style:const TextStyle(fontWeight:FontWeight.bold)),
      Text('${_v(r,'gateway')} • ${_v(r,'scope')} • ${_money(r['amount'])}'),
      Text('Status: ${_v(r,'status')} • Company: ${_v(r,'company_id')}'),
      Text('Gateway ref: ${_v(r,'gateway_transaction_id')}'),
      Text('Created: ${_v(r,'created_at')}'),
      Wrap(children:[
        if(['pending','verified'].contains(_v(r,'status')))TextButton(onPressed:()=>_paymentAction(r,'retry'),child:const Text('Retry settlement')),
        if(_v(r,'status')=='needs_review'&&r['review_done']!=true)TextButton(onPressed:()=>_paymentAction(r,'resolve'),child:const Text('Resolve review')),
        TextButton(onPressed:()=>_requestRefund(r),child:const Text('Request refund')),
      ]),
    ]))),
  ]);
  Widget _refundList()=>ListView(children:[
    if(_refunds.isEmpty)_empty('No refund records.'),
    for(final r in _refunds)Card(margin:const EdgeInsets.symmetric(horizontal:10,vertical:5),child:Padding(padding:const EdgeInsets.all(12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
      Text('#${r['id']} • ${_v(r,'refund_transaction_id')}',style:const TextStyle(fontWeight:FontWeight.bold)),
      Text('${_v(r,'gateway')} • ${_money(r['amount'])} • ${_v(r,'status')}'),
      Text('Payment: ${_v(r,'transaction_id')} • Company: ${_v(r,'company_id')}'),
      Text('Provider ref: ${_v(r,'provider_refund_id')}'),
      Wrap(children:[
        if(['processing','needs_review'].contains(_v(r,'status'))&&_v(r,'provider_refund_id').isNotEmpty)TextButton(onPressed:()=>_refundAction(r,'reconcile'),child:const Text('Check provider')),
        if(_v(r,'status')=='needs_review')TextButton(onPressed:()=>_refundAction(r,'resolve'),child:const Text('Resolve manually')),
      ]),
    ]))),
  ]);
  Widget _smsList()=>ListView(children:[
    Padding(padding:const EdgeInsets.all(10),child:DropdownButtonFormField<String>(initialValue:_smsFilter,decoration:const InputDecoration(labelText:'SMS filter'),
      items:const [DropdownMenuItem(value:'pending',child:Text('Pending review')),DropdownMenuItem(value:'reviewed',child:Text('Reviewed')),DropdownMenuItem(value:'rejected',child:Text('Rejected')),DropdownMenuItem(value:'all',child:Text('All'))],
      onChanged:(v){setState(()=>_smsFilter=v??'pending');_load();})),
    if(_sms.isEmpty)_empty('No SMS messages.'),
    for(final r in _sms)Card(margin:const EdgeInsets.symmetric(horizontal:10,vertical:5),child:Padding(padding:const EdgeInsets.all(12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
      Text('${_v(r,'sender')} • ${_v(r,'provider')}',style:const TextStyle(fontWeight:FontWeight.bold)),
      Text(_v(r,'message_body')),
      Text('Amount: ${_money(r['amount'])} • Payer: ${_v(r,'payer_phone')}'),
      Text('Transaction ref: ${_v(r,'provider_trx_id')} • Status: ${_v(r,'review_status')}'),
      if(r['candidate_transactions'] is List)Text('Candidates: ${(r['candidate_transactions'] as List).length}'),
      if(_v(r,'review_status')=='pending_review')Wrap(children:[
        TextButton(onPressed:()=>_smsAction(r,'reviewed'),child:const Text('Mark reviewed')),
        TextButton(onPressed:()=>_smsAction(r,'rejected'),child:const Text('Reject')),
      ]) else Text(_v(r,'review_note')),
    ]))),
  ]);
  @override Widget build(BuildContext context)=>AdminScaffold(current:'sa_payment_review',title:'Payment Review',
    actions:[IconButton(onPressed:_load,icon:const Icon(Icons.refresh))],
    bottom:TabBar(controller:_tabs,tabs:const [Tab(text:'Payments'),Tab(text:'Refunds'),Tab(text:'SMS Inbox')]),
    body:_loading?const Center(child:CircularProgressIndicator()):
      _error!=null?Center(child:Column(mainAxisSize:MainAxisSize.min,children:[Text(_error!,textAlign:TextAlign.center),TextButton(onPressed:_load,child:const Text('Retry'))])):
      TabBarView(controller:_tabs,children:[_paymentList(),_refundList(),_smsList()]),
  );
}
