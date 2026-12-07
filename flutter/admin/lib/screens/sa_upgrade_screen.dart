import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class SaUpgradeScreen extends StatefulWidget {
  const SaUpgradeScreen({super.key});
  @override
  State<SaUpgradeScreen> createState() => _SaUpgradeScreenState();
}

class _SaUpgradeScreenState extends State<SaUpgradeScreen> {
  List<Map<String,dynamic>> _items=[];
  bool _loading=false;
  String? _error;
  @override
  void initState(){super.initState();_load();}
  Future<void> _load() async {
    setState(()=>_loading=true);_error=null;
    try{_items=await ApiService.saUpgradeRequests();}
    catch(e){_error=e.toString().replaceFirst('Exception: ','');}
    finally{if(mounted)setState(()=>_loading=false);}
  }
  String _v(Map<String,dynamic> r,String k)=>r[k]?.toString()??'';
  String _money(dynamic v)=>'৳ ${(num.tryParse('${v??0}')??0).toStringAsFixed(0)}';
  Future<void> _review(Map<String,dynamic> row,String action) async {
    final id=int.tryParse(_v(row,'id'))??0;if(id<=0)return;
    final note=TextEditingController();
    final ok=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(
      title:Text(action=='approve'?tr('আপগ্রেড অনুমোদন','Approve Upgrade'):tr('আপগ্রেড বাতিল','Reject Upgrade')),
      content:TextField(controller:note,maxLines:3,decoration:InputDecoration(
        labelText:tr('যাচাই নোট (ঐচ্ছিক)','Review note (optional)'),border:const OutlineInputBorder())),
      actions:[
        TextButton(onPressed:()=>Navigator.pop(c,false),child:Text(tr('বাতিল','Cancel'))),
        FilledButton(onPressed:()=>Navigator.pop(c,true),child:Text(action=='approve'?tr('অনুমোদন','Approve'):tr('বাতিল','Reject'))),
      ]));
    if(ok!=true){note.dispose();return;}
    try{
      await ApiService.reviewSaUpgradeRequest(id,action,note:note.text.trim());
      if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(action=='approve'?tr('আপগ্রেড অনুমোদিত হয়েছে।','Upgrade approved.'):tr('অনুরোধ বাতিল হয়েছে।','Request rejected.'))));
      await _load();
    }catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString().replaceFirst('Exception: ',''))));}
    note.dispose();
  }
  @override
  Widget build(BuildContext context)=>AdminScaffold(
    current:'sa_upgrade',title:tr('প্যাকেজ আপগ্রেড অনুরোধ','Package Upgrade Requests'),
    actions:[IconButton(onPressed:_load,icon:const Icon(Icons.refresh))],
    body:_loading?const Center(child:CircularProgressIndicator()):
      _error!=null?Center(child:Column(mainAxisSize:MainAxisSize.min,children:[
        Text(_error!,textAlign:TextAlign.center),TextButton(onPressed:_load,child:Text(tr('আবার চেষ্টা করুন','Retry')))])):
      _items.isEmpty?Center(child:Text(tr('কোনো প্যাকেজ আপগ্রেড অনুরোধ নেই।','No package upgrade requests found.'))):
      RefreshIndicator(onRefresh:_load,child:ListView.separated(
        itemCount:_items.length,separatorBuilder:(_,_)=>const Divider(height:1),
        itemBuilder:(c,i){
          final r=_items[i];final pending=_v(r,'status')=='pending';
          return Card(margin:const EdgeInsets.symmetric(horizontal:10,vertical:5),child:Padding(
            padding:const EdgeInsets.all(12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
              Row(children:[Expanded(child:Text(_v(r,'company_name').isEmpty?'${tr('কোম্পানি','Company')} #${_v(r,'company_id')}':_v(r,'company_name'),
                style:const TextStyle(fontWeight:FontWeight.bold,fontSize:16))),
                Chip(label:Text(_v(r,'status').toUpperCase()))]),
              Text('${tr('মালিক','Owner')}: ${_v(r,'fullname').isEmpty?_v(r,'name'):_v(r,'fullname')} · ${_v(r,'mobile')}'),
              const SizedBox(height:5),
              Text('${tr('বর্তমান','Current')}: ${_v(r,'current_package_name')}  →  ${tr('অনুরোধকৃত','Requested')}: ${_v(r,'requested_package_name')}'),
              Text('${tr('সীমা','Limit')}: ${_v(r,'requested_customer_limit')} ${tr('জন ব্যবহারকারী','users')} · ${tr('মাসিক','Monthly')}: ${_money(r['requested_monthly_fee'])}'),
              Text('${tr('অনুরোধের তারিখ','Requested')}: ${_v(r,'created_at')}'),
              if(_v(r,'review_note').isNotEmpty)Text('${tr('নোট','Note')}: ${_v(r,'review_note')}'),
              if(pending)Row(mainAxisAlignment:MainAxisAlignment.end,children:[
                TextButton(onPressed:()=>_review(r,'reject'),child:Text(tr('বাতিল','Reject'))),
                const SizedBox(width:8),
                FilledButton(onPressed:()=>_review(r,'approve'),child:Text(tr('অনুমোদন','Approve'))),
              ]),
            ]),
          ));
        })),
  );
}
