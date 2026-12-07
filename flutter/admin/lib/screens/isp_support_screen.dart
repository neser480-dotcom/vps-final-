import 'package:material_ui/material_ui.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class IspSupportScreen extends StatefulWidget {
  const IspSupportScreen({super.key});
  @override
  State<IspSupportScreen> createState()=>_IspSupportScreenState();
}
class _IspSupportScreenState extends State<IspSupportScreen>{
  List<Map<String,dynamic>> _rows=[];bool _loading=false;String? _error;
  @override void initState(){super.initState();_load();}
  Future<void> _load() async {setState(()=>_loading=true);_error=null;try{_rows=await ApiService.saSupportNumbers();}catch(e){_error=e.toString().replaceFirst('Exception: ','');}finally{if(mounted)setState(()=>_loading=false);}}
  String _v(Map<String,dynamic> r,String k)=>r[k]?.toString()??'';
  void _msg(Object e)=>ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(e.toString().replaceFirst('Exception: ',''))));
  Future<void> _edit([Map<String,dynamic>? row]) async{
    final name=TextEditingController(text:_v(row??{},'name'));
    final mobile=TextEditingController(text:_v(row??{},'mobile'));
    final start=TextEditingController(text:_v(row??{},'start_time').substring(0,_v(row??{},'start_time').length.clamp(0,5).toInt()));
    final end=TextEditingController(text:_v(row??{},'end_time').substring(0,_v(row??{},'end_time').length.clamp(0,5).toInt()));
    final ok=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(
      title:Text(row==null?tr('সাপোর্ট যোগাযোগ যোগ করুন','Add Support Contact'):tr('সাপোর্ট যোগাযোগ সম্পাদনা','Edit Support Contact')),
      content:SizedBox(width:420,child:SingleChildScrollView(child:Column(mainAxisSize:MainAxisSize.min,children:[
        for(final pair in <(String,TextEditingController)>[(tr('নাম','Name'),name),(tr('মোবাইল','Mobile'),mobile),(tr('শুরুর সময় (HH:MM)','Start Time (HH:MM)'),start),(tr('শেষ সময় (HH:MM)','End Time (HH:MM)'),end)])...[
          TextField(controller:pair.$2,decoration:InputDecoration(labelText:pair.$1,border:const OutlineInputBorder())),
          const SizedBox(height:10),
        ],
      ]))),
      actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:Text(tr('বাতিল','Cancel'))),
        FilledButton(onPressed:()=>Navigator.pop(c,true),child:Text(tr('সেভ','Save')))],
    ));
    if(ok==true){
      final body={'name':name.text.trim(),'mobile':mobile.text.trim(),'start_time':start.text.trim(),'end_time':end.text.trim()};
      try{final id=int.tryParse(_v(row??{},'id'))??0;if(id>0){await ApiService.updateSaSupportNumber(id,body);}else{await ApiService.createSaSupportNumber(body);}await _load();}
      catch(e){if(mounted)_msg(e);}
    }
    name.dispose();mobile.dispose();start.dispose();end.dispose();
  }
  Future<void> _delete(Map<String,dynamic> row) async{
    final id=int.tryParse(_v(row,'id'))??0;if(id<=0)return;
    final ok=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(
      title:Text(tr('সাপোর্ট যোগাযোগটি ডিলিট করবেন?','Delete support contact?')),content:Text(_v(row,'name')),
      actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:Text(tr('বাতিল','Cancel'))),
        TextButton(onPressed:()=>Navigator.pop(c,true),child:Text(tr('ডিলিট','Delete')))]));
    if(ok==true){try{await ApiService.deleteSaSupportNumber(id);_load();}catch(e){if(mounted)_msg(e);}}
  }
  @override Widget build(BuildContext context)=>AdminScaffold(
    current:'isp_support',title:tr('ISP সাপোর্ট','ISP Support'),
    actions:[IconButton(onPressed:_load,icon:const Icon(Icons.refresh)),IconButton(onPressed:()=>_edit(),icon:const Icon(Icons.add))],
    body:_loading?const Center(child:CircularProgressIndicator()):
      _error!=null?Center(child:Column(mainAxisSize:MainAxisSize.min,children:[Text(_error!,textAlign:TextAlign.center),TextButton(onPressed:_load,child:Text(tr('আবার চেষ্টা করুন','Retry')))])):
      _rows.isEmpty?Center(child:Text(tr('কোনো সাপোর্ট যোগাযোগ নেই।','No support contacts found.'))):
      RefreshIndicator(onRefresh:_load,child:ListView.separated(itemCount:_rows.length,
        separatorBuilder:(_,_)=>const Divider(height:1),
        itemBuilder:(c,i){final r=_rows[i];return ListTile(
          leading:const CircleAvatar(child:Icon(Icons.support_agent)),
          title:Text(_v(r,'name'),style:const TextStyle(fontWeight:FontWeight.w600)),
          subtitle:Text('${_v(r,'mobile')}\n${_v(r,'start_time')} - ${_v(r,'end_time')}'),
          isThreeLine:true,
          trailing:PopupMenuButton<String>(onSelected:(v){if(v=='edit')_edit(r);if(v=='delete')_delete(r);},
            itemBuilder:(_)=>[PopupMenuItem(value:'edit',child:Text(tr('এডিট','Edit'))),PopupMenuItem(value:'delete',child:Text(tr('ডিলিট','Delete')))]),
        );})),
  );
}
