import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class SaAiSettingsScreen extends StatefulWidget {
  const SaAiSettingsScreen({super.key});
  @override State<SaAiSettingsScreen> createState()=>_SaAiSettingsScreenState();
}
class _SaAiSettingsScreenState extends State<SaAiSettingsScreen>{
  static const _providers=[
    ('groq','Groq'),('gemini','Google Gemini'),('openrouter','OpenRouter'),
    ('sambanova','SambaNova'),('nvidia','NVIDIA NIM'),('zai','Z.ai'),('openai','OpenAI')
  ];
  final Map<String,TextEditingController> _keys={};
  final Map<String,bool> _configured={};
  bool _loading=true,_saving=false;String? _error;
  @override void initState(){super.initState();for(final p in _providers){_keys[p.$1]=TextEditingController();}_load();}
  @override void dispose(){for(final c in _keys.values){c.dispose();}super.dispose();}
  Future<void> _load()async{
    setState(()=>_loading=true);_error=null;
    try{final d=await ApiService.saAiSettings();final s=d['settings'] as Map?;final list=s?['providers'];if(list is List){for(final x in list){if(x is Map){final id='${x['id']}';_configured[id]=x['key_configured']==true;}}}}
    catch(e){_error=e.toString().replaceFirst('Exception: ','');}
    finally{if(mounted)setState(()=>_loading=false);}
  }
  Future<void> _save()async{
    setState(()=>_saving=true);
    try{
      final body=_providers.map((p)=>{'id':p.$1,'api_key':_keys[p.$1]!.text.trim()}).toList();
      await ApiService.saveSaAiSettings(body);
      for(final c in _keys.values){c.clear();}
      await _load();
      if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(tr('AI Provider সেটিংস নিরাপদে সংরক্ষণ হয়েছে।','AI provider settings saved securely.'))));
    }catch(e){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString().replaceFirst('Exception: ','')),backgroundColor:Colors.red));}
    finally{if(mounted)setState(()=>_saving=false);}
  }
  @override Widget build(BuildContext context)=>AdminScaffold(current:'sa_ai_settings',title:tr('AI সহায়তা সেটিংস','AI Help Settings'),
    actions:[IconButton(onPressed:_load,icon:const Icon(Icons.refresh))],
    body:_loading?const Center(child:CircularProgressIndicator()):
      _error!=null?Center(child:Column(mainAxisSize:MainAxisSize.min,children:[Text(_error!),TextButton(onPressed:_load,child:Text(tr('আবার চেষ্টা করুন','Retry')))])):
      ListView(padding:const EdgeInsets.all(16),children:[
        Text(tr('সংরক্ষণের আগে Provider API Key এনক্রিপ্ট করা হয়। আগের Key রাখতে ঘরটি ফাঁকা রাখুন।','Provider API keys are encrypted before storage. Leave a field blank to keep its existing key.'),style:TextStyle(color:Colors.grey)),
        const SizedBox(height:12),
        for(final p in _providers)Card(child:Padding(padding:const EdgeInsets.all(12),child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
          Row(children:[Expanded(child:Text(p.$2,style:const TextStyle(fontWeight:FontWeight.bold))),
            Text(_configured[p.$1]==true?tr('সেটআপ করা আছে','Configured'):tr('সেটআপ করা নেই','Not configured'),style:TextStyle(color:_configured[p.$1]==true?Colors.green:Colors.grey))]),
          TextField(controller:_keys[p.$1],obscureText:true,decoration:InputDecoration(labelText:'${p.$2} API key',hintText:tr('আগের Key রাখতে ফাঁকা রাখুন','Leave blank to preserve current key'))),
        ]))),
        const SizedBox(height:12),FilledButton.icon(onPressed:_saving?null:_save,icon:const Icon(Icons.save),label:Text(_saving?tr('সংরক্ষণ হচ্ছে…','Saving…'):tr('Provider Key সংরক্ষণ','Save Provider Keys'))),
      ]));
}
