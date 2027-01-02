/* What members do on their own phone (joining form, their own page, check-in, booking), classes, memberships that go on or pause, bringing members in from a file, and staff. app.js hands over its helpers as `x`. */
import{dayName,endOf,guessColumns,isFrozen,isMonthFirst,noticeDue,owing,readDate,readTable,timetable}from'./member-rules.js';
import{WEEK,plusDays}from'./trainer-rules.js';
import{qrcode}from'./qr.js';

export function clubApp(x){
const{esc,$,all,info,one,One,openSheet,closeSheet,toast,render,refresh,view,initials,short,nice,first,money,cur,tdy,addDays,isT,api,call,run,tryRun,saveSure,sendLink,howFor,inIndia,helper,G,setLine,fieldLine,group,people,popTop,refuse,fmtPhone,setting}=x;
const S=()=>x.state(),set=()=>S().settings,me=()=>x.me(),on=k=>set()[k]==='Yes';
const client=id=>all().find(c=>c.id===id);
const clock=t=>{const[h,m]=t.split(':').map(Number);return(h%12||12)+(m?':'+String(m).padStart(2,'0'):'')+(h>=12?' PM':' AM')};
const nearDay=d=>d===tdy()?'Today':d===addDays(tdy(),1)?'Tomorrow':dayName(d)+', '+short(d);
const btn=(act,label,cls='',more='')=>'<button class="btn '+cls+'" type="button" data-cl="'+act+'" '+more+'>'+label+'</button>';
const ofId=id=>'data-id="'+esc(id)+'"';
const err='<p class="err" id="eerr" role="alert" hidden></p>';
const failed=e=>{if(!x.gates.includes(e.code))toast(e.message)};
/* Account calls that are not about the sheet. A lost sign-in opens its own screen. */
const ask=(path,body)=>api(path,body).catch(e=>{if(x.gates.includes(e.code))x.gate(e.code);throw e});

/* ---------- links and QR codes ---------- */
const links=(body={})=>x.demo?Promise.resolve({code:'demo23456789',key:'sample'}):ask('/api/links',body);
const origin=()=>location.origin;
function qrSvg(text){
  const q=qrcode(0,'M');q.addData(text);q.make();
  const n=q.getModuleCount();let d='';
  for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))d+='M'+(c+4)+' '+(r+4)+'h1v1h-1z';
  return '<svg class="qr" viewBox="0 0 '+(n+8)+' '+(n+8)+'" role="img" aria-label="QR code" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h'+(n+8)+'v'+(n+8)+'H0z"/><path fill="#000" d="'+d+'"/></svg>';
}
const POSTER={
  join:()=>({title:'Joining form',big:'Join '+G(),small:'Scan with your phone camera and fill in the form.'}),
  in:()=>({title:'Check-in poster',big:'Scan to check in',small:'Open your phone camera and point it here.'}),
};
let shown={url:'',big:'',small:''};
function poster(kind){
  links().then(({code})=>{
    const p=POSTER[kind](),url=origin()+'/'+kind+'/'+code;shown={url,...p};
    openSheet('<div class="mini">'+popTop(p.title)+qrSvg(url)+'<p class="url">'+esc(url.replace(/^https?:\/\//,''))+'</p>'+(x.demo?'<p class="sub chg-note">This is a sample. Your own code comes with your own account.</p>':'')+
      '<div class="sact">'+btn('copy','Copy link')+btn('print','Print','hot')+'</div></div>','pop');
  }).catch(failed);
}
function print(){
  $('#poster')?.remove();
  const el=document.createElement('div');el.id='poster';
  el.innerHTML='<b>'+esc(G())+'</b><h1>'+esc(shown.big)+'</h1>'+qrSvg(shown.url)+'<p>'+esc(shown.small)+'</p>';
  document.body.append(el);
  window.addEventListener('afterprint',()=>el.remove(),{once:true});
  window.print();
}
const copy=text=>(navigator.clipboard?navigator.clipboard.writeText(text):Promise.reject()).then(()=>toast('Link copied'),()=>toast('Press and hold the link to copy it'));
/* One member's own page: the message with its link. */
function ownPage(id){
  const c=client(id);if(!c)return;
  links({member:id}).then(({code,key})=>{
    const url=origin()+'/m/'+code+'/'+encodeURIComponent(id)+'/'+key,does=[isT()?'your plan and sessions':'your plan','what is due',...(on('selfBook')?['free times to book']:[])];
    shown={url};
    const l=sendLink(c,`Hi ${first(c.name)},\n\nHere is your own page at *${G()}*. It shows ${does.slice(0,-1).join(', ')} and ${does.at(-1)}:\n${url}\n\nIt is only for you, so please do not pass it on.`);
    openSheet('<div class="mini">'+popTop(first(c.name)+'\'s page')+qrSvg(url)+'<p class="sub chg-note">'+esc(first(c.name))+' can scan this now, or get the link. Anybody with the link can see this page.</p>'+
      '<a class="btn block wa'+l.cls+'" '+l.attrs+'>'+l.icon+'Send the link</a><div class="sact"><a class="btn" target="_blank" rel="noopener" href="'+esc(url)+'">Look at it</a>'+btn('copy','Copy link')+'</div></div>','pop');
  }).catch(failed);
}

/* ---------- the page with everything members can do themselves ---------- */
const flip=(k,label,sub)=>'<button class="set sw" type="button" role="switch" data-cl="flip" data-key="'+k+'" aria-checked="'+on(k)+'"><span>'+label+(sub?'<small>'+sub+'</small>':'')+'</span><em class="tog"></em></button>';
const line=(act,label,value='',sub='')=>setLine('data-cl="'+act+'"',label,value,sub);
function online(){
  const who=one()+'s',t=isT(),mine=!helper();
  const part=(k,title,rows,foot)=>mine||on(k)?group(title,rows.filter(Boolean),foot):'';
  return '<h1>'+One()+'s online</h1><div class="settings"><p class="sub" style="margin:0 0 20px">Pages your '+who+' open on their own phone, without an app or a password.'+(mine?' Each one is off until you turn it on.':'')+'</p>'+
    part('joinForm','Joining form',[mine&&flip('joinForm','New '+who+' can fill in a form'),mine&&on('joinForm')&&setLine('data-field="waiver"','Waiver to sign',set().waiver?'Added':'None'),on('joinForm')&&line('join','Link and QR code')],'What they send waits on Home until you add them. Nobody gets into your sheet by themselves.')+
    part('pages','A page for each '+one(),[mine&&flip('pages','Show '+who+' their own page')],'It shows their plan, what is due and your payment link, and lets them ask to leave. '+(on('pages')?'Send it from their card: open a '+one()+' and tap '+One()+' page.':''))+
    part('selfBook',t?'Booking sessions':'Booking classes',[mine&&flip('selfBook',t?'Clients can book free times':'Members can book classes'),...(t&&mine&&on('selfBook')?['bookDays','bookHours','bookMins'].map(fieldLine):[]),!t&&setLine('href="#classes"','Classes',S().classes?String(running().length):'Add one','','a')],
      'They book on their own page'+(on('selfBook')&&!on('pages')?', so turn that on too. ':'. ')+(t?'Times you already teach are never offered, and your cancel notice counts.':'A full class has a waiting list that moves up by itself.'))+
    part('qrIn','Check-in by phone',[mine&&flip('qrIn','Check in with a QR code'),on('qrIn')&&line('in','Poster for the door'),setLine('href="#attendance"','Who came','','','a')],'Hang the poster at the door. '+One()+'s scan it, and you see who came. It is for your records: a scan does not prove that somebody is really there.')+
    (mine?group('Safety',[line('fresh','Change all links')],'If a link got into the wrong hands. Old links and printed QR codes stop working.'):'')+'</div>';
}
function freshCard(){
  openSheet('<div class="mini">'+popTop('Change all links?')+'<p class="sub chg-note">Every '+one()+' needs their page sent again, and you print your posters again. The old ones stop working at once.</p>'+btn('fresh-yes','Yes, change them','hot block')+'<button class="btn block" data-act="close">No, keep them</button></div>','pop');
}

/* ---------- on Home and in Reminders ---------- */
const card=(title,n,rows,sub='')=>'<section class="card"><h2>'+title+' <small>'+n+'</small></h2>'+(sub?'<p class="sub">'+sub+'</p>':'')+'<div class="list">'+rows+'</div></section>';
const who=(c,text)=>'<span class="av '+c.st+'">'+esc(initials(c.name))+'</span><button class="who bare" data-open="'+esc(c.id)+'"><b>'+esc(c.name)+'</b><span>'+esc(text)+'</span></button>';
const leavers=()=>all().filter(c=>c.leaveAsked&&!c.leaveTold&&c.leaving);
const leaverCard=()=>{const l=leavers();return l.length?card('Want to leave',l.length,l.map(c=>'<div class="row">'+who(c,'Last day '+short(endOf(c)))+btn('bye','Confirm','sm',ofId(c.id))+'</div>').join(''),'They asked on their own page. Tell them it is done.'):''};
function homeCards(){
  const asks=S().requests||[],today=isT()||!S().classes?[]:timetable(S().classes,S().bookings||[],tdy(),tdy());
  const out=(asks.length?card('Want to join',asks.length,asks.slice(0,5).map(r=>'<div class="row"><span class="av">'+esc(initials(r.name))+'</span><button class="who bare" data-cl="ask" '+ofId(r.id)+'><b>'+esc(r.name)+'</b><span>'+esc(r.plan+' · from '+short(r.start))+'</span></button>'+btn('ask','Look','sm',ofId(r.id))+'</div>').join('')+(asks.length>5?'<p class="empty">And '+(asks.length-5)+' more.</p>':'')):'')+
    leaverCard()+(today.length?card('Classes today','<a href="#classes">All classes</a>',today.map(classRow).join('')):'');
  return out?'<div class="grid two">'+out+'</div>':'';
}
/* UK rules on subscriptions ask for these, see noticeDue in member-rules.js. */
const notices=()=>set().country==='GB'?all().filter(c=>noticeDue(c,tdy())):[];
const RULES_UK='https://assets.publishing.service.gov.uk/media/6b198c6032c9f5eec411ecb6/subscription-contracts-rules-guidance.pdf';
function remindCards(){
  const l=notices();
  return leaverCard()+(l.length?card('Membership notices',l.length,l.slice(0,30).map(c=>'<div class="row">'+who(c,cur()+money(c.amount)+' · renews '+short(addDays(c.expiry,1)))+btn('notice','Send','sm',ofId(c.id))+'</div>').join(''),'UK subscription rules ask for a reminder about every six months, and before a yearly plan starts again. <a href="'+RULES_UK+'" target="_blank" rel="noopener">Read the rules</a>'):'');
}
/* A message that changes something once it was opened: a leaving confirmed, a notice sent. By text or email, because those can be kept and shown later. */
function tellCard(c,title,text,done){
  const ways=['Text',...(c.email?['Email']:[]),...(inIndia()||done==='told'?['WhatsApp']:[])];
  openSheet('<div class="mini">'+popTop(title)+'<pre class="rep">'+esc(text.replace(/\*/g,''))+'</pre>'+ways.map(h=>{const l=sendLink(c,text,h);return '<a class="btn block wa'+l.cls+'" '+l.attrs+' data-cl="'+done+'" '+ofId(c.id)+'>'+l.icon+'Send by '+(h==='WhatsApp'?h:h.toLowerCase())+'</a>'}).join('')+'</div>','pop');
}
const byeText=c=>`Hi ${first(c.name)},\n\nYour *${c.plan}* membership at *${G()}* ends on *${nice(endOf(c))}*, as you asked. ${c.payment==='Paid'?'There is nothing more to pay.':`Still open: *${cur()}${money(owing(c))}*. After that there is nothing more to pay.`}\n\nThank you for training with us.`;
const noticeText=c=>`Hi ${first(c.name)},\n\nA reminder about your membership at *${G()}*. Your *${c.plan}* plan renews by itself and costs *${cur()}${money(c.amount)}* every ${c.months===1?'month':c.months===12?'year':c.months+' months'}. The next payment is on *${nice(addDays(c.expiry,1))}*.\n\nIf you want to end it, reply to this message${on('pages')?' or use your own page':''} before that day.`;

/* ---------- somebody who wants to join ---------- */
function askCard(id){
  const r=(S().requests||[]).find(r=>r.id===id);if(!r)return;
  const f=(a,b)=>b?'<dt>'+a+'</dt><dd>'+esc(b)+'</dd>':'';
  openSheet('<div class="mini">'+popTop(r.name)+'<dl class="dl" style="margin:0 4px">'+f('Phone',fmtPhone(r.phone))+f('Email',r.email)+f('Plan',r.plan)+f('Starts',nice(r.start))+f('Emergency',[r.contact,r.contactPhone].filter(Boolean).join(', '))+f('Note',r.note)+(r.signedOn?f('Waiver','Signed by '+r.signed+' on '+nice(r.signedOn)):'')+f('Sent',nice(r.date))+'</dl>'+
    btn('accept','Add as '+one(),'hot block',ofId(id))+btn('decline','Say no','block quiet',ofId(id)+' style="color:var(--red)"')+'</div>','pop');
}
function accept(id){
  const r=(S().requests||[]).find(r=>r.id===id);if(!r)return;
  const note=[r.contact&&'Emergency: '+[r.contact,r.contactPhone].filter(Boolean).join(' '),r.note].filter(Boolean).join('. '),p=S().plans.find(p=>p.name===r.plan)||S().plans[0];
  x.openForm({plan:p.name,start:r.start,payment:'Pending',draft:{name:r.name,phone:x.localPhone(r.phone,set().cc||'91'),email:r.email,amount:p.price,notes:note,join:r.id}});
}

/* ---------- one membership: goes on, paused, or ends ---------- */
function memberLines(c){
  const f=(a,b)=>b?'<dt>'+a+'</dt><dd>'+esc(b)+'</dd>':'';
  return f('Renews by itself',c.rolling?'Yes':'')+f('Frozen',c.frozenUntil&&c.frozenUntil>=tdy()?short(c.frozenFrom)+' to '+short(c.frozenUntil):'')+f('Last day',c.leaving?nice(endOf(c)):'')+f('Email',c.email)+f('Waiver signed',c.waiver?nice(c.waiver):'')+
    (c.autoRef?f('Collects by itself',c.autoState||'Waiting'):'');
}
const memberButtons=c=>(on('pages')?btn('page',One()+' page','sm',ofId(c.id)):'')+btn('ship','Freeze or leave','sm'+(on('pages')?'':' full'),ofId(c.id));
/* Everything the form does not show, so one thing can be changed through the same save. */
const asForm=c=>({id:c.id,name:c.name,phone:c.phone,plan:c.plan,start:c.start,amount:c.amount,payment:c.payment,notes:c.notes,rolling:!!c.rolling,...(isT()?{days:c.days,time:c.time}:{})});
function ship(id){
  const c=client(id);if(!c)return;
  const t=tdy(),froze=c.frozenUntil&&c.frozenUntil>=t,gone=c.st==='expired',pack=isT()&&c.total;
  openSheet('<div class="mini">'+popTop(first(c.name)+'\'s membership')+
    '<div class="group">'+(pack?'':'<button class="cell" type="button" role="switch" data-cl="roll" '+ofId(id)+' aria-checked="'+!!c.rolling+'"><span>Renews by itself</span><em class="tog"></em></button>')+
    '<div class="chg"><span>'+(c.leaving?'Last day':c.rolling?'Next payment':'Valid till')+'</span><b>'+esc(nice(c.leaving?endOf(c):c.rolling?addDays(c.expiry,1):c.expiry))+'</b></div>'+(froze?'<div class="chg"><span>Frozen</span><b>'+esc(short(c.frozenFrom)+' to '+short(c.frozenUntil))+'</b></div>':'')+'</div>'+
    (c.leaving&&!c.leaveTold?btn('bye','Confirm it to '+esc(first(c.name)),'hot block',ofId(id)):'')+
    (gone&&!c.rolling?'':'<div class="sact">'+(froze?btn('thaw','End the freeze','',ofId(id)):btn('freeze','Freeze','',ofId(id)))+(c.leaving?btn('stay','They stay','',ofId(id)):btn('leave','They leave','',ofId(id)))+'</div>')+
    collectPart(c)+'<button class="btn block quiet" data-open="'+esc(id)+'">Back</button></div>','pop');
}
/* A small card with one or two days to pick. */
function daysCard(title,note,fields,go,save){
  openSheet('<form class="mini" id="cdays" novalidate>'+popTop(title)+'<div class="group'+(fields.length>1?' half':'')+'">'+fields.map(([k,label,v])=>'<label class="cell'+(fields.length>1?' up':'')+'" for="d-'+k+'"><span>'+label+'</span><input id="d-'+k+'" type="date" value="'+esc(v)+'"></label>').join('')+'</div><p class="sub chg-note">'+note+'</p>'+err+'<button class="btn hot block" id="e-go" type="submit">'+go+'</button></form>','pop');
  $('#cdays').onsubmit=e=>{e.preventDefault();save(Object.fromEntries(fields.map(([k])=>[k,$('#d-'+k).value])))};
}
/* The rules answer at once: a day that does not work keeps the card open, with the reason. */
function change(id,what,args,msg){
  const b=$('#cdays #e-go');if(b)b.disabled=true;
  return run('changeMember',[id,what,args]).then(()=>{if(msg)toast(msg);return true},e=>{if($('#cdays')){b.disabled=false;refuse(e.message)}else failed(e);return false});
}
function freezeCard(id){
  const c=client(id),t=tdy(),from=c.start>t?c.start:t;
  daysCard('Freeze','The end date moves on by as many days. '+(c.rolling?'Nothing is due while they are away.':''),[['from','First day',from],['until','Last day',addDays(from,13)]],'Freeze',a=>change(id,'freeze',a,'Frozen till '+short(a.until)).then(ok=>ok&&ship(id)));
}
function leaveCard(id){
  const c=client(id),end=c.expiry>tdy()?c.expiry:tdy();
  daysCard('Last day','No new period starts after this day. They stay in your sheet.',[['on','Last day',end]],'Save',a=>change(id,'leave',a,'Saved').then(ok=>ok&&ship(id)));
}

/* ---------- collecting by itself, with the gym's own Stripe or GoCardless ---------- */
let how=null; // { by, test } once asked
const canCollect=()=>!x.demo&&!helper()&&!!(me()&&me().collect);
const askHow=()=>ask('/api/collect',{do:'status'}).then(d=>{how=d;return d});
function collectPart(c){
  if(!canCollect()||!how||!how.by||!c.rolling||c.leaving&&!c.autoRef)return '';
  const by=how.by==='stripe'?'card':'Direct Debit';
  return c.autoRef?'<p class="sub chg-note">Collected by '+by+': '+esc(c.autoState||'Waiting')+'</p><div class="sact">'+btn('auto-check','Check now','',ofId(c.id))+btn('auto-stop','Stop collecting','',ofId(c.id)+' style="color:var(--red)"')+'</div>':btn('auto-start','Collect by '+by+' each period','block',ofId(c.id));
}
function auto(job,id,b){
  b.disabled=true;
  return ask('/api/collect',{do:job,member:id}).then(({url,data})=>{
    x.take(data);const c=client(id);
    if(!url){toast(job==='stop'?'Collecting stopped':'Up to date');return ship(id)}
    const l=sendLink(c,`Hi ${first(c.name)},\n\nPlease set up the payments for your *${c.plan}* membership at *${G()}* here. It is *${cur()}${money(c.amount)}* every ${c.months===1?'month':c.months===12?'year':c.months+' months'}:\n${url}`);
    shown={url};
    openSheet('<div class="mini">'+popTop('Send this to '+first(c.name))+'<p class="sub chg-note">Nothing is collected until they agree on that page. The link works for about a day.</p><a class="btn block wa'+l.cls+'" '+l.attrs+'>'+l.icon+'Send the link</a>'+btn('copy','Copy link','block')+'</div>','pop');
  }).catch(e=>{b.disabled=false;failed(e)});
}
function collectCard(){
  askHow().then(d=>{
    if(d.by)return openSheet('<div class="mini">'+popTop('Collect by itself')+'<div class="group"><div class="chg"><span>Connected</span><b>'+(d.by==='stripe'?'Stripe':'GoCardless')+(d.test?' (test)':'')+'</b></div></div><p class="sub chg-note">Open a '+one()+' whose plan renews by itself and tap Freeze or leave, then Collect. The money goes straight to your own account.</p>'+btn('collect-off','Disconnect','block quiet','style="color:var(--red)"')+'</div>','pop');
    openSheet('<form class="mini" id="ckey" novalidate>'+popTop('Collect by itself')+'<div class="seg"><button type="button" data-by="stripe" aria-pressed="true">Stripe</button><button type="button" data-by="gocardless" aria-pressed="false"'+(set().cur==='£'?'':' disabled')+'>GoCardless</button></div>'+
      '<label class="group" for="k-v"><input class="one" id="k-v" type="password" autocomplete="off" spellcheck="false" aria-label="Secret key" placeholder="Secret key"></label><p class="sub chg-note" id="k-how"></p>'+err+'<button class="btn hot block" id="e-go" type="submit">Connect</button></form>','pop');
    let by='stripe';
    const say=()=>{$('#k-how').textContent=by==='stripe'?'In Stripe open Developers, API keys, and create a restricted key that may write Checkout Sessions, Customers, Subscriptions, Products and Prices, and read Invoices.':'In GoCardless open Developers, Create access token, with read-write access. It is for Bacs Direct Debit in pounds.'};say();
    document.querySelectorAll('[data-by]').forEach(b=>b.onclick=()=>{by=b.dataset.by;document.querySelectorAll('[data-by]').forEach(o=>o.setAttribute('aria-pressed',o===b));say()});
    $('#ckey').onsubmit=e=>{e.preventDefault();const b=$('#e-go'),key=$('#k-v').value.trim();if(!key)return refuse('Please paste the key.',$('#k-v'));
      b.disabled=true;ask('/api/collect',{do:'connect',by,key}).then(d=>{how=d;toast('Connected');closeSheet();refresh()},e=>{b.disabled=false;refuse(e.message)})};
  }).catch(failed);
}

/* ---------- classes ---------- */
const running=()=>(S().classes||[]).filter(k=>!k.until);
let day='';
const classRow=k=>{const full=k.booked.length>=k.places;return '<button class="row slot" data-cl="class" '+ofId(k.id)+' data-date="'+k.date+'"><span class="tm"><b>'+esc(clock(k.time).split(' ')[0])+'</b>'+clock(k.time).split(' ')[1]+'</span><span class="who"><b>'+esc(k.name)+'</b><span>'+k.minutes+' minutes'+(k.waiting.length?' · '+k.waiting.length+' waiting':'')+'</span></span><span class="pill '+(full?'p-soon':'p-active')+'">'+k.booked.length+' of '+k.places+'</span></button>'};
function classes(){
  const t=tdy(),d=day&&day>=addDays(t,-7)&&day<=addDays(t,20)?day:t,from=d<t?addDays(t,-7):addDays(t,Math.floor((Date.parse(d)-Date.parse(t))/864e5/7)*7),list=timetable(S().classes||[],S().bookings||[],from,addDays(from,6)),now=list.filter(k=>k.date===d);
  if(!(S().classes||[]).length)return '<h1>Classes</h1><section class="card" style="margin-top:16px"><h2>Your week of classes</h2><p class="sub">Add each class once. It comes back every week, with its places and a waiting list.</p>'+btn('class-new','Add a class','hot block')+'</section>';
  const arrow=(n,label,path,off)=>'<button class="x" data-cl="day" data-day="'+addDays(from,n)+'" aria-label="'+label+'"'+(off?' disabled':'')+'><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg></button>';
  return '<h1>Classes</h1><section class="card week"><div class="week-top">'+arrow(-7,'Week before','M14 6l-6 6 6 6',from<t)+'<b>'+esc(short(from))+' to '+esc(short(addDays(from,6)))+'</b>'+arrow(7,'Week after','M10 6l6 6-6 6',from>=addDays(t,14))+'</div><div class="days">'+
    Array.from({length:7},(_,i)=>{const w=addDays(from,i),n=list.filter(k=>k.date===w).length;return '<button data-cl="day" data-day="'+w+'"'+(w===t?' class="now"':'')+' aria-pressed="'+(w===d)+'" aria-label="'+esc(nearDay(w))+', '+n+(n===1?' class':' classes')+'"><span>'+dayName(w)+'</span><b>'+Number(w.slice(8))+'</b><em>'+(n||'')+'</em></button>'}).join('')+'</div></section>'+
    '<section class="card" style="margin-top:16px"><h2>'+esc(nearDay(d))+' <small>'+(now.length?now.length+(now.length===1?' class':' classes'):'')+'</small></h2><div class="list">'+(now.map(classRow).join('')||'<p class="empty">No classes on this day.</p>')+'</div>'+(helper()?'':'<div class="actions" style="margin-top:10px">'+btn('class-new','Add a class','sm')+(on('selfBook')?'':'<a class="btn sm" href="#online">Let members book</a>')+'</div>')+'</section>';
}
const klass=(id,date)=>timetable(S().classes||[],S().bookings||[],date,date).find(k=>k.id===id);
function classCard(id,date){
  const k=klass(id,date);if(!k)return;
  const past=date<=tdy(),at=ofId(id)+' data-date="'+date+'"';
  const person=b=>'<div class="row"><button class="who bare" data-open="'+esc(b.client)+'"><b>'+esc(b.name)+'</b><span>'+(b.status==='Waiting'?'Waiting':b.status==='Came'?'Came':'Booked')+'</span></button>'+(past&&b.status!=='Waiting'?btn('came',b.status==='Came'?'Undo':'Came','sm'+(b.status==='Came'?'':' ink'),at+' data-b="'+esc(b.id)+'" data-to="'+(b.status==='Came'?'Booked':'Came')+'"'):'')+btn('unbook','Remove','sm',at+' data-b="'+esc(b.id)+'"')+'</div>';
  openSheet('<h2>'+esc(k.name)+'</h2><p class="sub" style="margin:6px 0 10px">'+esc(nearDay(date)+', '+clock(k.time))+', '+k.minutes+' minutes. '+k.booked.length+' of '+k.places+' places taken.</p><div class="list">'+([...k.booked,...k.waiting].map(person).join('')||'<p class="empty">Nobody has booked yet.</p>')+'</div><div class="sact">'+btn('pick',k.booked.length>=k.places?'Add to the waiting list':'Add a member','hot full',at)+(helper()?'':btn('class-edit','Edit class','',at)+btn('class-stop','Stop class','',at+' style="color:var(--red)"'))+'</div>');
}
function classForm(id){
  const k=(S().classes||[]).find(k=>k.id===id)||{name:'',day:dayName(day||tdy()),time:'18:00',minutes:45,places:12};
  openSheet('<form class="mini" id="cform" novalidate>'+popTop(id?'Edit class':'New class')+'<div class="group"><label class="cell" for="k-name"><span>Name</span><input id="k-name" maxlength="60" autocomplete="off" autocapitalize="words" placeholder="Spin" value="'+esc(k.name)+'"></label></div>'+
    '<div class="group"><div class="pick" role="group" aria-label="Day">'+WEEK.map(w=>'<button type="button" data-kd="'+w+'" aria-pressed="'+(w===k.day)+'" aria-label="'+w+'">'+w[0]+'</button>').join('')+'</div></div>'+
    '<div class="group"><label class="cell" for="k-time"><span>Starts</span><input id="k-time" type="time" value="'+esc(k.time)+'"></label><label class="cell" for="k-min"><span>Minutes</span><input id="k-min" type="number" inputmode="numeric" min="5" max="480" value="'+k.minutes+'"></label><label class="cell" for="k-places"><span>Places</span><input id="k-places" type="number" inputmode="numeric" min="1" max="1000" value="'+k.places+'"></label></div>'+err+'<button class="btn hot block" id="e-go" type="submit">Save class</button></form>','pop');
  document.querySelectorAll('[data-kd]').forEach(b=>b.onclick=()=>document.querySelectorAll('[data-kd]').forEach(o=>o.setAttribute('aria-pressed',o===b)));
  $('#cform').onsubmit=e=>{e.preventDefault();
    const f={id:id||'',name:$('#k-name').value.trim(),day:document.querySelector('[data-kd][aria-pressed=true]').dataset.kd,time:$('#k-time').value,minutes:Number($('#k-min').value),places:Number($('#k-places').value)};
    if(!f.name)return refuse('Please enter a name for the class.',$('#k-name'));
    if(!f.time)return refuse('Please pick a time.',$('#k-time'));
    if(!(Number.isInteger(f.minutes)&&f.minutes>=5&&f.minutes<=480))return refuse('Minutes must be from 5 to 480.',$('#k-min'));
    if(!(Number.isInteger(f.places)&&f.places>=1&&f.places<=1000))return refuse('Places must be a whole number.',$('#k-places'));
    if(!id)f.newId='C'+tdy().slice(2).replace(/-/g,'')+'-'+String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000);
    const b=$('#e-go');b.disabled=true;
    saveSure('saveClass',[f]).then(()=>{closeSheet();toast('Class saved')},e=>{b.disabled=false;refuse(e.message)});
  };
}
const pickRows=(q='')=>{const k=q.trim().toLowerCase(),d=k.replace(/\D/g,''),l=all().filter(c=>c.st!=='expired'&&(!k||c.name.toLowerCase().includes(k)||d&&c.phone.includes(d))).sort((a,b)=>a.name.localeCompare(b.name));return l.slice(0,40).map(c=>'<button class="row" type="button" data-cl="book" '+ofId(c.id)+'><span class="av '+c.st+'">'+esc(initials(c.name))+'</span><span class="who"><b>'+esc(c.name)+'</b><span>'+esc(c.plan)+'</span></span></button>').join('')+(l.length>40?'<p class="empty">Type a name to see more.</p>':'')||'<p class="empty">Nobody found.</p>'};
let into=null;
function pickCard(id,date){into={id,date};openSheet('<div class="mini pickwho">'+popTop('Who is coming?')+'<label class="group" for="b-q"><input class="one" id="b-q" type="search" autocomplete="off" placeholder="Search name or phone" aria-label="Search members"></label><div class="list" id="b-list">'+pickRows()+'</div></div>','pop')}

/* ---------- members from a file ---------- */
const importHint=()=>helper()?'':'<div class="actions">'+btn('import','Bring in '+one()+'s from a file','sm')+'</div>';
const FIELDS=[['name','Name'],['first','First name'],['last','Last name'],['phone','Phone'],['email','Email'],['plan','Plan'],['start','Start date'],['expiry','End date'],['amount','Amount'],['payment','Paid or not'],['notes','Notes']];
let bring=null; // { head, rows, at, us }
function importCard(){
  openSheet('<form class="mini" id="imp" novalidate>'+popTop('Bring in your '+one()+'s')+'<p class="sub chg-note">Save your old list as a CSV file and pick it here, or copy the rows from a spreadsheet and paste them. The first row should hold the headings.</p>'+
    '<label class="btn block" for="i-file">Pick a CSV file<input class="vh" id="i-file" type="file" accept=".csv,.tsv,.txt,text/csv,text/plain"></label><label class="group" for="i-text"><textarea id="i-text" rows="6" placeholder="Or paste here" aria-label="Paste your list"></textarea></label>'+err+'<button class="btn hot block" id="e-go" type="submit">Next</button></form>','pop');
  const go=text=>{
    let rows=readTable(text);
    if(/^PK/.test(text))return refuse('That is an Excel file. In Excel choose Save as, CSV, and pick that one.');
    if(rows.length<1)return refuse('There is nothing in it yet.',$('#i-text'));
    let head=rows[0],at=guessColumns(head);
    if(at.name===undefined&&at.first===undefined&&head.some(h=>/\d{6}/.test(h.replace(/\D/g,'')))){head=head.map((_,i)=>'Column '+(i+1));at={name:0};at.phone=rows[0].findIndex(h=>h.replace(/\D/g,'').length>7)}else rows=rows.slice(1);
    if(!rows.length)return refuse('Only the headings are there. Paste the rows below them too.',$('#i-text'));
    const days=rows.flatMap(r=>[at.start,at.expiry].filter(i=>i>=0).map(i=>r[i]));
    bring={head,rows,at,us:isMonthFirst(days,set().country==='US')};matchCard();
  };
  $('#i-file').onchange=e=>{const f=e.target.files[0];if(!f)return;if(f.size>3e6)return refuse('That file is too big.');if(/\.xlsx?$/i.test(f.name))return refuse('That is an Excel file. In Excel choose Save as, CSV, and pick that one.');f.text().then(go,()=>refuse('Could not read that file.'))};
  $('#imp').onsubmit=e=>{e.preventDefault();go($('#i-text').value)};
}
const monthsOf=p=>/year|annual|12/i.test(p)?12:/quarter|\b3\b/i.test(p)?3:/half|\b6\b/i.test(p)?6:1;
/* One row of the file as the server wants it. */
function readRow(r){
  const{at,us}=bring,v=k=>at[k]>=0?String(r[at[k]]??'').trim():'',plan=v('plan'),amount=v('amount').replace(/[^\d.]/g,''),paid=v('payment');
  return{name:(v('name')||[v('first'),v('last')].filter(Boolean).join(' ')).slice(0,80),phone:v('phone'),email:v('email'),plan,months:monthsOf(plan),start:readDate(v('start'),us),expiry:readDate(v('expiry'),us),amount,payment:/un ?paid|not paid|\bdue\b|pending|overdue|owe|^no?$|^false$|fail/i.test(paid)?'Pending':'Paid',notes:v('notes').slice(0,500)};
}
const good=f=>f.name&&x.phoneOf(f.phone).length>=10&&x.phoneOf(f.phone).length<=15;
function matchCard(){
  const{head,rows,at,us}=bring,list=rows.map(readRow),fine=list.filter(good),dates=at.start>=0||at.expiry>=0;
  openSheet('<form class="mini" id="match" novalidate>'+popTop('Is this right?')+'<div class="group match">'+FIELDS.filter(([k])=>!(k==='first'||k==='last')||at.name===undefined||at.name<0).map(([k,label])=>'<label class="cell" for="m-'+k+'"><span>'+label+'</span><select id="m-'+k+'" data-col="'+k+'"><option value="-1">Not in my file</option>'+head.map((h,i)=>'<option value="'+i+'"'+(at[k]===i?' selected':'')+'>'+esc(h||'Column '+(i+1))+'</option>').join('')+'</select></label>').join('')+
    (dates?'<button class="cell" type="button" role="switch" id="m-us" aria-checked="'+us+'"><span>Dates start with the month</span><em class="tog"></em></button>':'')+'</div>'+
    '<div class="group">'+(fine.slice(0,3).map(f=>'<div class="chg"><span>'+esc([f.plan||S().plans[0].name,f.expiry?'till '+nice(f.expiry):f.start?'from '+nice(f.start):'from today'].join(', '))+'</span><b style="font-size:17px">'+esc(f.name)+'</b><span>'+esc(fmtPhone(x.phoneOf(f.phone)))+'</span></div>').join('')||'<p class="empty" style="padding:14px 16px">No row has both a name and a phone number yet. Pick the right columns above.</p>')+'</div>'+
    (fine.length<list.length?'<p class="sub chg-note">'+(list.length-fine.length)+' of '+list.length+' rows have no name or no full phone number, and are left out.</p>':'')+err+'<button class="btn hot block" id="e-go" type="submit"'+(fine.length?'':' disabled')+'>Bring in '+people(fine.length)+'</button>'+btn('import','Go back','block')+'</form>','pop');
  document.querySelectorAll('[data-col]').forEach(s=>s.onchange=()=>{const y=$('#sheet').scrollTop;bring.at={...bring.at,[s.dataset.col]:Number(s.value)};if(Number(s.value)<0)delete bring.at[s.dataset.col];matchCard();$('#sheet').scrollTop=y});
  const sw=$('#m-us');if(sw)sw.onclick=()=>{bring.us=!bring.us;const y=$('#sheet').scrollTop;matchCard();$('#sheet').scrollTop=y};
  $('#match').onsubmit=e=>{e.preventDefault();bringIn(fine)};
}
/* In parts, because one save has a limit. A part that was saved stays saved, and doing it again leaves those people out. */
async function bringIn(list){
  const parts=[[]],sum={added:0,twins:0,odd:0};let size=0;
  for(const f of list){const n=new Blob([JSON.stringify(f)]).size+1;if(parts.at(-1).length>=80||size+n>15000){parts.push([]);size=0}parts.at(-1).push(f);size+=n}
  const say=n=>{openSheet('<div class="mini">'+popTop('Bringing them in')+'<div class="bar solo"><div><i style="--c:#ec4a22;width:'+(n/list.length*100).toFixed(0)+'%"></i></div></div><p class="sub chg-note" role="status">'+n+' of '+list.length+'. Keep this open.</p></div>','pop')};
  let done=0,why='';
  for(const p of parts){
    say(done);
    try{const d=await saveSure('importClients',[p]);for(const k in sum)sum[k]+=(d.brought||{})[k]||0;done+=p.length}catch(e){why=e.message;break}
  }
  openSheet('<div class="mini">'+popTop(why?'Not all of them':'They are in')+'<p class="sub chg-note">'+people(sum.added)+' added.'+(sum.twins?' '+people(sum.twins)+(sum.twins===1?' was':' were')+' there already.':'')+(sum.odd?' '+sum.odd+' could not be read.':'')+(why?' Then it stopped: '+esc(why)+' You can bring in the same file again: nobody is added twice.':'')+'</p><button class="btn hot block" data-act="close">Done</button></div>','pop');
}

/* ---------- staff ---------- */
function staffCard(list){
  if(x.demo)return toast('You can add staff once you use your own sheet');
  if(!list)return ask('/api/staff',{do:'list'}).then(staffCard,failed);
  openSheet('<form class="mini" id="sform" novalidate>'+popTop('Staff')+'<p class="sub chg-note">They sign in with their own Google account at '+esc(location.host)+' and tap Staff sign-in. They can add people, take payments, send reminders and mark who came. They cannot delete, change prices or settings, or open your sheet.</p>'+
    (list.length?'<div class="group">'+list.map(p=>'<div class="cell"><b class="grow">'+esc(p.name||p.email)+(p.name?'<small>'+esc(p.email)+'</small>':'')+'</b>'+btn('staff-off','Remove','sm','data-email="'+esc(p.email)+'"')+'</div>').join('')+'</div>':'')+
    '<div class="group"><label class="cell" for="s-name"><span>Name</span><input id="s-name" maxlength="60" autocomplete="off" autocapitalize="words" placeholder="Sam"></label><label class="cell" for="s-mail"><span>Gmail</span><input id="s-mail" type="email" inputmode="email" maxlength="200" autocomplete="off" autocapitalize="none" placeholder="sam@gmail.com"></label></div>'+err+'<button class="btn hot block" id="e-go" type="submit">Add</button></form>','pop');
  $('#sform').onsubmit=e=>{e.preventDefault();const b=$('#e-go'),email=$('#s-mail').value.trim();if(!email||!$('#s-mail').checkValidity())return refuse('Please enter the Google email address they will sign in with.',$('#s-mail'));
    b.disabled=true;ask('/api/staff',{do:'add',email,name:$('#s-name').value.trim()}).then(l=>{toast('Added');staffCard(l)},e=>{b.disabled=false;refuse(e.message)})};
}

/* ---------- lines in Settings ---------- */
function settings(){
  const t=isT(),go=(to,label,sub='')=>setLine('href="#'+to+'"',label,'',sub,'a');
  if(helper())return group('More',[...(S().classes?[go('classes','Classes')]:[]),go('online','QR codes and links')]);
  return group('For your '+one()+'s',[go('online',One()+'s online',t?'Form, pages, booking, check-in':'Joining form, pages, check-in'),...(t?[]:[go('classes','Classes')]),line('import','Bring in '+one()+'s from a file')])+
    group('Staff',[line('staff','People who help','','With their own sign-in')])+
    (canCollect()||me()&&me().autoEmail?group('By itself',[...(canCollect()?[line('collect','Collect payments')]:[]),...(me().autoEmail?[flip('autoEmail','Email reminders','To members who gave an address')]:[])]):'');
}

/* ---------- taps ---------- */
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-cl]');if(!t)return;
  const{cl,id,date,b}=t.dataset,act={
    flip(){const k=t.dataset.key,to=on(k)?'No':'Yes';t.setAttribute('aria-checked',to==='Yes');t.disabled=true;saveSure('saveSettings',[{[k]:{from:set()[k]||'',to}}]).then(()=>render(),e=>{t.disabled=false;t.setAttribute('aria-checked',on(k));failed(e)})},
    join:()=>poster('join'),in:()=>poster('in'),copy:()=>copy(shown.url),print,
    fresh:freshCard,'fresh-yes'(){t.disabled=true;links({fresh:true}).then(()=>{closeSheet();toast('All links are new')},e=>{t.disabled=false;failed(e)})},
    page:()=>ownPage(id),ship(){ship(id);if(canCollect()&&!how)askHow().then(()=>{if($('#sheet [data-cl=roll]'))ship(id)}).catch(()=>{})},
    roll(){const c=client(id);tryRun('saveClient',[{...asForm(c),rolling:!c.rolling}],c.rolling?'Ends on '+short(c.expiry):'Renews by itself');ship(id)},
    freeze:()=>freezeCard(id),leave:()=>leaveCard(id),
    thaw:()=>change(id,'unfreeze',{},'Welcome back').then(ok=>ok&&ship(id)),stay:()=>change(id,'stay',{},'They stay').then(ok=>ok&&ship(id)),
    bye(){const c=client(id);tellCard(c,'Confirm it',byeText(c),'told')},notice(){const c=client(id);tellCard(c,'Membership notice',noticeText(c),'noticed')},
    told:()=>setTimeout(()=>{tryRun('changeMember',[id,'told',{}]);closeSheet()},400),noticed:()=>setTimeout(()=>{tryRun('changeMember',[id,'noticed',{}]);closeSheet()},400),
    ask:()=>askCard(id),accept:()=>accept(id),
    decline(){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Tap again to say no';return}closeSheet();tryRun('declineRequest',[id],'Taken off the list')},
    'auto-start':()=>auto('start',id,t),'auto-check':()=>auto('check',id,t),
    'auto-stop'(){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Sure?';return}auto('stop',id,t)},
    collect:collectCard,'collect-off'(){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Sure? Running payments go on in your account';return}ask('/api/collect',{do:'disconnect'}).then(d=>{how=d;closeSheet();toast('Disconnected')},failed)},
    day(){day=t.dataset.day;const y=scrollY;render();scrollTo(0,y)},class:()=>classCard(id,date),'class-new':()=>classForm(''),'class-edit':()=>classForm(id),
    'class-stop'(){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Sure?';return}closeSheet();tryRun('stopClass',[id],'Class stopped')},
    came(){tryRun('markBooking',[b,t.dataset.to]);classCard(id,date)},
    unbook(){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Sure?';return}tryRun('markBooking',[b,'Cancelled'],'Taken off the class');classCard(id,date)},
    pick:()=>pickCard(id,date),
    book(){document.querySelectorAll('#b-list button').forEach(o=>{o.disabled=true});const{id:k,date:d}=into;saveSure('bookClass',[k,d,id]).then(()=>classCard(k,d),e=>{failed(e);classCard(k,d)})},
    import:importCard,staff:()=>staffCard(),
    'staff-off'(){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Sure?';return}ask('/api/staff',{do:'remove',email:t.dataset.email}).then(l=>{toast('Removed');staffCard(l)},failed)},
  }[cl];
  if(act)act();
});
document.addEventListener('input',e=>{if(e.target.id==='b-q')$('#b-list').innerHTML=pickRows(e.target.value)});

return{online,classes,homeCards,remindCards,memberLines,memberButtons,importHint,settings};
}
