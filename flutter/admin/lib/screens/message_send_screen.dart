import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class MessageSendScreen extends StatefulWidget {
  const MessageSendScreen({super.key});
  @override State<MessageSendScreen> createState()=>_MessageSendScreenState();
}
class _MessageSendScreenState extends State<MessageSendScreen>{
  static const _statuses=[('all','All Customer'),('paid','Paid'),('unpaid','Unpaid'),('active','Active'),('inactive','Inactive'),('expired','Expired'),('expiring','Bill Due to Expire'),('bill_date','Bill Date')];
 String _statusLabel(String key,String fallback)=>tr(const {'all':'সব গ্রাহক','paid':'পরিশোধিত','unpaid':'বকেয়া','active':'সক্রিয়','inactive':'নিষ্ক্রিয়','expired':'মেয়াদ শেষ','expiring':'বিলের মেয়াদ শেষ হতে যাচ্ছে','bill_date':'বিলের তারিখ'}[key]??fallback,fallback);
  static const _vars=['USERNAME','CUSTOMER_ID','CUSTOMER_NAME','AMOUNT','BILL_DATE','BILL_DUE'];
  final _message=TextEditingController(),_days=TextEditingController(text:'3');
  DateTime? _billDate;String _messageType='text',_sendType='non_masking',_status='all';
  List<Map<String,dynamic>> _areas=[];final Set<int> _areaIds={},_subIds={};bool _allAreas=true,_loading=true,_working=false;String? _error;
  @override void initState(){super.initState();_loadAreas();}
  @override void dispose(){_message.dispose();_days.dispose();super.dispose();}
  Future<void> _loadAreas()async{try{_areas=await ApiService.messageAreas();}catch(e){_error=e.toString().replaceFirst('Exception: ','');}finally{if(mounted)setState(()=>_loading=false);}}
  Map<String,dynamic> get _payload=>{'messageType':_messageType,'sendType':_sendType,'message':_message.text.trim(),'filters':{
    'areaIds':_allAreas?[]:_areaIds.toList(),'subAreaIds':_allAreas?[]:_subIds.toList(),
    'status':_status,'days':int.tryParse(_days.text)??3,'date':_billDate==null?'':_billDate!.toIso8601String().substring(0,10)}};
  Future<void> _send()async{
    if(_message.text.trim().isEmpty){_toast(tr('আগে একটি মেসেজ লিখুন','Write a message first'),true);return;}
    setState(()=>_working=true);
    try{
      final p=await ApiService.previewBulkMessage(_payload);
      if(!mounted)return;
      final count=p['recipients']??0,total=p['totalSms']??0,balance=p['balance']??0;
      if(count==0){_toast(tr('মিল পাওয়া কোনো গ্রাহক নেই','No matching customers found'),true);return;}
      if(p['enough']!=true){_toast('${tr('SMS ব্যালেন্স অপর্যাপ্ত','Insufficient SMS balance')}: ${tr('প্রয়োজন','need')} $total, ${tr('অবশিষ্ট','available')} $balance',true);return;}
      final ok=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(
        title:Text(tr('বাল্ক SMS নিশ্চিত করুন','Confirm Bulk SMS')),content:Text('${tr('প্রাপক','Recipients')}: $count\nSMS ${tr('প্রয়োজন','required')}: $total\n${tr('অবশিষ্ট ব্যালেন্স','Available balance')}: $balance\n${tr('চ্যানেল','Channel')}: ${_statusLabel(_sendType,_sendType)}'),
        actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:Text(tr('বাতিল','Cancel'))),FilledButton(onPressed:()=>Navigator.pop(c,true),child:Text(tr('এখনই পাঠান','Send now')))]));
      if(ok==true){final result=await ApiService.sendBulkMessage(_payload);if(mounted)_toast('${tr('পাঠানো','Sent')}: ${result['sent']??0}, ${tr('ব্যর্থ','Failed')}: ${result['failed']??0}, ${tr('চার্জ','Charged')}: ${result['charged']??0} SMS',false);}
    }catch(e){if(mounted)_toast(e.toString().replaceFirst('Exception: ',''),true);}
    finally{if(mounted)setState(()=>_working=false);}
  }
  void _toast(String s,bool bad){ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(s),backgroundColor:bad?Colors.red:null));}
  @override Widget build(BuildContext context)=>AdminScaffold(current:'message_send',title:tr('বাল্ক মেসেজ পাঠান','Send Bulk Message'),
    actions:[IconButton(onPressed:_loadAreas,icon:const Icon(Icons.refresh))],
    body:_loading?const Center(child:CircularProgressIndicator()):_error!=null?Center(child:Text(_error!)):
    ListView(padding:const EdgeInsets.all(14),children:[
      DropdownButtonFormField<String>(initialValue:_messageType,decoration:InputDecoration(labelText:tr('মেসেজের ধরন','Message Type')),items:[DropdownMenuItem(value:'text',child:Text(tr('টেক্সট','Text'))),DropdownMenuItem(value:'voice',child:Text(tr('ভয়েস','Voice')))],onChanged:(v)=>setState(()=>_messageType=v??'text')),
      const SizedBox(height:8),
      DropdownButtonFormField<String>(initialValue:_sendType,decoration:InputDecoration(labelText:tr('পাঠানোর চ্যানেল','Sending Channel')),items:[DropdownMenuItem(value:'non_masking',child:Text(tr('নন-মাস্কিং','Non Masking'))),DropdownMenuItem(value:'masking',child:Text(tr('মাস্কিং','Masking'))),DropdownMenuItem(value:'fixed',child:Text(tr('নির্দিষ্ট নম্বর','Fixed Number')))],onChanged:(v)=>setState(()=>_sendType=v??'non_masking')),
      const Divider(height:24),
      SwitchListTile(title:Text(tr('সব এরিয়া','All Areas')),value:_allAreas,onChanged:(v)=>setState(()=>_allAreas=v)),
      if(!_allAreas)for(final a in _areas)Card(child:ExpansionTile(title:CheckboxListTile(value:_areaIds.contains((a['id'] as num).toInt()),title:Text('${a['name']??''}'),controlAffinity:ListTileControlAffinity.leading,onChanged:(v)=>setState((){final id=(a['id'] as num).toInt();if(v==true){_areaIds.add(id);for(final sub in (a['subs'] as List? ?? [])){_subIds.add((sub['id'] as num).toInt());}}else{_areaIds.remove(id);for(final sub in (a['subs'] as List? ?? [])){_subIds.remove((sub['id'] as num).toInt());}}})),
        children:[for(final sub in (a['subs'] as List? ?? []))CheckboxListTile(dense:true,title:Text('${sub['name']??''}'),value:_subIds.contains((sub['id'] as num).toInt()),onChanged:(v)=>setState((){final id=(sub['id'] as num).toInt();if(v==true) {
          _subIds.add(id);
        } else {
          _subIds.remove(id);
        }} ))])),
      DropdownButtonFormField<String>(initialValue:_status,decoration:InputDecoration(labelText:tr('গ্রাহক ফিল্টার','Customer Filter')),items:[for(final x in _statuses)DropdownMenuItem(value:x.$1,child:Text(_statusLabel(x.$1,x.$2)))],onChanged:(v)=>setState(()=>_status=v??'all')),
      if(_status=='expiring')TextField(controller:_days,keyboardType:TextInputType.number,decoration:InputDecoration(labelText:tr('মেয়াদ শেষ হতে বাকি দিন','Days until expiry'))),
      if(_status=='bill_date')ListTile(title:Text(_billDate==null?tr('বিলের তারিখ নির্বাচন','Choose bill date'):'${tr('বিলের তারিখ','Bill date')}: ${_billDate!.toIso8601String().substring(0,10)}'),trailing:const Icon(Icons.calendar_month),onTap:()async{final d=await showDatePicker(context:context,firstDate:DateTime(2020),lastDate:DateTime(2100),initialDate:_billDate??DateTime.now());if(d!=null)setState(()=>_billDate=d);}),
      const SizedBox(height:12),Text('${tr('ব্যবহারযোগ্য ভেরিয়েবল','Available variables')}: ${_vars.join(', ')}',style:const TextStyle(color:Colors.grey)),
      TextField(controller:_message,minLines:5,maxLines:8,decoration:InputDecoration(labelText:tr('মেসেজ লিখুন','Message text'),alignLabelWithHint:true,border:const OutlineInputBorder())),
      const SizedBox(height:16),FilledButton.icon(onPressed:_working?null:_send,icon:const Icon(Icons.send),label:Text(_working?tr('প্রসেস হচ্ছে…','Processing…'):tr('প্রিভিউ ও পাঠান','Preview and Send'))),
    ]));
}
