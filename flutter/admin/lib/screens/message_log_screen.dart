import 'package:material_ui/material_ui.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class MessageLogScreen extends StatefulWidget {
  const MessageLogScreen({super.key});
  @override State<MessageLogScreen> createState()=>_MessageLogScreenState();
}
class _MessageLogScreenState extends State<MessageLogScreen>{
  static const _channels=[('non_masking','Non Masking'),('masking','Masking'),('fixed','Fixed')];
  String _channel='non_masking',_status='';final _search=TextEditingController();
  List<Map<String,dynamic>> _rows=[];bool _loading=true;String? _error;
  @override void initState(){super.initState();_load();}
  @override void dispose(){_search.dispose();super.dispose();}
  Future<void> _load()async{
    setState(()=>_loading=true);_error=null;
    try{_rows=await ApiService.messageLog(channel:_channel,status:_status,q:_search.text.trim());}
    catch(e){_error=e.toString().replaceFirst('Exception: ','');}
    finally{if(mounted)setState(()=>_loading=false);}
  }
  @override Widget build(BuildContext context)=>AdminScaffold(current:'message_log',title:'Message Log',
    actions:[IconButton(onPressed:_load,icon:const Icon(Icons.refresh))],
    body:Column(children:[
      Padding(padding:const EdgeInsets.all(12),child:Column(children:[
        DropdownButtonFormField<String>(initialValue:_channel,decoration:const InputDecoration(labelText:'Channel'),
          items:[for(final x in _channels)DropdownMenuItem(value:x.$1,child:Text(x.$2))],
          onChanged:(v){if(v!=null){_channel=v;_load();}}),
        const SizedBox(height:8),
        Row(children:[Expanded(child:TextField(controller:_search,decoration:const InputDecoration(labelText:'Search mobile or message',prefixIcon:Icon(Icons.search)),onSubmitted:(_)=>_load())),
          const SizedBox(width:8),DropdownButton<String>(value:_status,items:const [DropdownMenuItem(value:'',child:Text('All')),DropdownMenuItem(value:'sent',child:Text('Sent')),DropdownMenuItem(value:'failed',child:Text('Failed')),DropdownMenuItem(value:'pending',child:Text('Pending'))],onChanged:(v){_status=v??'';_load();})]),
      ])),
      Expanded(child:_loading?const Center(child:CircularProgressIndicator()):
        _error!=null?Center(child:Column(mainAxisSize:MainAxisSize.min,children:[Text(_error!),TextButton(onPressed:_load,child:const Text('Retry'))])):
        _rows.isEmpty?const Center(child:Text('No messages found')):
        RefreshIndicator(onRefresh:_load,child:ListView.builder(itemCount:_rows.length,itemBuilder:(c,i){
          final x=_rows[i];final status='${x['status']??''}';final ok=status=='sent';
          return ListTile(leading:Icon(Icons.sms,color:ok?Colors.green:status=='failed'?Colors.red:Colors.orange),
            title:Text('${x['mobile']??''}'),subtitle:Text('${x['message']??''}\n${x['created_at']??''}'),
            isThreeLine:true,trailing:Text(status.toUpperCase(),style:TextStyle(color:ok?Colors.green:status=='failed'?Colors.red:Colors.orange)));
        }))),
    ]));
}
