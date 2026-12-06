import 'package:material_ui/material_ui.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class MessageTemplateScreen extends StatefulWidget {
  const MessageTemplateScreen({super.key});
  @override State<MessageTemplateScreen> createState()=>_MessageTemplateScreenState();
}
class _MessageTemplateScreenState extends State<MessageTemplateScreen>{
  List<Map<String,dynamic>> _templates=[];String? _selected;bool _loading=true,_saving=false;String? _error;
  final _body=TextEditingController();
  String _messageType='text',_sendType='non_masking';bool _enabled=true;
  @override void initState(){super.initState();_load();}
  @override void dispose(){_body.dispose();super.dispose();}
  Future<void> _load()async{
    setState(()=>_loading=true);_error=null;
    try{_templates=await ApiService.messageTemplates();if(_templates.isNotEmpty){_selected??='${_templates.first['event_key']}';_select();}}
    catch(e){_error=e.toString().replaceFirst('Exception: ','');}
    finally{if(mounted)setState(()=>_loading=false);}
  }
  void _select(){Map<String,dynamic>? t;for(final item in _templates){if(item['event_key']==_selected){t=item;break;}}if(t==null)return;_body.text='${t['body']??''}';_enabled=t['enabled']==true||t['enabled']==1;_messageType='${t['message_type']??'text'}';_sendType='${t['send_type']??'non_masking'}';}
  Future<void> _save()async{
    if(_selected==null)return;setState(()=>_saving=true);
    try{await ApiService.saveMessageTemplate(_selected!,{'enabled':_enabled,'message_type':_messageType,'send_type':_sendType,'title':'','body':_body.text});if(mounted)ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Template saved')));}
    catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString().replaceFirst('Exception: ','')),backgroundColor:Colors.red));}
    finally{if(mounted)setState(()=>_saving=false);}
  }
  @override Widget build(BuildContext context)=>AdminScaffold(current:'message_template',title:'SMS Templates',
    actions:[IconButton(onPressed:_load,icon:const Icon(Icons.refresh))],
    body:_loading?const Center(child:CircularProgressIndicator()):_error!=null?Center(child:Text(_error!)):
    ListView(padding:const EdgeInsets.all(14),children:[
      DropdownButtonFormField<String>(initialValue:_selected,decoration:const InputDecoration(labelText:'Event Template'),
        items:[for(final t in _templates)DropdownMenuItem(value:'${t['event_key']}',child:Text('${t['event_key']}'))],
        onChanged:(v){setState(()=>_selected=v);_select();}),
      SwitchListTile(title:const Text('Template Enabled'),value:_enabled,onChanged:(v)=>setState(()=>_enabled=v)),
      DropdownButtonFormField<String>(initialValue:_messageType,decoration:const InputDecoration(labelText:'Message Type'),items:const [DropdownMenuItem(value:'text',child:Text('Text')),DropdownMenuItem(value:'voice',child:Text('Voice'))],onChanged:(v)=>setState(()=>_messageType=v??'text')),
      DropdownButtonFormField<String>(initialValue:_sendType,decoration:const InputDecoration(labelText:'Sending Channel'),items:const [DropdownMenuItem(value:'non_masking',child:Text('Non Masking')),DropdownMenuItem(value:'masking',child:Text('Masking')),DropdownMenuItem(value:'fixed',child:Text('Fixed'))],onChanged:(v)=>setState(()=>_sendType=v??'non_masking')),
      const SizedBox(height:12),const Text('Variables: USERNAME, CUSTOMER_ID, CUSTOMER_NAME, AMOUNT, BILL_DUE, BILL_NOTE, BILL_MONTH, BILL_NOTE_DATE, PAID_AT',style:TextStyle(color:Colors.grey)),
      TextField(controller:_body,minLines:6,maxLines:12,decoration:const InputDecoration(labelText:'Template Body',alignLabelWithHint:true,border:OutlineInputBorder())),
      const SizedBox(height:16),FilledButton.icon(onPressed:_saving?null:_save,icon:const Icon(Icons.save),label:Text(_saving?'Saving…':'Save Template')),
    ]));
}
