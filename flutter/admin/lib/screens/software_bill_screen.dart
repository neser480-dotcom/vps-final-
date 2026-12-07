import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class SoftwareBillScreen extends StatefulWidget {
  final bool historyOnly;
  const SoftwareBillScreen({super.key,this.historyOnly=false});
  @override
  State<SoftwareBillScreen> createState()=>_SoftwareBillScreenState();
}
class _SoftwareBillScreenState extends State<SoftwareBillScreen>{
  Map<String,dynamic> _current={};List<Map<String,dynamic>> _history=[];
  bool _loading=false;String? _error;
  @override void initState(){super.initState();_load();}
  Future<void> _load() async{
    setState(()=>_loading=true);_error=null;
    try{
      if(!widget.historyOnly)_current=await ApiService.softwareBillCurrent();
      _history=await ApiService.softwareBillHistory();
    }catch(e){_error=e.toString().replaceFirst('Exception: ','');}
    finally{if(mounted)setState(()=>_loading=false);}
  }
  String _v(Map<String,dynamic> r,String k)=>r[k]?.toString()??'';
  String _money(dynamic v)=>'৳ ${(num.tryParse('${v??0}')??0).toStringAsFixed(2)}';
  Widget _detail(String label,dynamic value)=>Padding(
    padding:const EdgeInsets.symmetric(vertical:5),
    child:Row(children:[Expanded(child:Text(label,style:const TextStyle(color:Colors.black54))),
      Flexible(child:Text(value?.toString().isNotEmpty==true?value.toString():'—',textAlign:TextAlign.end,style:const TextStyle(fontWeight:FontWeight.w600)))]));
  Widget _currentCard(){
    final b=_current['billing'] is Map?Map<String,dynamic>.from(_current['billing']):<String,dynamic>{};
    if(b.isEmpty) {
      return Card(child:Padding(padding:const EdgeInsets.all(16),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
      Text(tr('বর্তমানে কোনো বকেয়া বিল নেই।','There are no outstanding bills right now.'),style:const TextStyle(fontSize:16,fontWeight:FontWeight.bold)),
      const SizedBox(height:5),Text(_current['monthly_notice']==true?tr('পরবর্তী বিলের সময় ঘনিয়ে এসেছে।','The next billing date is approaching.'):tr('আপনার Software Billing আপডেট আছে।','Your software billing is up to date.')),
    ])));
    }
    return Card(child:Padding(padding:const EdgeInsets.all(16),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
      Row(children:[Expanded(child:Text(tr('বর্তমান বিল','Current Bill'),style:const TextStyle(fontSize:18,fontWeight:FontWeight.bold))),
        Chip(label:Text(_v(b,'status').toUpperCase()))]),
      _detail('Package',b['package_name']??b['package_code']),
      _detail('Billing Type',b['billing_type']),
      _detail('Amount',_money(b['amount'])),
      _detail('Due Date',b['due_date']),
      _detail('Created',b['created_at']),
      if(_current['monthly_days_remaining']!=null)_detail('Days Remaining',_current['monthly_days_remaining']),
    ])));
  }
  @override Widget build(BuildContext context)=>AdminScaffold(
    current:widget.historyOnly?'last_bill':'netfee_bill',
    title:widget.historyOnly?tr('সর্বশেষ বিল','Last Bill'):tr('আমাদের বিল','Amader Bill'),
    actions:[IconButton(onPressed:_load,icon:const Icon(Icons.refresh))],
    body:_loading?const Center(child:CircularProgressIndicator()):
      _error!=null?Center(child:Column(mainAxisSize:MainAxisSize.min,children:[Text(_error!,textAlign:TextAlign.center),TextButton(onPressed:_load,child:Text(tr('আবার চেষ্টা করুন','Retry')))])):
      RefreshIndicator(onRefresh:_load,child:ListView(padding:const EdgeInsets.all(10),children:[
        if(!widget.historyOnly)_currentCard(),
        Padding(padding:const EdgeInsets.fromLTRB(6,14,6,8),child:Text(tr('পেমেন্ট ইতিহাস','Payment History'),style:const TextStyle(fontSize:18,fontWeight:FontWeight.bold))),
        if(_history.isEmpty)Card(child:Padding(padding:const EdgeInsets.all(16),child:Text(tr('কোনো পেমেন্ট ইতিহাস নেই।','No payment history found.'))))
        else for(final p in _history)Card(margin:const EdgeInsets.only(bottom:8),child:Padding(padding:const EdgeInsets.all(12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
          Row(children:[Expanded(child:Text(_money(p['amount']),style:const TextStyle(fontSize:17,fontWeight:FontWeight.bold))),
            Chip(label:Text(_v(p,'status').toUpperCase()))]),
          _detail('Billing Type',p['billing_type']),
          _detail('Package',p['package_code']),
          _detail('Payment Method',p['gateway']??p['payment_mode']),
          _detail('Transaction / Reference',p['transaction_id']??p['reference_no']),
          _detail('Date',p['paid_at']??p['created_at']),
        ]))),
      ])),
  );
}
