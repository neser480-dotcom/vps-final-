import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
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
    try{await ApiService.saveMessageTemplate(_selected!,{'enabled':_enabled,'message_type':_messageType,'send_type':_sendType,'title':'','body':_body.text});if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(tr('টেমপ্লেট সংরক্ষণ হয়েছে','Template saved'))));}
    catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString().replaceFirst('Exception: ','')),backgroundColor:Colors.red));}
    finally{if(mounted)setState(()=>_saving=false);}
  }
  @override Widget build(BuildContext context)=>AdminScaffold(current:'message_template',title:tr('SMS টেমপ্লেট','SMS Templates'),
    actions:[IconButton(onPressed:_load,icon:const Icon(Icons.refresh))],
    body:_loading?const Center(child:CircularProgressIndicator()):_error!=null?Center(child:Text(_error!)):
    ListView(padding:const EdgeInsets.all(14),children:[
      DropdownButtonFormField<String>(initialValue:_selected,decoration:InputDecoration(labelText:tr('ইভেন্ট টেমপ্লেট','Event Template')),
        items:[for(final t in _templates)DropdownMenuItem(value:'${t['event_key']}',child:Text('${t['event_key']}'))],
        onChanged:(v){setState(()=>_selected=v);_select();}),
      SwitchListTile(title:Text(tr('টেমপ্লেট চালু','Template Enabled')),value:_enabled,onChanged:(v)=>setState(()=>_enabled=v)),
      DropdownButtonFormField<String>(initialValue:_messageType,decoration:InputDecoration(labelText:tr('মেসেজের ধরন','Message Type')),items:[DropdownMenuItem(value:'text',child:Text(tr('টেক্সট','Text'))),DropdownMenuItem(value:'voice',child:Text(tr('ভয়েস','Voice')))],onChanged:(v)=>setState(()=>_messageType=v??'text')),
      DropdownButtonFormField<String>(initialValue:_sendType,decoration:InputDecoration(labelText:tr('পাঠানোর চ্যানেল','Sending Channel')),items:[DropdownMenuItem(value:'non_masking',child:Text(tr('নন-মাস্কিং','Non Masking'))),DropdownMenuItem(value:'masking',child:Text(tr('মাস্কিং','Masking'))),DropdownMenuItem(value:'fixed',child:Text(tr('নির্দিষ্ট','Fixed')))],onChanged:(v)=>setState(()=>_sendType=v??'non_masking')),
      const SizedBox(height:12),Text('${tr('ভেরিয়েবল','Variables')}: USERNAME, CUSTOMER_ID, CUSTOMER_NAME, AMOUNT, BILL_DUE, BILL_NOTE, BILL_MONTH, BILL_NOTE_DATE, PAID_AT',style:TextStyle(color:Colors.grey)),
      TextField(controller:_body,minLines:6,maxLines:12,decoration:InputDecoration(labelText:tr('টেমপ্লেটের লেখা','Template Body'),alignLabelWithHint:true,border:const OutlineInputBorder())),
      const SizedBox(height:16),FilledButton.icon(onPressed:_saving?null:_save,icon:const Icon(Icons.save),label:Text(_saving?tr('সংরক্ষণ হচ্ছে…','Saving…'):tr('টেমপ্লেট সংরক্ষণ','Save Template'))),
    ]));
}
