import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class SaAiChatScreen extends StatefulWidget {
  const SaAiChatScreen({super.key});
  @override State<SaAiChatScreen> createState()=>_SaAiChatScreenState();
}
class _SaAiChatScreenState extends State<SaAiChatScreen>{
  final _input=TextEditingController();final _scroll=ScrollController();
  final List<Map<String,String>> _messages=[];
  bool _sending=false,_available=false;
  String _conversationId='';
  String? _error;
  @override void initState(){super.initState();_init();}
  @override void dispose(){_input.dispose();_scroll.dispose();super.dispose();}
  Future<void> _init()async{
    try{
      final status=await ApiService.saAiStatus();
      await ApiService.saAiConversations();
      if(!mounted)return;
      setState(()=>_available=status['available']==true);
    }catch(e){if(mounted)setState(()=>_error=e.toString().replaceFirst('Exception: ',''));}
  }
  Future<void> _send()async{
    final question=_input.text.trim();if(question.isEmpty||_sending)return;
    if(!_available){_message(tr('AI Help সেটআপ করা নেই। AI Help Settings থেকে Provider API Key যোগ করুন।','AI Help is not configured. Configure a provider API key in AI Help Settings.'),error:true);return;}
    setState((){_messages.add({'role':'user','text':question});_input.clear();_sending=true;_error=null;});
    try{
      final result=await ApiService.saAiChat(question,conversationId:_conversationId);
      _conversationId='${result['conversation_id']??_conversationId}';
      if(mounted)setState(()=>_messages.add({'role':'assistant','text':'${result['answer']??''}'}));
    }catch(e){if(mounted)setState(()=>_error=e.toString().replaceFirst('Exception: ',''));}
    finally{if(mounted){setState(()=>_sending=false);_toBottom();}}
  }
  void _toBottom(){WidgetsBinding.instance.addPostFrameCallback((_){if(_scroll.hasClients)_scroll.animateTo(_scroll.position.maxScrollExtent,duration:const Duration(milliseconds:250),curve:Curves.easeOut);});}
  void _message(String s,{bool error=false}){ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(s),backgroundColor:error?Colors.red.shade700:null));}
  @override Widget build(BuildContext context)=>AdminScaffold(current:'sa_ai_chat',title:tr('AI সহায়তা চ্যাট','AI Help Chat'),
    actions:[IconButton(onPressed:_init,icon:const Icon(Icons.refresh))],
    body:Column(children:[
      if(!_available)Padding(padding:const EdgeInsets.all(10),child:Text(tr('AI Help Provider সেটআপ করা নেই। Provider Key যোগ করতে AI Help Settings খুলুন।','AI Help provider is not configured. Open AI Help Settings to add a provider key.'),style:TextStyle(color:Colors.orange))),
      if(_error!=null)Padding(padding:const EdgeInsets.all(8),child:Text(_error!,style:const TextStyle(color:Colors.red))),
      Expanded(child:ListView.builder(controller:_scroll,padding:const EdgeInsets.all(12),itemCount:_messages.length,
        itemBuilder:(c,i){final m=_messages[i];final user=m['role']=='user';return Align(alignment:user?Alignment.centerRight:Alignment.centerLeft,
          child:Container(margin:const EdgeInsets.symmetric(vertical:5),padding:const EdgeInsets.all(12),
            constraints:BoxConstraints(maxWidth:MediaQuery.of(context).size.width*.82),
            decoration:BoxDecoration(color:user?Colors.blue.shade50:Colors.grey.shade100,borderRadius:BorderRadius.circular(12)),
            child:Text(m['text']??'')));})),
      if(_sending)const LinearProgressIndicator(),
      SafeArea(top:false,child:Padding(padding:const EdgeInsets.all(10),child:Row(children:[
        Expanded(child:TextField(controller:_input,minLines:1,maxLines:4,onSubmitted:(_)=>_send(),
          decoration:InputDecoration(hintText:tr('আমাদের বিল সম্পর্কে প্রশ্ন করুন…','Ask about Amader Bill…'),border:const OutlineInputBorder()))),
        const SizedBox(width:8),IconButton.filled(onPressed:_sending?null:_send,icon:const Icon(Icons.send)),
      ]))),
    ]));
}
