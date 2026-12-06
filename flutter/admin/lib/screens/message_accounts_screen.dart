import 'package:material_ui/material_ui.dart';
import '../services/api_service.dart';
import '../core/tr.dart';
import '../widgets/admin_scaffold.dart';

class MessageAccountsScreen extends StatefulWidget {
  const MessageAccountsScreen({super.key});
  @override State<MessageAccountsScreen> createState()=>_MessageAccountsScreenState();
}
class _MessageAccountsScreenState extends State<MessageAccountsScreen>{
  static const _channels=[('non_masking','Non Masking'),('masking','Masking'),('fixed','Fixed')];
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
      title:const Text('SMS Purchase Request'),
      content:TextField(controller:count,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'Number of SMS')),
      actions:[TextButton(onPressed:()=>Navigator.pop(c),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,count.text.trim()),child:const Text('Continue'))]));
    count.dispose();final n=int.tryParse(value??'');if(n==null||n<=0||!mounted)return;
    setState(()=>_working=true);
    try{
      final price=await ApiService.messagePurchasePrice(_type,n);
      if(!mounted)return;
      final amount=price['amount']??price['price']??'';
      final ok=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(
        title:const Text('Confirm SMS Purchase'),
        content:Text('Channel: ${_channels.firstWhere((x)=>x.$1==_type).$2}\nSMS: $n\nAmount: ৳$amount\n\nThis creates a pending purchase request.'),
        actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:const Text('Cancel')),FilledButton(onPressed:()=>Navigator.pop(c,true),child:const Text('Create Request'))]));
      if(ok==true){final order=await ApiService.createMessagePurchase(_type,n);if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text('Purchase request #${order['id']??''} created. Await payment verification.')));}
    }catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString().replaceFirst('Exception: ','')),backgroundColor:Colors.red));}
    finally{if(mounted)setState(()=>_working=false);}
  }
  @override Widget build(BuildContext context)=>AdminScaffold(current:'message_accounts',title:'SMS Accounts',
    actions:[IconButton(onPressed:_load,icon:const Icon(Icons.refresh))],
    body:_loading?const Center(child:CircularProgressIndicator()):
      _error!=null?Center(child:Column(mainAxisSize:MainAxisSize.min,children:[Text(_error!,textAlign:TextAlign.center),TextButton(onPressed:_load,child:const Text('Retry'))])):
      ListView(padding:const EdgeInsets.all(16),children:[
        DropdownButtonFormField<String>(value:_type,decoration:const InputDecoration(labelText:'SMS Channel'),
          items:[for(final x in _channels)DropdownMenuItem(value:x.$1,child:Text(x.$2))],
          onChanged:(v){if(v!=null)setState(()=>_type=v);}),
        const SizedBox(height:20),
        Card(child:Padding(padding:const EdgeInsets.all(20),child:Column(children:[
          const Text('Available SMS Balance'),const SizedBox(height:8),
          Text('${_balances[_type]??0}',style:const TextStyle(fontSize:32,fontWeight:FontWeight.bold)),
        ]))),
        const SizedBox(height:16),
        FilledButton.icon(onPressed:_working?null:_recharge,icon:const Icon(Icons.add_card),label:Text(_working?'Please wait…':'Request SMS Recharge')),
        const SizedBox(height:12),
        const Text('Recharge requests remain pending until payment is verified by the provider. The SMS balance changes only after confirmation.',style:TextStyle(color:Colors.grey)),
      ]));
}
