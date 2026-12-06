import 'package:material_ui/material_ui.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class CustomerNotificationsScreen extends StatefulWidget {
  const CustomerNotificationsScreen({super.key});
  @override State<CustomerNotificationsScreen> createState()=>_CustomerNotificationsScreenState();
}
class _CustomerNotificationsScreenState extends State<CustomerNotificationsScreen>{
  static const _switches=[
    ('notifications_enabled','All customer notifications'),
    ('due_reminders_enabled','Bill due reminders'),
    ('recharge_notifications_enabled','Recharge notifications'),
    ('payment_notifications_enabled','Payment notifications'),
    ('ticket_notifications_enabled','Support ticket notifications'),
    ('package_notifications_enabled','Package notifications'),
  ];
  Map<String,dynamic> _settings={};List<Map<String,dynamic>> _history=[];
  bool _loading=true,_saving=false;String? _error;int _tab=0;
  final _title=TextEditingController(),_body=TextEditingController(),_customer=TextEditingController();
  String _audience='all';
  @override void initState(){super.initState();_load();}
  @override void dispose(){_title.dispose();_body.dispose();_customer.dispose();super.dispose();}
  Future<void> _load()async{
    setState(()=>_loading=true);_error=null;
    try{final values=await Future.wait([ApiService.customerNotificationSettings(),ApiService.customerNotificationHistory()]);_settings=values[0] as Map<String,dynamic>;_history=values[1] as List<Map<String,dynamic>>;}
    catch(e){_error=e.toString().replaceFirst('Exception: ','');}
    finally{if(mounted)setState(()=>_loading=false);}
  }
  Future<void> _save()async{
    setState(()=>_saving=true);
    try{_settings=await ApiService.saveCustomerNotificationSettings(_settings);if(mounted)_toast('Notification settings saved',false);}
    catch(e){if(mounted)_toast(e.toString().replaceFirst('Exception: ',''),true);}
    finally{if(mounted)setState(()=>_saving=false);}
  }
  Future<void> _broadcast()async{
    if(_title.text.trim().isEmpty||_body.text.trim().isEmpty){_toast('Enter a title and message',true);return;}
    setState(()=>_saving=true);
    try{final result=await ApiService.broadcastCustomerNotification({'title':_title.text.trim(),'body':_body.text.trim(),'audience':_audience,'customer_id':int.tryParse(_customer.text.trim())});
      _title.clear();_body.clear();await _load();if(mounted)_toast('Recipients: ${result['recipients']??0}; notifications created: ${result['notifications_created']??0}',false);}
    catch(e){if(mounted)_toast(e.toString().replaceFirst('Exception: ',''),true);}
    finally{if(mounted)setState(()=>_saving=false);}
  }
  void _toast(String s,bool bad){ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(s),backgroundColor:bad?Colors.red:null));}
  @override Widget build(BuildContext context)=>AdminScaffold(current:'customer_notifications',title:'Customer Notifications',
    actions:[IconButton(onPressed:_load,icon:const Icon(Icons.refresh))],
    body:_loading?const Center(child:CircularProgressIndicator()):_error!=null?Center(child:Column(mainAxisSize:MainAxisSize.min,children:[Text(_error!),TextButton(onPressed:_load,child:const Text('Retry'))])):
    Column(children:[
      SegmentedButton<int>(segments:const [ButtonSegment(value:0,label:Text('Settings')),ButtonSegment(value:1,label:Text('Broadcast')),ButtonSegment(value:2,label:Text('History'))],selected:{_tab},onSelectionChanged:(v)=>setState(()=>_tab=v.first)),
      Expanded(child:ListView(padding:const EdgeInsets.all(14),children:[
        if(_tab==0)...[
          for(final item in _switches)SwitchListTile(title:Text(item.$2),value:_settings[item.$1]==true||_settings[item.$1]==1||_settings[item.$1]=='1',onChanged:(v)=>setState(()=>_settings[item.$1]=v)),
          TextFormField(initialValue:'${_settings['due_days_before']??3}',keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'Days before due date'),onChanged:(v)=>_settings['due_days_before']=int.tryParse(v)??0),
          TextFormField(initialValue:(_settings['due_reminder_time']??'09:00').toString().padRight(5,'0').substring(0,5),decoration:const InputDecoration(labelText:'Daily reminder time (HH:MM)'),onChanged:(v)=>_settings['due_reminder_time']=v),
          TextFormField(initialValue:'${_settings['overdue_repeat_days']??1}',keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'Repeat overdue reminder every (days)'),onChanged:(v)=>_settings['overdue_repeat_days']=int.tryParse(v)??1),
          const SizedBox(height:14),FilledButton(onPressed:_saving?null:_save,child:Text(_saving?'Saving…':'Save Settings')),
        ] else if(_tab==1)...[
          DropdownButtonFormField<String>(initialValue:_audience,decoration:const InputDecoration(labelText:'Audience'),items:const [DropdownMenuItem(value:'all',child:Text('All customers')),DropdownMenuItem(value:'due',child:Text('Customers with due balance')),DropdownMenuItem(value:'single',child:Text('One customer'))],onChanged:(v)=>setState(()=>_audience=v??'all')),
          if(_audience=='single')TextField(controller:_customer,keyboardType:TextInputType.number,decoration:const InputDecoration(labelText:'Customer database ID')),
          TextField(controller:_title,decoration:const InputDecoration(labelText:'Notification title')),
          TextField(controller:_body,minLines:4,maxLines:8,decoration:const InputDecoration(labelText:'Notification message',alignLabelWithHint:true)),
          const SizedBox(height:14),FilledButton.icon(onPressed:_saving?null:_broadcast,icon:const Icon(Icons.send),label:Text(_saving?'Sending…':'Send Notification')),
        ] else ...[
          if(_history.isEmpty)const Center(child:Padding(padding:EdgeInsets.all(24),child:Text('No notification history'))),
          for(final n in _history)Card(child:ListTile(title:Text('${n['title']??''}'),subtitle:Text('${n['customer_name']??''}\n${n['body']??''}\n${n['sent_at']??n['created_at']??''}'),isThreeLine:true,trailing:Icon(n['is_read']==1?Icons.mark_email_read:Icons.mark_email_unread))),
        ]
      ]))
    ]));
}
