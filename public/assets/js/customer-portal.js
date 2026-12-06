(function () {
"use strict";
var API = "/api/mobile";
var accessToken = sessionStorage.getItem("ab_customer_access") || "";
var refreshToken = sessionStorage.getItem("ab_customer_refresh") || "";
var customerName = sessionStorage.getItem("ab_customer_name") || "গ্রাহক";
var currentView = "dashboard";
var toastTimer = null;
var pendingTimer = null;
var pendingPolls = 0;
var titles = {dashboard:"ড্যাশবোর্ড",pay:"বিল পেমেন্ট",history:"পেমেন্ট হিস্ট্রি",packages:"ইন্টারনেট প্যাকেজ",tickets:"সাপোর্ট টিকিট",support:"সাপোর্ট নম্বর",profile:"আমার প্রোফাইল"};
var $ = function (id) { return document.getElementById(id); };
function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];}); }
function money(v) { return "৳ " + (Number(v || 0)).toLocaleString("en-BD",{minimumFractionDigits:0,maximumFractionDigits:2}); }
function date(v) { if(!v)return "—"; var d=new Date(v); return isNaN(d.getTime())?esc(v):d.toLocaleDateString("bn-BD",{year:"numeric",month:"short",day:"numeric"}); }
function toast(message) { var el=$("toast"); el.textContent=message; el.classList.add("show"); clearTimeout(toastTimer); toastTimer=setTimeout(function(){el.classList.remove("show");},3200); }
function saveTokens(a,r) { accessToken=a||"";refreshToken=r||"";sessionStorage.setItem("ab_customer_access",accessToken);sessionStorage.setItem("ab_customer_refresh",refreshToken); }
function clearSession() { saveTokens("","");sessionStorage.removeItem("ab_customer_name");sessionStorage.removeItem("ab_customer_id");sessionStorage.removeItem("ab_pending_payment");customerName="গ্রাহক"; }
async function refreshAccess() {
 if(!refreshToken) return false;
 try { var response=await fetch(API+"/auth/customer/refresh",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({refresh_token:refreshToken,device_name:"customer_web"})});
 var data=await response.json();if(!response.ok||!data.access_token)throw new Error("Session expired");
 saveTokens(data.access_token,data.refresh_token);return true;
 } catch(e){return false;}
}
async function api(path,options) {
 options=options||{};var headers=Object.assign({"Content-Type":"application/json"},options.headers||{});
 if(accessToken)headers.Authorization="Bearer "+accessToken;
 var response=await fetch(API+path,Object.assign({},options,{headers:headers}));
 if(response.status===401 && refreshToken && !options._retried && await refreshAccess()) {
  headers.Authorization="Bearer "+accessToken;
  response=await fetch(API+path,Object.assign({},options,{headers:headers,_retried:true}));
 }
 var data=await response.json().catch(function(){return {};});
 if(!response.ok) { var err=new Error(data.message||"অনুরোধ সম্পন্ন করা যায়নি।");err.code=data.code;err.status=response.status;throw err; }
 return data;
}
function showLogin(message) {
 $("loginScreen").hidden=false;$("portalScreen").hidden=true;
 $("loginError").textContent=message||"";$("loginError").hidden=!message;
}
function showPortal() {
 $("loginScreen").hidden=true;$("portalScreen").hidden=false;
 $("topUserName").textContent=customerName;$("userAvatar").textContent=customerName.slice(0,2);
}
async function login(event) {
 event.preventDefault();var phone=$("loginPhone").value.trim(),password=$("loginPassword").value,isp=$("ispCode").value.trim();
 if(!phone||!password){return;}
 var button=$("loginButton");button.disabled=true;button.innerHTML="<span>লগইন হচ্ছে...</span>";
 $("loginError").hidden=true;
 try {
  var payload={customer_id:phone,password:password,device_name:"customer_web"};
  if(isp)payload.isp_code=isp;
  var response=await fetch(API+"/auth/customer/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
  var data=await response.json().catch(function(){return {};});
  if(!response.ok) { if(data.code==="NEED_ISP_CODE"){$("ispCodeWrap").hidden=false;$("ispCode").focus();throw new Error("একাধিক ISP-তে আপনার নম্বর পাওয়া গেছে। ISP Code দিন।");}throw new Error(data.message||"লগইন করা যায়নি।"); }
  saveTokens(data.access_token,data.refresh_token);customerName=(data.user&&data.user.name)||"গ্রাহক";
  sessionStorage.setItem("ab_customer_name",customerName);sessionStorage.setItem("ab_customer_id",(data.user&&data.user.id)||phone);
  showPortal();await navigate("dashboard");resumePendingPayment();
 } catch(e){$("loginError").textContent=e.message;$("loginError").hidden=false;}
 finally{button.disabled=false;button.innerHTML="<span>লগইন করুন</span><span aria-hidden='true'>→</span>";}
}
async function logout() {
 try {if(refreshToken)await fetch(API+"/auth/customer/logout",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({refresh_token:refreshToken})});}catch(e){}
 if(pendingTimer)clearInterval(pendingTimer);clearSession();showLogin("");
}
function setHeader(view,data) {
 $("topbarTitle").textContent=titles[view]||"গ্রাহক পোর্টাল";
 if(data&&data.isp_name)$("ispName").textContent=data.isp_name;
 $("topUserName").textContent=customerName;$("userAvatar").textContent=customerName.slice(0,2);
 document.querySelectorAll(".nav-item").forEach(function(n){n.classList.toggle("active",n.dataset.view===view);});
}
function heading(title,sub,action) {return '<div class="page-heading"><div><h1>'+title+'</h1><p>'+sub+'</p></div>'+(action||"")+'</div>';}
function panel(title,body,link) {return '<section class="panel"><div class="panel-head"><h3>'+title+'</h3>'+(link||"")+'</div>'+body+'</section>';}
function stat(label,value,icon,foot,cls) {return '<div class="stat-card"><div class="stat-top"><span>'+label+'</span><span class="stat-icon">'+icon+'</span></div><div class="stat-value '+(cls||"")+'">'+value+'</div><div class="stat-foot">'+(foot||"")+'</div></div>';}
async function navigate(view) {
 currentView=view||"dashboard";setHeader(currentView);$("portalContent").innerHTML='<div class="loading-state">তথ্য লোড হচ্ছে...</div>';
 $("portalSidebar").classList.remove("open");
 try {
  if(view==="dashboard")await renderDashboard();
  else if(view==="pay")await renderPay();
  else if(view==="history")await renderHistory();
  else if(view==="packages")await renderPackages();
  else if(view==="tickets")await renderTickets();
  else if(view==="support")await renderSupport();
  else if(view==="profile")await renderProfile();
 } catch(e) {
  if(e.status===401){clearSession();showLogin("সেশন শেষ হয়েছে। আবার লগইন করুন।");return;}
  $("portalContent").innerHTML='<div class="panel"><div class="empty-state">'+esc(e.message)+'</div><div style="text-align:center"><button class="btn-small" data-action="retry">আবার চেষ্টা করুন</button></div></div>';
 }
}
async function renderDashboard() {
 var d=await api("/customer/dashboard");setHeader("dashboard",d);
 var balance=Number(d.balance||0),due=Number(d.due||0),status=String(d.status||"").toLowerCase();
 var recent=await api("/customer/reports");
 var rows=recent.slice(0,5).map(function(r){return "<tr><td>"+esc(r.month)+"</td><td>"+money(r.amount)+"</td><td><span class='status-pill'>"+esc(r.status||"PAID")+"</span></td></tr>";}).join("");
 var s=d.stats||{};
 $("portalContent").innerHTML=heading("স্বাগতম, "+esc(d.name||customerName),"আপনার ইন্টারনেট সংযোগ ও বিলের বর্তমান অবস্থা এক নজরে দেখুন।",'<button class="btn-small" data-view="pay">৳ বিল পরিশোধ</button>')+
 '<div class="stats-grid">'+stat("বর্তমান বকেয়া",money(due),"৳","পরিশোধযোগ্য বিল",due>0?"red":"green")+stat("অগ্রিম ব্যালেন্স",money(balance),"＋","আপনার অ্যাকাউন্ট ব্যালেন্স","green")+stat("মাসিক বিল",money(d.monthly_bill),"▤","নিয়মিত বিল")+stat("বিলের সময়সীমা",String(d.deadline_day||0)+" দিন","◷","পরবর্তী নির্ধারিত তারিখ")+'</div>'+
 '<div class="welcome-card"><div><h2>'+esc(d.isp_name||"আপনার ISP")+'</h2><p>আপনার সংযোগের অবস্থা: <span class="status-pill '+(status==="active"?"":"off")+'">'+esc(d.status||"—")+'</span></p></div><div class="welcome-art">⌁</div></div>'+
 '<div class="two-col"><div>'+panel("সাম্প্রতিক পেমেন্ট",'<div class="table-wrap"><table><thead><tr><th>মাস</th><th>পরিমাণ</th><th>অবস্থা</th></tr></thead><tbody>'+(rows||'<tr><td colspan="3" class="empty-state">এখনো পেমেন্ট হিস্ট্রি নেই।</td></tr>')+'</tbody></table></div>','<a data-view="history">সব দেখুন →</a>')+
 panel("নেটওয়ার্ক ব্যবহার",'<div class="detail-list"><div class="detail-row"><span>বর্তমান Uptime</span><b>'+esc(s.current_uptime||"—")+'</b></div><div class="detail-row"><span>'+esc(s.last_link_label||"Last Link Uptime")+'</span><b>'+esc(s.last_link_uptime||"—")+'</b></div><div class="detail-row"><span>Upload</span><b>'+esc(s.upload||"—")+'</b></div><div class="detail-row"><span>Download</span><b>'+esc(s.download||"—")+'</b></div></div>')+'</div>'+
 '<div>'+panel("দ্রুত কাজ",'<div class="quick-actions"><button class="quick-action" data-view="pay"><span>💳</span><strong>বিল পেমেন্ট</strong><small>অনলাইনে বিল দিন</small></button><button class="quick-action" data-view="history"><span>◷</span><strong>পেমেন্ট হিস্ট্রি</strong><small>আগের লেনদেন দেখুন</small></button><button class="quick-action" data-view="tickets"><span>✉</span><strong>সাপোর্ট</strong><small>সমস্যা জানান</small></button><button class="quick-action" data-view="profile"><span>♙</span><strong>প্রোফাইল</strong><small>তথ্য যাচাই করুন</small></button></div>')+
 panel("অ্যাকাউন্ট তথ্য",'<div class="detail-list"><div class="detail-row"><span>Customer ID</span><b>'+esc(sessionStorage.getItem("ab_customer_id")||"—")+'</b></div><div class="detail-row"><span>শেষ বিলের তারিখ</span><b>'+date(d.last_payment_date)+'</b></div></div>')+'</div></div>';
}
async function renderHistory() {
 var results=await Promise.all([api("/customer/payments"),api("/customer/reports")]);
 var transactions=results[0], legacy=results[1];
 var body=transactions.map(function(r){
  var status=String(r.status||"pending").toLowerCase();
  var label=status==="paid"?"সফল":status==="failed"?"ব্যর্থ":status==="needs_review"?"যাচাই হচ্ছে":status==="verified"?"যাচাইকৃত":"অপেক্ষমাণ";
  var cls=status==="paid"?"":status==="failed"?"off":"pending";
  return "<tr><td>"+date(r.created_at)+"</td><td>"+esc(r.transaction_id)+"<br><small>"+esc(r.gateway_transaction_id||"")+"</small></td><td>"+esc(r.gateway)+"</td><td>"+money(r.amount)+"</td><td><span class='status-pill "+cls+"'>"+label+"</span></td><td><a class='text-link' href='"+esc(r.result_url)+"' target='_blank' rel='noopener'>বিস্তারিত</a></td></tr>";
 }).join("");
 var oldRows=legacy.map(function(r){return "<tr><td>"+esc(r.month)+"</td><td>"+money(r.amount)+"</td><td><span class='status-pill'>"+esc(r.status||"PAID")+"</span></td></tr>";}).join("");
 $("portalContent").innerHTML=heading("পেমেন্ট হিস্ট্রি","অনলাইন গেটওয়ে লেনদেন এবং আগের বিল পেমেন্টের রেকর্ড।")+
 panel("অনলাইন পেমেন্ট লেনদেন",'<div class="table-wrap"><table><thead><tr><th>তারিখ</th><th>Transaction ID</th><th>মাধ্যম</th><th>পরিমাণ</th><th>অবস্থা</th><th>রেজাল্ট</th></tr></thead><tbody>'+(body||'<tr><td colspan="6" class="empty-state">কোনো অনলাইন পেমেন্ট পাওয়া যায়নি।</td></tr>')+'</tbody></table></div>')+
 panel("আগের বিল পেমেন্ট",'<div class="table-wrap"><table><thead><tr><th>বিলের মাস</th><th>পরিশোধিত পরিমাণ</th><th>অবস্থা</th></tr></thead><tbody>'+(oldRows||'<tr><td colspan="3" class="empty-state">কোনো পুরোনো পেমেন্ট রেকর্ড নেই।</td></tr>')+'</tbody></table></div>');
}
var payOptions=null;
async function renderPay() {
 payOptions=await api("/customer/pay/options");
 var gateways=payOptions.gateways||[];
 var tabs=[
  {id:"cards",label:"CARDS",items:[
   {key:"dbbl",label:"DBBL Nexus / Card",sub:"Visa · Master · Nexus"},
   {key:"sslcommerz",label:"Debit / Credit Card",sub:"SSLCommerz"}]},
  {id:"mobile",label:"MOBILE BANKING",items:[
   {key:"bkash",label:"bKash",logo:"/assets/images/payment/bkash.svg"},
   {key:"nagad",label:"Nagad",logo:"/assets/images/payment/nagad.svg"},
   {key:"rocket",label:"Rocket",logo:"/assets/images/payment/rocket.svg"}]},
  {id:"net",label:"NET BANKING",items:[
   {key:"sslcommerz",label:"Net Banking",sub:"সব ব্যাংক · SSLCommerz"},
   {key:"shurjopay",label:"ShurjoPay",sub:"ShurjoPay checkout"}]}
 ];
 var activeKeys=gateways.map(function(g){return g.key;});
 var tabHtml=tabs.map(function(tb,i){return '<button type="button" class="co-tab'+(i===1?' on':'')+'" data-tab="'+tb.id+'">'+tb.label+'</button>';}).join("");
 var paneHtml=tabs.map(function(tb,i){
  return '<div class="co-pane" data-pane="'+tb.id+'"'+(i===1?'':' hidden')+'>'+tb.items.map(function(m){
   var on=activeKeys.indexOf(m.key)!==-1;
   var face=m.logo?'<img src="'+m.logo+'" alt="'+esc(m.label)+'">':'<b>'+esc(m.label)+'</b><small>'+esc(m.sub||"")+'</small>';
   return '<button type="button" class="co-tile'+(on?'':' off')+'" data-gateway="'+esc(m.key)+'" '+(on?'':'disabled')+'>'+face+(on?'':'<em>এখনো চালু হয়নি</em>')+'<i class="co-tick">✓</i></button>';
  }).join("")+'</div>';
 }).join("");
 var manualNames={bkash:"bKash",nagad:"Nagad",rocket:"Rocket"};
 var manualKeys=Object.keys(payOptions.manual||{});
 var manualHtml=manualKeys.length?'<div class="co-manual"><b>সরাসরি Send Money করুন</b>'+manualKeys.map(function(k){return '<div class="co-num"><span>'+manualNames[k]+' (Personal)</span><strong>'+esc(payOptions.manual[k])+'</strong></div>';}).join("")+'<p>পরিমাণ: <b>'+esc(money(payOptions.monthly_bill))+'</b> (মাসিক বিলের সমান বা ২/৩ মাসের)।<br>রেফারেন্সে লিখুন: <b class="co-ref">'+esc(payOptions.customer_id||"")+'</b></p><small>টাকা পাঠানোর কিছুক্ষণের মধ্যে লাইন নিজে থেকে চালু হবে। না হলে ISP-র সাথে যোগাযোগ করুন।</small></div>':"";
 var gatewayHtml=manualHtml+'<div class="co-tabs">'+tabHtml+'</div><div class="co-panes">'+paneHtml+'</div><button type="button" id="coPay" class="co-pay" disabled>PAY</button>';
 $("portalContent").innerHTML=heading("অনলাইন বিল পেমেন্ট","সব পেমেন্ট মাধ্যম এখানে দেখা যাবে; যেগুলো চালু আছে শুধু সেগুলো দিয়ে পেমেন্ট করা যাবে।")+
 '<div class="pay-layout"><div><section class="panel pay-form"><h3>পেমেন্টের পরিমাণ</h3><label for="billType">পেমেন্টের ধরন</label><select id="billType"><option value="Bill">মাসিক বিল</option><option value="Advance">অগ্রিম জমা</option></select><div id="monthsWrap"><label for="payMonths">কত মাসের বিল</label><select id="payMonths"><option value="1">১ মাস</option><option value="2">২ মাস</option><option value="3">৩ মাস</option><option value="6">৬ মাস</option><option value="12">১২ মাস</option></select></div><div id="advanceWrap" hidden><label for="advanceAmount">অগ্রিম জমার পরিমাণ (৳)</label><input id="advanceAmount" type="number" min="1" max="100000" step="1" placeholder="টাকার পরিমাণ লিখুন"></div><button id="quoteButton" class="primary-btn">পেমেন্টের পরিমাণ দেখুন</button><div id="quoteNotice" class="notice" hidden></div></section></div><div><div class="amount-box"><small>বর্তমান বকেয়া</small><strong>'+money(payOptions.due)+'</strong><span>মাসিক বিল: '+money(payOptions.monthly_bill)+'</span></div><section class="panel"><div class="panel-head"><h3>পেমেন্ট মাধ্যম</h3></div><div id="gatewayList" class="checkout">'+gatewayHtml+'</div><div class="notice">পেমেন্ট সম্পন্ন হলে গেটওয়ে থেকে ফিরে আসুন। সার্ভার যাচাই না করা পর্যন্ত বিল পরিশোধিত দেখানো হবে না।</div></section></div></div>';
 $("billType").addEventListener("change",function(){var adv=this.value==="Advance";$("monthsWrap").hidden=adv;$("advanceWrap").hidden=!adv;$("quoteNotice").hidden=true;});
 $("quoteButton").addEventListener("click",getQuote);
 var picked="";
 document.querySelectorAll(".co-tab").forEach(function(tb){tb.addEventListener("click",function(){
  document.querySelectorAll(".co-tab").forEach(function(x){x.classList.toggle("on",x===tb);});
  document.querySelectorAll(".co-pane").forEach(function(p){p.hidden=p.dataset.pane!==tb.dataset.tab;});
 });});
 document.querySelectorAll(".co-tile:not(:disabled)").forEach(function(b){b.addEventListener("click",function(){
  picked=b.dataset.gateway;
  document.querySelectorAll(".co-tile").forEach(function(x){x.classList.toggle("sel",x===b);});
  syncPay();
 });});
 window.syncPay=function(){
  var btn=$("coPay");if(!btn)return;
  btn.disabled=!(picked&&currentQuote);
  btn.textContent=currentQuote?"PAY "+Number(currentQuote.amount).toFixed(2)+" BDT":"PAY";
 };
 $("coPay").addEventListener("click",function(){startPayment(picked,$("coPay"));});
}
var currentQuote=null;
async function getQuote() {
 var type=$("billType").value,months=Number($("payMonths").value||1),advance=Number($("advanceAmount").value||0);
 if(type==="Advance"&&(!Number.isFinite(advance)||advance<=0||advance>100000)){return toast("সঠিক অগ্রিম টাকার পরিমাণ লিখুন।");}
 var btn=$("quoteButton");btn.disabled=true;btn.textContent="হিসাব হচ্ছে...";
 try {
  var q=await api("/customer/pay/quote",{method:"POST",body:JSON.stringify({bill_type:type,recharge_month:months,advance:advance})});
  currentQuote={bill_type:type,recharge_month:months,advance:advance,amount:Number(q.amount||0)};
  $("quoteNotice").textContent="আপনার পরিশোধযোগ্য পরিমাণ: "+money(q.amount)+". এরপর পেমেন্ট মাধ্যম নির্বাচন করুন।";$("quoteNotice").hidden=false;if(window.syncPay)window.syncPay();
 } catch(e){toast(e.message);} finally{btn.disabled=false;btn.textContent="পেমেন্টের পরিমাণ দেখুন";}
}
async function startPayment(gateway,button) {
 if(!currentQuote){toast("প্রথমে পেমেন্টের পরিমাণ হিসাব করুন।");return;}
 button.disabled=true;
 try {
  var out=await api("/customer/pay/create",{method:"POST",body:JSON.stringify({gateway:gateway,bill_type:currentQuote.bill_type,recharge_month:currentQuote.recharge_month,advance:currentQuote.advance})});
  if(!out.redirect_url)throw new Error("পেমেন্ট লিংক পাওয়া যায়নি।");
  sessionStorage.setItem("ab_pending_payment",out.transaction_id);pendingPolls=0;
  window.location.assign(out.redirect_url);
 } catch(e){toast(e.message);button.disabled=false;}
}
function resumePendingPayment() {
 var id=sessionStorage.getItem("ab_pending_payment");if(!id)return;
 checkPayment(id,true);
 if(pendingTimer)clearInterval(pendingTimer);
 pendingTimer=setInterval(function(){checkPayment(id,false);},5000);
}
async function checkPayment(id,initial) {
 if(pendingPolls>75){if(pendingTimer)clearInterval(pendingTimer);return;}
 pendingPolls++;
 try {
  var s=await api("/customer/pay/status/"+encodeURIComponent(id));
  if(s.paid){sessionStorage.removeItem("ab_pending_payment");if(pendingTimer)clearInterval(pendingTimer);toast("পেমেন্ট সফল হয়েছে।");if(currentView==="dashboard")navigate("dashboard");else if(currentView==="history")navigate("history");}
  else if(s.final){sessionStorage.removeItem("ab_pending_payment");if(pendingTimer)clearInterval(pendingTimer);toast(s.status==="needs_review"?"পেমেন্ট যাচাই হচ্ছে। প্রয়োজনে ISP-র সাথে যোগাযোগ করুন।":"পেমেন্ট সম্পন্ন হয়নি।");}
  else if(initial)toast("পেমেন্টের ফলাফল যাচাই করা হচ্ছে...");
 }catch(e){if(initial)toast("পেমেন্ট যাচাই করা যাচ্ছে না। কিছুক্ষণ পরে আবার চেষ্টা হবে।");}
}
async function renderProfile() {
 var p=await api("/customer/profile");
 var items=[["Customer ID",p.id],["নাম",p.name],["মোবাইল",p.mobile],["ইন্টারনেট প্যাকেজ",p.package],["মাসিক বিল",money(p.monthly_fee)],["ব্যালেন্স",money(p.balance)],["সংযোগের অবস্থা",p.status],["পেমেন্ট অবস্থা",p.payment_status],["ঠিকানা",p.address],["বিলিং সাইকেল",p.billing_date],["প্রতিশ্রুত তারিখ",date(p.promise_date)],["সংযোগের তারিখ",date(p.connection_date)],["অ্যাকাউন্ট খোলার তারিখ",date(p.create_date)]];
 var body=items.map(function(i){return '<div class="profile-item"><small>'+esc(i[0])+'</small><b>'+esc(i[1]||"—")+'</b></div>';}).join("");
 $("portalContent").innerHTML=heading("আমার প্রোফাইল","আপনার ISP অ্যাকাউন্টে সংরক্ষিত তথ্য।")+panel("ব্যক্তিগত ও সংযোগের তথ্য",'<div class="profile-grid">'+body+'</div>')+'<section class="panel ticket-form"><h3>পাসওয়ার্ড পরিবর্তন</h3><form id="passwordForm"><div class="profile-grid"><div><label for="oldPassword">বর্তমান পাসওয়ার্ড</label><input id="oldPassword" type="password" required autocomplete="current-password"></div><div><label for="newPassword">নতুন পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর)</label><input id="newPassword" type="password" minlength="8" maxlength="100" required autocomplete="new-password"></div></div><button class="primary-btn" type="submit">পাসওয়ার্ড আপডেট করুন</button></form></section>';
 $("passwordForm").addEventListener("submit",async function(e){e.preventDefault();var b=this.querySelector("button");b.disabled=true;try{await api("/customer/change-password",{method:"POST",body:JSON.stringify({old_password:$("oldPassword").value,new_password:$("newPassword").value})});toast("পাসওয়ার্ড পরিবর্তন হয়েছে। নিরাপত্তার জন্য আবার লগইন করুন।");await logout();}catch(err){toast(err.message);b.disabled=false;}});
}
async function renderPackages() {
 var list=await api("/customer/packages");
 var cards=list.map(function(p){return '<article class="package-card '+(p.active?"current":"")+'"><h3>'+esc(p.name)+'</h3><div class="package-price">'+money(p.price)+'</div><p>'+(p.active?"আপনার বর্তমান প্যাকেজ":"মাসিক প্যাকেজ মূল্য")+'</p>'+(p.active?'<button disabled>বর্তমান প্যাকেজ</button>':'<button data-package="'+Number(p.id)+'">পরিবর্তনের অনুরোধ</button>')+'</article>';}).join("");
 $("portalContent").innerHTML=heading("ইন্টারনেট প্যাকেজ","আপনার ISP-র উপলব্ধ প্যাকেজগুলো দেখুন।")+'<div class="package-grid">'+(cards||'<div class="panel empty-state">কোনো প্যাকেজ পাওয়া যায়নি।</div>')+'</div><div class="notice">প্যাকেজ পরিবর্তনের অনুরোধ ISP অনুমোদন করার পর কার্যকর হবে।</div>';
 document.querySelectorAll("[data-package]").forEach(function(b){b.addEventListener("click",async function(){if(!confirm("এই প্যাকেজে পরিবর্তনের অনুরোধ পাঠাবেন?"))return;b.disabled=true;try{var out=await api("/customer/packages/change",{method:"POST",body:JSON.stringify({package_id:Number(b.dataset.package)})});toast(out.message||"অনুরোধ জমা হয়েছে।");}catch(e){toast(e.message);b.disabled=false;}});});
}
async function renderTickets() {
 var list=await api("/customer/tickets");
 var rows=list.map(function(t){var status=String(t.status||"open").toLowerCase();var label=status==="closed"?"বন্ধ":status==="in_progress"?"চলমান":"খোলা";return "<tr><td>#"+esc(t.id)+"</td><td>"+esc(t.subject)+"</td><td><span class='status-pill "+(status==="closed"?"off":status==="in_progress"?"pending":"") +"'>"+label+"</span></td><td>"+date(t.date)+"</td></tr>";}).join("");
 $("portalContent").innerHTML=heading("সাপোর্ট টিকিট","ইন্টারনেট সংক্রান্ত সমস্যায় আপনার ISP-কে জানান।")+
 '<div class="two-col"><section class="panel ticket-form"><h3>নতুন টিকিট</h3><form id="ticketForm"><label for="ticketSubject">বিষয়</label><input id="ticketSubject" maxlength="150" required placeholder="সমস্যার সংক্ষিপ্ত বিবরণ"><label for="ticketMessage">বিস্তারিত</label><textarea id="ticketMessage" maxlength="2000" placeholder="সমস্যাটি বিস্তারিত লিখুন"></textarea><button class="primary-btn" type="submit">টিকিট জমা দিন</button></form></section>'+panel("আপনার টিকিট",'<div class="table-wrap"><table><thead><tr><th>নম্বর</th><th>বিষয়</th><th>অবস্থা</th><th>তারিখ</th></tr></thead><tbody>'+(rows||'<tr><td colspan="4" class="empty-state">এখনো কোনো টিকিট নেই।</td></tr>')+'</tbody></table></div>')+'</div>';
 $("ticketForm").addEventListener("submit",async function(e){e.preventDefault();var btn=this.querySelector("button");btn.disabled=true;try{var out=await api("/customer/tickets",{method:"POST",body:JSON.stringify({subject:$("ticketSubject").value,message:$("ticketMessage").value})});toast(out.message||"টিকিট জমা হয়েছে।");await renderTickets();}catch(err){toast(err.message);btn.disabled=false;}});
}
async function renderSupport() {
 var list=await api("/customer/support-numbers");
 var cards=list.map(function(s){return '<article class="package-card"><h3>'+esc(s.name||"ISP Support")+'</h3><div class="package-price" style="font-size:20px">'+esc(s.phone)+'</div><p>'+(s.start_time||s.end_time?esc(s.start_time||"")+" – "+esc(s.end_time||""):"সাপোর্ট যোগাযোগ নম্বর")+"</p><a class=\"text-link\" href=\"tel:"+esc(s.phone)+"\">কল করুন →</a></article>";}).join("");
 $("portalContent").innerHTML=heading("সাপোর্ট নম্বর","আপনার ISP অফিসে সরাসরি যোগাযোগ করুন।")+(cards?'<div class="package-grid">'+cards+'</div>':'<div class="panel empty-state">আপনার ISP এখনো সাপোর্ট নম্বর যোগ করেনি।</div>');
}
document.addEventListener("click",function(e){
 var nav=e.target.closest("[data-view]");if(nav){e.preventDefault();navigate(nav.dataset.view);return;}
 var retry=e.target.closest("[data-action='retry']");if(retry)navigate(currentView);
});
$("loginForm").addEventListener("submit",login);
$("togglePassword").addEventListener("click",function(){var p=$("loginPassword");p.type=p.type==="password"?"text":"password";this.textContent=p.type==="password"?"দেখুন":"লুকান";});
$("logoutButton").addEventListener("click",logout);
$("menuToggle").addEventListener("click",function(){$("portalSidebar").classList.toggle("open");});
document.addEventListener("visibilitychange",function(){if(!document.hidden){resumePendingPayment();}});
if(accessToken){showPortal();navigate("dashboard").then(resumePendingPayment);}else{showLogin("");}
})();