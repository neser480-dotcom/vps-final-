import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class MessageAccountsScreen extends StatefulWidget {
  const MessageAccountsScreen({super.key});
  @override State<MessageAccountsScreen> createState()=>_MessageAccountsScreenState();
}
class _MessageAccountsScreenState extends State<MessageAccountsScreen>{
  static const _channels=[('non_masking','Non Masking'),('masking','Masking'),('fixed','Fixed')];
 String _channelLabel(String key,String fallback)=>tr(const {'non_masking':'নন-মাস্কিং','masking':'মাস্কিং','fixed':'নির্দিষ্ট নম্বর'}[key]??fallback,fallback);
  String _type='non_masking';Map<String,dynamic> _balances={};bool _loading=true,_working=false;String? _error;
  @override void initState(){super.initState();_load();}
  Future<void> _load()async{
    setState(()=>_loading=true);_error=null;
    try{_balances=await ApiService.messageBalance();}
    catch(e){_error=e.toString().replaceFirst('Exception: ','');}
    finally{if(mounted)setState(()=>_loading=false);}
  }
  Future<void> _recharge()async{
    final count=TextEditingController();
    final value=await showDialog<String>(context:context,builder:(c)=>AlertDialog(
      title:Text(tr('SMS কেনার অনুরোধ','SMS Purchase Request')),
      content:TextField(controller:count,keyboardType:TextInputType.number,decoration:InputDecoration(labelText:tr('SMS সংখ্যা','Number of SMS'))),
      actions:[TextButton(onPressed:()=>Navigator.pop(c),child:Text(tr('বাতিল','Cancel'))),FilledButton(onPressed:()=>Navigator.pop(c,count.text.trim()),child:Text(tr('চালিয়ে যান','Continue')))]));
    count.dispose();final n=int.tryParse(value??'');if(n==null||n<=0||!mounted)return;
    setState(()=>_working=true);
    try{
      final price=await ApiService.messagePurchasePrice(_type,n);
      if(!mounted)return;
      final amount=price['amount']??price['price']??'';
      final ok=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(
        title:Text(tr('SMS কেনা নিশ্চিত করুন','Confirm SMS Purchase')),
        content:Text('${tr('চ্যানেল','Channel')}: ${_channelLabel(_type,_channels.firstWhere((x)=>x.$1==_type).$2)}\nSMS: $n\n${tr('পরিমাণ','Amount')}: ৳$amount\n\n${tr('এতে একটি পেন্ডিং কেনার অনুরোধ তৈরি হবে।','This creates a pending purchase request.')}'),
        actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:Text(tr('বাতিল','Cancel'))),FilledButton(onPressed:()=>Navigator.pop(c,true),child:Text(tr('অনুরোধ তৈরি করুন','Create Request')))]));
      if(ok==true){final order=await ApiService.createMessagePurchase(_type,n);if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text('${tr('কেনার অনুরোধ','Purchase request')} #${order['id']??''} ${tr('তৈরি হয়েছে। পেমেন্ট যাচাইয়ের অপেক্ষায় আছে।','created. Await payment verification.')} ')));}
    }catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString().replaceFirst('Exception: ','')),backgroundColor:Colors.red));}
    finally{if(mounted)setState(()=>_working=false);}
  }
  @override Widget build(BuildContext context)=>AdminScaffold(current:'message_accounts',title:tr('SMS অ্যাকাউন্ট','SMS Accounts'),
    actions:[IconButton(onPressed:_load,icon:const Icon(Icons.refresh))],
    body:_loading?const Center(child:CircularProgressIndicator()):
      _error!=null?Center(child:Column(mainAxisSize:MainAxisSize.min,children:[Text(_error!,textAlign:TextAlign.center),TextButton(onPressed:_load,child:Text(tr('আবার চেষ্টা করুন','Retry')))])):
      ListView(padding:const EdgeInsets.all(16),children:[
        DropdownButtonFormField<String>(initialValue:_type,decoration:InputDecoration(labelText:tr('SMS চ্যানেল','SMS Channel')),
          items:[for(final x in _channels)DropdownMenuItem(value:x.$1,child:Text(_channelLabel(x.$1,x.$2)))],
          onChanged:(v){if(v!=null)setState(()=>_type=v);}),
        const SizedBox(height:20),
        Card(child:Padding(padding:const EdgeInsets.all(20),child:Column(children:[
          Text(tr('অবশিষ্ট SMS ব্যালেন্স','Available SMS Balance')),const SizedBox(height:8),
          Text('${_balances[_type]??0}',style:const TextStyle(fontSize:32,fontWeight:FontWeight.bold)),
        ]))),
        const SizedBox(height:16),
        FilledButton.icon(onPressed:_working?null:_recharge,icon:const Icon(Icons.add_card),label:Text(_working?tr('অপেক্ষা করুন…','Please wait…'):tr('SMS রিচার্জের অনুরোধ','Request SMS Recharge'))),
        const SizedBox(height:12),
        Text(tr('Provider পেমেন্ট যাচাই না করা পর্যন্ত রিচার্জ অনুরোধ পেন্ডিং থাকবে। নিশ্চিত হওয়ার পরই SMS ব্যালেন্স পরিবর্তন হবে।','Recharge requests remain pending until payment is verified by the provider. The SMS balance changes only after confirmation.'),style:TextStyle(color:Colors.grey)),
      ]));
}
