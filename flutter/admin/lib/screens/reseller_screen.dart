import 'package:material_ui/material_ui.dart';
import '../core/theme.dart';
import '../core/tr.dart';
import '../services/api_service.dart';
import '../widgets/admin_scaffold.dart';

class ResellerScreen extends StatefulWidget {
  const ResellerScreen({super.key});
  @override
  State<ResellerScreen> createState() => _ResellerScreenState();
}

class _ResellerScreenState extends State<ResellerScreen> with SingleTickerProviderStateMixin {
  late final TabController _tabs;
  final _search = TextEditingController();
  Map<String, dynamic> _resellers = {};
  Map<String, dynamic> _recharges = {};
  List<Map<String, dynamic>> _sms = [];
  List<Map<String, dynamic>> _withdrawals = [];
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: 4, vsync: this)..addListener(() {
      if (!_tabs.indexIsChanging) _load();
    });
    _load();
  }
  @override
  void dispose() { _tabs.dispose(); _search.dispose(); super.dispose(); }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final q = _search.text.trim();
      if (_tabs.index == 0) {
        _resellers = await ApiService.resellers(search: q);
      } else if (_tabs.index == 1) {
        _recharges = await ApiService.resellerRecharges(search: q);
      } else if (_tabs.index == 2) {
        _sms = await ApiService.resellerSmsRequests(search: q);
      } else {
        _withdrawals = await ApiService.resellerWithdrawals(search: q);
      }
    } catch (e) {
      _error = e.toString().replaceFirst('Exception: ', '');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  String _v(Map<String, dynamic> row, String key) => row[key]?.toString() ?? '';
  String _money(dynamic v) => '৳ ${(num.tryParse('${v ?? 0}') ?? 0).toStringAsFixed(2)}';

  Future<void> _create() async {
    final options = await ApiService.resellerOptions();
    if (!mounted) return;
    final data = options['data'] is Map ? Map<String,dynamic>.from(options['data']) : <String,dynamic>{};
    final areas = (data['areas'] as List? ?? []).whereType<Map>().map((e)=>Map<String,dynamic>.from(e)).toList();
    final routers = (data['routers'] as List? ?? []).whereType<Map>().map((e)=>Map<String,dynamic>.from(e)).toList();
    final packages = (data['packages'] as List? ?? []).whereType<Map>().map((e)=>Map<String,dynamic>.from(e)).toList();
    final fields = List.generate(6, (_) => TextEditingController());
    final selectedAreas = <int>{}, selectedPackages = <int>{}, selectedRouters = <int>{};
    final selectedPermissions = <String>{};
    const permissions = <String>[
      'customer_add','customer_edit','add_customer_with_mobile','monthly_fee_edit',
      'create_customer_with_balance','update_customer_balance','package_edit','status_edit',
      'customer_active','customer_minus_balance_inactive','customer_auto_disable_edit',
      'bulk_area_edit','bulk_status_edit','bulk_billing_cycle_edit','bulk_customer_recharge',
      'billing_cycle_edit','single_customer_number_edit','daily_recharge_feature','customer_delete',
      'daily_reseller_customer_auto_connection','customer_recharge','bulk_customer_package_update',
      'promise_date','olt_user_monitoring','traffic_monitoring','webhook_message_log'
    ];
    final labels = [tr('নাম *','Name *'),tr('মোবাইল *','Mobile *'),tr('NID নম্বর *','NID No *'),tr('ঠিকানা *','Address *'),tr('ই-মেইল *','E-mail *'),tr('ওয়েবসাইট *','Website *')];
    String status='active', commissionType='global';
    final saved = await showDialog<bool>(context: context, builder: (dc) =>
      StatefulBuilder(builder: (context, refresh) => AlertDialog(
        title: Text(tr('রিসেলার তৈরি করুন','Create Reseller')),
        content: SizedBox(width: 560,height: 560,child:DefaultTabController(length:4,child:Column(children:[
          TabBar(isScrollable:true,tabs:[Tab(text:tr('প্রোফাইল','Profile')),Tab(text:tr('এরিয়া','Area')),Tab(text:tr('প্যাকেজ','Package')),Tab(text:tr('অনুমতি','Permissions'))]),
          Expanded(child:TabBarView(children:[
            ListView(padding:const EdgeInsets.only(top:12),children:[
              for(var i=0;i<fields.length;i++) ...[
                TextField(controller:fields[i],decoration:InputDecoration(labelText:labels[i],border:const OutlineInputBorder())),
                const SizedBox(height:10),
              ],
              DropdownButtonFormField<String>(initialValue:status,decoration:InputDecoration(labelText:tr('স্ট্যাটাস','Status'),border:const OutlineInputBorder()),
                items:[DropdownMenuItem(value:'active',child:Text(tr('সক্রিয়','Active'))),DropdownMenuItem(value:'inactive',child:Text(tr('নিষ্ক্রিয়','Inactive')))],
                onChanged:(v){if(v!=null)refresh(()=>status=v);}),
            ]),
            ListView(padding:const EdgeInsets.only(top:8),children:[
              if(areas.isEmpty)Text(tr('এই কোম্পানির কোনো এরিয়া নেই।','No areas available for this company.')),
              for(final a in areas)CheckboxListTile(dense:true,contentPadding:EdgeInsets.zero,
                value:selectedAreas.contains((a['id'] as num).toInt()),
                title:Text('${a['name']??''}'),subtitle:a['parent_id']==null?null:Text(tr('সাব এরিয়া','Sub area')),
                onChanged:(v)=>refresh((){final id=(a['id'] as num).toInt();if(v==true) {
                  selectedAreas.add(id);
                } else {
                  selectedAreas.remove(id);
                }}))
            ]),
            ListView(padding:const EdgeInsets.only(top:8),children:[
              DropdownButtonFormField<String>(initialValue:commissionType,decoration:InputDecoration(labelText:tr('কমিশনের ধরন','Commission Type'),border:const OutlineInputBorder()),
                items:[DropdownMenuItem(value:'global',child:Text(tr('গ্লোবাল কমিশন','Global Commission'))),DropdownMenuItem(value:'package',child:Text(tr('প্যাকেজ কমিশন','Package Commission')))],
                onChanged:(v)=>refresh(()=>commissionType=v??'global')),
              const SizedBox(height:12),
              if(routers.isNotEmpty) ...[
                Text(tr('রাউটার','Routers'),style:TextStyle(fontWeight:FontWeight.bold)),
                for(final r in routers)CheckboxListTile(dense:true,contentPadding:EdgeInsets.zero,
                  value:selectedRouters.contains((r['id'] as num).toInt()),title:Text('${r['name']??r['identity']??'Router'}'),
                  onChanged:(v)=>refresh((){final id=(r['id'] as num).toInt();if(v==true) {
                    selectedRouters.add(id);
                  } else {
                    selectedRouters.remove(id);
                  }}))
              ],
              const Divider(),
              Text(tr('প্যাকেজসমূহ','Packages'),style:TextStyle(fontWeight:FontWeight.bold)),
              if(packages.isEmpty)Text(tr('এই কোম্পানির কোনো প্যাকেজ নেই।','No packages available for this company.')),
              for(final p in packages)CheckboxListTile(dense:true,contentPadding:EdgeInsets.zero,
                value:selectedPackages.contains((p['id'] as num).toInt()),
                title:Text('${p['name']??'Package'}'),subtitle:Text('৳${p['price']??0}'),
                onChanged:(v)=>refresh((){final id=(p['id'] as num).toInt();if(v==true) {
                  selectedPackages.add(id);
                } else {
                  selectedPackages.remove(id);
                }}))
            ]),
            ListView(padding:const EdgeInsets.only(top:8),children:[
              CheckboxListTile(dense:true,contentPadding:EdgeInsets.zero,title:Text(tr('সব অনুমতি','All Permission')),value:selectedPermissions.contains('all_permission'),
                onChanged:(v)=>refresh((){if(v==true){selectedPermissions.add('all_permission');selectedPermissions.addAll(permissions);}else{selectedPermissions.clear();}})),
              const Divider(),
              for(final permission in permissions)CheckboxListTile(dense:true,contentPadding:EdgeInsets.zero,
                title:Text(permission.replaceAll('_',' ')),value:selectedPermissions.contains(permission),
                onChanged:(v)=>refresh((){if(v==true) {
                  selectedPermissions.add(permission);
                } else{selectedPermissions.remove(permission);selectedPermissions.remove('all_permission');}}))
            ])
          ]))
        ]))),
        actions:[
          TextButton(onPressed:()=>Navigator.pop(dc,false),child:Text(tr('বাতিল','Cancel'))),
          FilledButton(onPressed:(){
            if(fields.any((c)=>c.text.trim().isEmpty)){ScaffoldMessenger.of(dc).showSnackBar(SnackBar(content:Text(tr('সব * চিহ্নিত তথ্য পূরণ করুন।','Please fill in all fields marked with *.'))));return;}
            Navigator.pop(dc,true);
          },child:Text(tr('রিসেলার তৈরি করুন','Create Reseller'))),
        ],
      )));
    if(saved==true){
      try{
        await ApiService.createReseller({
          'name':fields[0].text.trim(),'mobile':fields[1].text.trim(),'nid_no':fields[2].text.trim(),
          'address':fields[3].text.trim(),'email':fields[4].text.trim(),'website':fields[5].text.trim(),
          'status':status,'commission_type':commissionType,'areas':selectedAreas.toList(),
          'routers':selectedRouters.toList(),'packages':selectedPackages.toList(),
          'permissions':selectedPermissions.toList(),
        });
        if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(tr('রিসেলার তৈরি হয়েছে।','Reseller created.'))));
        _load();
      }catch(e){if(mounted)_message(e);}
    }
    for(final c in fields){c.dispose();}
  }

  void _message(Object e) => ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(content:Text(e.toString().replaceFirst('Exception: ',''))));

  Future<void> _deleteReseller(Map<String,dynamic> row) async {
    final id=int.tryParse(_v(row,'id'))??0;
    if(id<=0) return;
    final ok=await showDialog<bool>(context:context,builder:(c)=>AlertDialog(
      title:Text(_v(row,'name')),content:Text(tr('এই রিসেলার মুছে ফেলবেন?','Delete this reseller?')),
      actions:[TextButton(onPressed:()=>Navigator.pop(c,false),child:Text(tr('না','No'))),
        TextButton(onPressed:()=>Navigator.pop(c,true),child:Text(tr('মুছুন','Delete')))]));
    if(ok==true) { try { await ApiService.deleteReseller(id); _load(); } catch(e) { if(mounted) _message(e); } }
  }

  Future<void> _status(Map<String,dynamic> row, String type, String value) async {
    final id=int.tryParse(_v(row,'id'))??0;
    if(id<=0) return;
    try {
      if(type=='recharge') await ApiService.updateResellerRechargeStatus(id,value);
      if(type=='sms') await ApiService.updateResellerSmsStatus(id,value);
      if(type=='withdrawal') await ApiService.updateResellerWithdrawalStatus(id,value);
      _load();
    } catch(e) { if(mounted) _message(e); }
  }

  List<Map<String,dynamic>> _rows(dynamic data) => (data as List? ?? const [])
    .whereType<Map>().map((e)=>Map<String,dynamic>.from(e)).toList();

  Widget _resellerList() {
    final rows=_rows(_resellers['data']);
    final s=_resellers['summary'] is Map ? Map<String,dynamic>.from(_resellers['summary']) : <String,dynamic>{};
    return Column(children:[
      Padding(padding:const EdgeInsets.all(10),child:Row(children:[
        Expanded(child:_summary(tr('রিসেলার','Resellers'),s['total_resellers']??0)),
        Expanded(child:_summary(tr('গ্রাহক','Customers'),s['total_customers']??0)),
        Expanded(child:_summary(tr('ব্যালেন্স','Balance'),_money(s['total_balance']))),
      ])),
      Expanded(child:rows.isEmpty?Center(child:Text(tr('কোনো রিসেলার পাওয়া যায়নি।','No resellers found.'))):
        ListView.separated(itemCount:rows.length,separatorBuilder:(_,_)=>const Divider(height:1),
          itemBuilder:(c,i){final r=rows[i];return ListTile(
            leading:const CircleAvatar(child:Icon(Icons.person_outline)),
            title:Text(_v(r,'name'),style:const TextStyle(fontWeight:FontWeight.w600)),
            subtitle:Text('${_v(r,'mobile')} · ${_v(r,'total_customers')} ${tr('গ্রাহক','customers')}\n${_money(r['balance'])} · ${_v(r,'status')}'),
            isThreeLine:true,trailing:PopupMenuButton<String>(
              onSelected:(v){if(v=='delete')_deleteReseller(r);},
              itemBuilder:(_)=>[PopupMenuItem(value:'delete',child:Text(tr('ডিলিট','Delete')))]));})),
    ]);
  }

  Widget _recordList(List<Map<String,dynamic>> rows, String type) {
    if(rows.isEmpty) return Center(child:Text(tr('কোনো রেকর্ড পাওয়া যায়নি।','No records found.')));
    final statuses=type=='recharge'?['paid','unpaid','pending','rejected']:
      type=='sms'?['pending','approved','rejected']:['pending','approved','paid','rejected'];
    return ListView.separated(itemCount:rows.length,separatorBuilder:(_,_)=>const Divider(height:1),
      itemBuilder:(c,i){final r=rows[i];final amount=type=='sms'?'SMS: ${_v(r,'sms_amount')} · ${_money(r['money_amount'])}':_money(r['amount']);
        final subtitle=type=='withdrawal'?' ${_v(r,'method')} · ${_v(r,'account_info')}':type=='recharge'?' ${_v(r,'medium')} · ${_v(r,'comment')}': '';
        return ListTile(
          title:Text(_v(r,'reseller_name'),style:const TextStyle(fontWeight:FontWeight.w600)),
          subtitle:Text('$amount · ${trStatus(_v(r,'status'))}$subtitle\n${_v(r,'created_at')}'),
          isThreeLine:true,
          trailing:PopupMenuButton<String>(
            tooltip:tr('স্ট্যাটাস আপডেট','Update status'),
            onSelected:(v)=>_status(r,type,v),
            itemBuilder:(_)=>statuses.map((s)=>PopupMenuItem(value:s,child:Text(trStatus(s)))).toList(),
          ),
        );
      });
  }

  Widget _summary(String label,dynamic value)=>Card(child:Padding(padding:const EdgeInsets.all(9),
    child:Column(children:[Text(value.toString(),style:const TextStyle(fontSize:17,fontWeight:FontWeight.bold,color:AppColors.navy)),
      Text(label,style:const TextStyle(fontSize:11,color:AppColors.muted))])));

  @override
  Widget build(BuildContext context) => AdminScaffold(
    current:'reseller',title:tr('রিসেলার','Reseller'),
    actions:[
      IconButton(onPressed:_load,icon:const Icon(Icons.refresh)),
      if(_tabs.index==0) IconButton(onPressed:_create,icon:const Icon(Icons.add)),
    ],
    body:Column(children:[
      Padding(padding:const EdgeInsets.fromLTRB(10,10,10,6),child:TextField(
        controller:_search,onSubmitted:(_)=>_load(),
        decoration:InputDecoration(hintText:tr('খুঁজুন...','Search...'),prefixIcon:const Icon(Icons.search),
          suffixIcon:IconButton(onPressed:_load,icon:const Icon(Icons.search)),border:const OutlineInputBorder()))),
      TabBar(controller:_tabs,isScrollable:true,tabs:const[
        Tab(text:'Resellers'),Tab(text:'Recharge'),Tab(text:'SMS Requests'),Tab(text:'Withdrawals')]),
      Expanded(child:_loading?const Center(child:CircularProgressIndicator()):
        _error!=null?Center(child:Column(mainAxisSize:MainAxisSize.min,children:[
          Text(_error!,textAlign:TextAlign.center),TextButton(onPressed:_load,child:Text(tr('আবার চেষ্টা করুন','Retry')))])):
        TabBarView(controller:_tabs,children:[
          _resellerList(),
          _recordList(_rows(_recharges['data']),'recharge'),
          _recordList(_sms,'sms'),
          _recordList(_withdrawals,'withdrawal'),
        ])),
    ]),
  );
}
