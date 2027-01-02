/* Check-ins from the gym's fingerprint or face machine: who came today, and the steps to connect a machine. app.js hands over its helpers as `x`. */
export function attendanceApp(x){
const {esc,$,all,api,one,popTop,openSheet,closeSheet,toast,render,view,refuse,initials,short,addDays,stPill,payPill,waBtn,paged,isT,WA_ICON,SK}=x;
let A=null,failed='',day='',timer=0,sawTouch='',w={step:1,serial:'',name:'',https:false};
const machines=()=>A?A.machines:[];
/* Members can also check in with their own phone, from the poster at the door. */
const live=()=>machines().length>0||!!(A&&A.qr),posterOn=()=>x.state().settings.qrIn==='Yes';
const known=()=>new Map((A&&A.numbers||[]).map(n=>[n.number,n.member]));
const clock=t=>{const [h,m]=t.split(':').map(Number);return (h%12||12)+':'+String(m).padStart(2,'0')+(h>=12?' PM':' AM')};
const ON_MS=5*6e4;
const stateOf=m=>!m.seen?'wait':Date.now()-m.seen<ON_MS?'on':'off';
const ago=t=>{const n=Math.floor((Date.now()-t)/6e4);return n<1?'just now':n<60?n+(n===1?' minute ago':' minutes ago'):n<1440?Math.floor(n/60)+(n<120?' hour ago':' hours ago'):Math.floor(n/1440)+(n<2880?' day ago':' days ago')};
const stateText=m=>({wait:'Not connected yet',on:'Connected',off:'No contact since '+ago(m.seen)})[stateOf(m)];

/* ---------- getting it ---------- */
const ask=(job,more={})=>(x.demo?demo(job,more):api('/api/attendance',{do:job,...more})).then(d=>{A={...A,...d};failed='';return d},e=>{if(x.gates.includes(e.code))x.gate(e.code);throw e});
const touches=()=>[...machines().map(m=>m.touched),A&&A.qr||0].join();
function load(){
  return ask('list').then(()=>{sawTouch=touches();if(!x.demo)SK.came(live()?Math.min(3,cameOn(A.today).length):'none');draw()}).catch(e=>{failed=e.message;if(!A||view()==='attendance')draw()});
}
/* The app could not reach the server at all: stop showing loading shapes for something that is not on its way. */
function gaveUp(m){if(!A){failed=m;draw()}}
/* Home gets its card, the attendance page its list. The steps are never redrawn while somebody is typing in them. */
function draw(){
  const v=view(),box=$('#came');
  if(v==='home'&&box)box.innerHTML=homeCard();
  else if(v==='attendance'&&(!$('#scrim').classList.contains('on')||$('#view .skel'))){const y=scrollY;render();scrollTo(0,y)}
}
/* While a page with live news is open, ask the server if the machine did anything. The sheet is only read again after a new check-in. */
function watch(v){
  clearTimeout(timer);
  if(v!=='attendance'&&v!=='connect')return;
  const setup=v==='connect'&&w.step>2;
  timer=setTimeout(()=>{
    if(view()!==v)return;
    if(document.hidden||!live()&&!posterOn()){watch(v);return}
    ask('status').then(()=>{
      if(touches()===sawTouch)return;
      return ask('list').then(()=>{sawTouch=touches();if(v==='attendance')draw()});
    }).catch(()=>{}).then(()=>{if(view()!==v)return;if(setup)news();watch(v)});
  },setup?(x.demo?1000:4000):20000);
}
/* After every drawing of a page. Coming to the attendance page reads the newest check-ins once. */
let at='';
function shown(v){
  const came=at!==v;at=v;watch(v);
  if(v==='attendance'&&came&&A)load();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&A&&(live()||posterOn())&&['home','attendance'].includes(view()))load()});

/* ---------- who came ---------- */
/* One line for each person: the first and the last time they touched the machine that day. */
function cameOn(d){
  const who=known(),cs=new Map(all().map(c=>[c.id,c])),per=new Map();
  for(const v of (A&&A.visits||[]).filter(v=>v.date===d)){
    const c=cs.get(v.member)||(v.member?null:cs.get(who.get(v.number))),key=c?c.id:v.member||'#'+v.number,p=per.get(key)||{c,number:v.number,name:v.name,member:v.member,from:v.time,to:v.time};
    if(v.time<p.from)p.from=v.time;if(v.time>p.to)p.to=v.time;
    per.set(key,p);
  }
  return [...per.values()].sort((a,b)=>b.to.localeCompare(a.to));
}
/* Numbers that touched the machine and belong to nobody yet, newest first. */
function strangers(){
  const who=known(),ids=new Set(x.state().clients.map(c=>c.id)),out=new Map();
  for(const v of A&&A.visits||[])if(!v.member&&!ids.has(who.get(v.number))){const o=out.get(v.number);if(!o||o.date+o.time<v.date+v.time)out.set(v.number,v)}
  return [...out.values()].sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time));
}
const times=p=>clock(p.from)+(p.to.slice(0,5)!==p.from.slice(0,5)?' to '+clock(p.to):'');
const face=c=>'<span class="av '+(c?c.st:'')+'">'+(c?esc(initials(c.name)):'?')+'</span>';
function cameRow(p){
  const c=p.c,sub='<span>'+esc(times(p))+'</span>';
  if(!c)return p.member?'<div class="row">'+face()+'<span class="who"><b>'+esc(p.name||'Deleted '+one())+'</b>'+sub+'</span></div>':
    '<div class="row">'+face()+'<span class="who"><b>Number '+esc(p.number)+'</b>'+sub+'</span><button class="btn sm" data-at="who" data-number="'+esc(p.number)+'">Who is this?</button></div>';
  return '<button class="row" data-open="'+esc(c.id)+'">'+face(c)+'<span class="who"><b>'+esc(c.name)+'</b>'+sub+'</span><span class="tags">'+stPill(c)+(c.payment==='Paid'?'':payPill(c))+'</span></button>';
}
const endedRow=p=>'<div class="row">'+face(p.c)+'<button class="who bare" data-open="'+esc(p.c.id)+'"><b>'+esc(p.c.name)+'</b><span>'+esc(x.left(p.c))+'</span></button>'+waBtn(p.c,'came','Remind')+'</div>';
const strangerRow=v=>'<div class="row">'+face()+'<span class="who"><b>Number '+esc(v.number)+'</b><span>'+esc((v.date===A.today?'Today':short(v.date))+', '+clock(v.time))+'</span></span><button class="btn sm" data-at="who" data-number="'+esc(v.number)+'">Who is this?</button></div>';

const LATER='gymos-machine-later';
const later=()=>{try{return localStorage.getItem(LATER)}catch(e){return ''}};
const people=n=>n+' '+one()+(n===1?'':'s');
function homeCard(){
  if(!A)return failed?'':SK.homeCard(isT());
  if(!live())return isT()||x.helper()||x.noMachines()||later()?'':'<section class="card at-top"><h2>Biometric attendance</h2><p class="sub">Connect your fingerprint or face machine, and see here who came today.</p><div class="actions"><a class="btn hot" href="#connect" data-at="start">Connect machine</a><button class="btn" data-at="later">Not now</button></div></section>';
  const list=cameOn(A.today),ended=list.filter(p=>p.c&&p.c.st==='expired').length;
  return '<section class="card at-top"><h2>Came today <small><a href="#attendance">See all</a></small></h2><p class="sub">'+(list.length?people(list.length)+(ended?', '+ended+' with an ended plan':''):'Nobody yet.')+'</p><div class="list">'+list.slice(0,3).map(cameRow).join('')+'</div></section>';
}
const V={};
V.attendance=()=>{
  const head='<h1>Attendance</h1>';
  if(!A)return failed?head+'<p class="sub" style="margin:8px 0 16px">'+esc(failed)+'</p><button class="btn" data-at="reload">Try again</button>':'<div class="skel" role="status"><span class="vh">Loading…</span><div aria-hidden="true">'+SK.attendance()+'</div></div>';
  if(!live()&&x.noMachines())return head+'<p class="sub" style="margin:8px 0 16px">'+(posterOn()?'Nobody has checked in yet. They scan the poster at your door, and show up here.':'See who came today. '+(isT()?'Clients':'Members')+' scan a poster at your door with their own phone.')+'</p><a class="btn hot" href="#online">'+(posterOn()?'Show the poster':'Set up check-in')+'</a>';
  if(!live()&&x.helper())return head+'<p class="empty">No machine is connected. The owner can do that.</p>';
  if(!live())return head+'<p class="sub" style="margin:8px 0 16px">See who came today, straight from your fingerprint or face machine.</p>'+
    '<section class="card"><h2>Connect your machine</h2><ol class="how"><li>You type one address into the machine.</li><li>Your '+one()+'s touch it as they do now.</li><li>Their names show up here and in your Google Sheet.</li></ol>'+
    '<a class="btn hot block" href="#connect" data-at="start">Start</a></section>'+worksWith();
  const t=A.today,d=day&&day<=t?day:t,list=cameOn(d),ended=list.filter(p=>p.c&&p.c.st==='expired'),odd=strangers(),first=addDays(t,-45);
  const arrow=(to,label,path,off)=>'<button class="x" data-at="day" data-day="'+to+'" aria-label="'+label+'"'+(off?' disabled':'')+'><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg></button>';
  const dayName=d===t?'Today':d===addDays(t,-1)?'Yesterday':short(d);
  return head+(failed?'<p class="err">'+esc(failed)+'</p>':'')+
  '<section class="card daybar">'+arrow(addDays(d,-1),'Day before','M14 6l-6 6 6 6',d<=first)+'<div><b>'+list.length+'</b><span>came '+(d===t||dayName==='Yesterday'?dayName.toLowerCase():'on '+esc(dayName))+'</span></div>'+arrow(addDays(d,1),'Day after','M10 6l6 6-6 6',d>=t)+'</section>'+
  '<div class="grid">'+
  (ended.length?'<section class="card"><h2>Plan ended, still came <small>'+ended.length+'</small></h2><div class="list">'+ended.map(endedRow).join('')+'</div></section>':'')+
  (odd.length?'<section class="card"><h2>Who is this? <small>'+odd.length+'</small></h2><p class="sub">These numbers touched the machine. Tell GymOS once who they are.</p><div class="list">'+paged('strangers',odd,strangerRow)+'</div></section>':'')+
  '<section class="card"><h2>'+esc(dayName)+' <small>'+(list.length||'')+'</small></h2><div class="list">'+(paged('came',list,cameRow)||'<p class="empty">'+(d===t?machines().length?'Nobody has touched the machine yet today.':'Nobody has checked in yet today.':'Nobody came on this day.')+'</p>')+'</div></section>'+
  (!machines().length&&(x.noMachines()||x.helper())?'</div>':'<section class="card"><h2>Machines</h2><div class="list">'+machines().map(m=>'<button class="row" data-at="machine" data-serial="'+esc(m.serial)+'"'+(x.helper()?' disabled':'')+'><span class="dotty '+stateOf(m)+'"></span><span class="who"><b>'+esc(m.name)+'</b><span>'+esc(stateText(m))+'</span></span><span class="pill p-paid">'+(m.touched?'Manage':'Finish setup')+'</span></button>').join('')+'</div>'+
  (x.helper()?'':'<div class="actions" style="margin-top:10px"><a class="btn sm" href="#connect" data-at="start">Add a machine</a></div>')+'</section></div>');
};
const worksWith=()=>'<section class="card" style="margin-top:16px"><h2>Will mine work?</h2><p class="sub" style="margin:0">Yes, if its menu has <b>Cloud Server Setting</b> or <b>ADMS</b>. Many ZKTeco and eSSL machines do. A machine without that menu only talks to a computer in your gym, so GymOS cannot hear it.</p></section>';

/* ---------- connecting, step by step ---------- */
const STEPS=['Check the menu','Serial number','Type the address','Add fingers'];
const path=(...p)=>'<p class="path">'+p.map(t=>'<span>'+esc(t)+'</span>').join('<i aria-hidden="true">›</i>')+'</p>';
const mine=()=>machines().find(m=>m.serial===w.serial);
const host=()=>location.host||'gymcrm.pranavdevlpr18.workers.dev';
const fields=()=>[['Server mode','ADMS'],['Enable domain name','ON'],['Server address',host()],['Server port',w.https?'443':'80'],...(w.https?[['HTTPS','ON']]:[]),['Enable proxy server','OFF']];
const staffText=()=>'Please set this on our fingerprint machine:\n\n1. Press M/OK (Menu), then COMM, then Cloud Server Setting (or ADMS).\n2. Type these:\n'+fields().map(([a,b])=>'• '+a+': '+b).join('\n')+'\n3. Press OK to save. Turn the machine off and on again.\n\nSkip a line if the machine does not show it.';
V.connect=()=>{
  if(x.noMachines()||x.helper())return V.attendance();
  const s=w.step,bar='<div class="steps" role="img" aria-label="Step '+s+' of 4">'+STEPS.map((t,i)=>'<i class="'+(i<s?'on':'')+'"></i>').join('')+'</div>';
  const back=s===1?'<a class="btn" href="#attendance">Cancel</a>':'<button class="btn" data-at="step" data-step="'+(s-1)+'">Back</button>';
  const part={
  1:()=>'<p>Stand at your machine. Press and hold <b>M/OK</b> to open its menu, then go to <b>COMM</b>.</p>'+path('Menu','COMM.','Cloud Server Setting')+
    '<p>On some machines the last one is called <b>ADMS</b> or <b>Cloud Server</b>. Do you see it?</p>'+
    '<div class="actions two-b"><button class="btn hot" data-at="step" data-step="2">Yes, I see it</button><button class="btn" data-at="nomenu">No</button></div>'+
    '<p class="sub" id="nomenu" hidden>Look under <b>Network</b> or <b>System</b> too. If it is nowhere, this machine only talks to a computer in your gym and cannot reach GymOS. Ask your seller for a model with <b>ADMS</b> or <b>cloud push</b>.</p>',
  2:()=>'<p>GymOS knows your machine by its serial number. It is on a sticker on the back, or in the menu:</p>'+path('Menu','System Info','Device Info')+
    '<form id="c-form" novalidate><div class="group"><label class="cell" for="c-serial"><span>Serial no.</span><input id="c-serial" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="32" placeholder="e.g. CGKK204760123" value="'+esc(w.serial)+'"></label>'+
    '<label class="cell" for="c-name"><span>Name</span><input id="c-name" autocomplete="off" maxlength="40" placeholder="Front door" value="'+esc(w.name)+'"></label></div><p class="err" id="eerr" role="alert" hidden></p><button class="btn hot block" id="e-go" type="submit">Next</button></form>',
  3:()=>'<p>In the machine, open this again and type the lines below. Skip a line your machine does not show.</p>'+path('Menu','COMM.','Cloud Server Setting')+
    '<div class="lcd" id="lcd">'+lcd()+'</div>'+
    '<button class="set sw https" type="button" role="switch" data-at="https" aria-checked="'+w.https+'"><span>My machine shows HTTPS<small>It can then use the safer connection</small></span><em class="tog"></em></button>'+
    '<div class="actions two-b"><button class="btn" data-at="copy">Copy address</button><a class="btn" target="_blank" rel="noopener" id="c-staff" href="'+esc(staffHref())+'">'+WA_ICON+'Send to staff</a></div>'+
    '<p>Press <b>OK</b> to save. Then turn the machine <b>off and on</b> again.</p><div id="c-news" aria-live="polite">'+linkNews()+'</div>'+
    '<details><summary>It does not connect</summary><ul><li>The machine needs internet: a network cable, or Wi-Fi under <b>COMM.</b> If you can set <b>DNS</b>, type 8.8.8.8.</li><li>Its serial number must be <b>'+esc(w.serial)+'</b>. <button class="lnk" data-at="wrong">Change it</button></li><li>Check every letter and dot of the address. Do not type http:// in front, unless the machine already shows it.</li>'+
    '<li>If HTTPS is on, try again with HTTPS off and port 80. If it is off, try HTTPS on and port 443.</li><li>If the menu has <b>Device type</b> under <b>System</b>, pick <b>T&amp;A PUSH</b>.</li></ul></details>',
  4:()=>'<p>Add a finger for each '+one()+'. Ask them first if that is fine with them.</p>'+path('Menu','User Mgt.','New User')+
    '<ol class="how"><li>As <b>User ID</b> type a number nobody has yet'+(next()?', for example <b id="c-num">'+next()+'</b>':'')+'.</li><li>Choose <b>Fingerprint</b> (or Face) and follow the machine.</li><li>Press <b>OK</b> to save and leave the menu.</li><li>Let them touch the machine once, and tell GymOS below who it was.</li></ol>'+
    '<p class="sub">Fingers already saved in the machine? They keep working. Just touch.</p><div id="c-news" aria-live="polite">'+touchNews()+'</div>'};
  return '<div class="wiz"><h1>Connect machine</h1>'+bar+'<section class="card"><p class="sub nr">Step '+s+' of 4</p><h2>'+STEPS[s-1]+'</h2>'+part[s]()+'</section>'+
    '<div class="wiz-end">'+back+(s===3?'<button class="btn'+(mine()&&mine().seen?' hot':'')+'" id="c-next" data-at="step" data-step="4"'+(mine()&&mine().seen?'':' disabled')+'>Next</button>':s===4?'<a class="btn hot" href="#attendance">Finish</a>':'')+'</div></div>';
};
const staffHref=()=>'https://wa.me/?text='+encodeURIComponent(staffText());
const lcd=()=>fields().map(([a,b])=>'<div><span>'+esc(a)+'</span><b>'+esc(b).replace(/\./g,'.<wbr>')+'</b></div>').join('');
/* The next free number, when this gym's numbers are plain ones. */
function next(){const n=[...known().keys(),...(A&&A.visits||[]).map(v=>v.number)].filter(s=>/^\d{1,8}$/.test(s)).map(Number);return Math.max(0,...n)+1}
const box=(kind,title,text='',more='')=>'<div class="news '+kind+'"><span class="dotty '+kind+'"></span><div><b>'+title+'</b>'+(text?'<span>'+text+'</span>':'')+'</div>'+more+'</div>';
function linkNews(){
  const m=mine();if(!m)return '';
  return {on:box('on','Your machine is connected','GymOS hears it. Go on to the last step.'),off:box('off','The machine went quiet','Last heard '+esc(ago(m.seen))+'. Check its power and internet.'),wait:box('wait','Waiting for your machine…','This turns green by itself, usually within 2 minutes of switching it on.')}[stateOf(m)];
}
function touchNews(){
  const m=mine();if(!m)return '';
  const odd=strangers()[0],last=(A.visits||[]).filter(v=>v.date===A.today).sort((a,b)=>b.time.localeCompare(a.time))[0];
  const late=m.odd?box('off','The machine sent the date '+esc(short(m.odd.slice(0,10))+' '+m.odd.slice(0,4)),'If somebody touched it just now, correct its date and time in its menu. Old check-ins from before today are skipped, and that is fine.'):'';
  if(odd)return late+box('on','Number '+esc(odd.number)+' touched the machine',esc(clock(odd.time)),'<button class="btn hot sm" data-at="who" data-number="'+esc(odd.number)+'">Who is this?</button>');
  if(m.touched&&last){const p=cameOn(A.today)[0];return late+box('on',esc(p.c?p.c.name:p.name||'Number '+p.number)+' checked in',esc(clock(last.time))+'. It works! Add the next person, or finish.')}
  return late+box('wait','Waiting for a touch…','Touch the machine with a saved finger.');
}
/* Only the live box changes, so nothing jumps under the owner's finger. */
function news(){
  const el=$('#c-news');if(!el)return;
  const html=w.step===3?linkNews():touchNews();if(el.innerHTML!==html&&el.dataset.was!==html){el.innerHTML=html;el.dataset.was=html}
  const num=$('#c-num');if(num)num.textContent=next();
  const go=$('#c-next'),m=mine();if(go&&m&&m.seen){go.disabled=false;go.classList.add('hot')}
}
function goStep(n){w.step=n;render();scrollTo(0,0)}
document.addEventListener('submit',e=>{
  if(e.target.id!=='c-form')return;e.preventDefault();
  const serial=$('#c-serial').value.trim().toUpperCase().replace(/\s+/g,''),name=$('#c-name').value.trim(),b=$('#e-go');
  if(!/^[A-Z0-9][A-Z0-9_-]{5,31}$/.test(serial))return refuse('Please type the serial number. It has only letters and numbers.',$('#c-serial'));
  b.disabled=true;b.textContent='One moment…';
  ask('add',{serial,name,zone:Intl.DateTimeFormat().resolvedOptions().timeZone}).then(()=>{Object.assign(w,{serial,name});sawTouch=touches();if(view()==='connect')goStep(3)})
    .catch(e=>{if($('#e-go')){b.disabled=false;b.textContent='Next';refuse(e.message)}});
});
document.addEventListener('input',e=>{if(e.target.id==='c-serial')w.serial=e.target.value;if(e.target.id==='c-name')w.name=e.target.value;if(e.target.id==='w-q')$('#w-list').innerHTML=pickList(e.target.value)});

/* ---------- whose number ---------- */
let asking='';
function pickList(q=''){
  const has=new Map([...known()].map(([n,m])=>[m,n])),k=q.trim().toLowerCase(),d=k.replace(/\D/g,'');
  const cs=all().filter(c=>!k||c.name.toLowerCase().includes(k)||d&&c.phone.includes(d)).sort((a,b)=>has.has(a.id)-has.has(b.id)||a.name.localeCompare(b.name));
  return cs.slice(0,40).map(c=>'<button class="row" data-at="is" data-id="'+esc(c.id)+'">'+face(c)+'<span class="who"><b>'+esc(c.name)+'</b><span>'+esc(has.has(c.id)?'Has number '+has.get(c.id):c.plan)+'</span></span></button>').join('')+
    (cs.length>40?'<p class="empty">Type a name to see more.</p>':'')||'<p class="empty">No '+one()+' found. Add them with + first.</p>';
}
function who(number){
  asking=number;
  openSheet('<div class="mini pickwho">'+popTop('Who is number '+number+'?')+'<label class="group" for="w-q"><input class="one" id="w-q" type="search" autocomplete="off" placeholder="Search name or phone" aria-label="Search '+one()+'s"></label><p class="err" id="eerr" role="alert" hidden></p><div class="list" id="w-list">'+pickList()+'</div></div>','pop');
}
function save(number,member,done){
  return ask('link',{number,member}).then(()=>{closeSheet();toast(done);if(view()==='connect')news();else render()});
}
/* From a member's own card: type the number they have in the machine. */
function numberCard(id){
  const c=all().find(c=>c.id===id);if(!c)return;
  const now=([...known()].find(([,m])=>m===id)||[''])[0];
  openSheet('<form class="mini" id="n-form" novalidate>'+popTop('Number in the machine')+'<p class="sub chg-note">The User ID of '+esc(c.name)+' in the machine.</p><label class="group" for="n-v"><input class="one" id="n-v" autocomplete="off" maxlength="24" inputmode="numeric" aria-label="Number in the machine" value="'+esc(now)+'"></label><p class="err" id="eerr" role="alert" hidden></p><button class="btn hot block" id="e-go" type="submit">Save</button>'+(now?'<button class="btn block" type="button" id="n-off" style="color:var(--red)">Take the number away</button>':'')+'</form>','pop');
  const go=(n,m,t)=>{const b=$('#e-go');b.disabled=true;save(n,m,t).catch(e=>{if($('#e-go')===b){b.disabled=false;refuse(e.message)}else toast(e.message)})};
  $('#n-form').onsubmit=e=>{e.preventDefault();const n=$('#n-v').value.trim(),has=all().find(o=>o.id===known().get(n));
    if(!/^[A-Za-z0-9]{1,24}$/.test(n))return refuse('Please type the number as it is in the machine.',$('#n-v'));
    if(has&&has.id!==id)return refuse('Number '+n+' belongs to '+has.name+'.',$('#n-v'));
    go(n,id,'Number '+n+' is '+c.name)};
  if(now)$('#n-off').onclick=()=>go(now,'','Number taken away');
}
/* Two lines for a member's card. */
function memberLines(c){
  if(!live()||!A.visits)return '';
  const n=([...known()].find(([,m])=>m===c.id)||[''])[0],v=A.visits.filter(v=>v.member?v.member===c.id:n&&v.number===n).map(v=>v.date+' '+v.time).sort().pop();
  return (v?'<dt>Last came</dt><dd>'+esc((v.slice(0,10)===A.today?'Today':short(v.slice(0,10)))+', '+clock(v.slice(11)))+'</dd>':'')+(machines().length?'<dt>Machine number</dt><dd><button class="lnk" data-at="num" data-id="'+esc(c.id)+'">'+esc(n||'Add')+'</button></dd>':'');
}
function manage(serial){
  const m=machines().find(m=>m.serial===serial);if(!m)return;
  openSheet('<div class="mini">'+popTop(m.name)+'<div class="group"><div class="chg"><span>Status</span><b>'+esc(stateText(m))+'</b></div><div class="chg"><span>Serial number</span><b>'+esc(m.serial)+'</b></div><div class="chg"><span>Last check-in</span><b>'+esc(m.touched?ago(m.touched):'None yet')+'</b></div></div>'+
    '<p class="sub chg-note">'+(stateOf(m)==='off'?'Check its power and internet. Check-ins made meanwhile wait in the machine and come in later.':'Fingerprints and faces never leave the machine.')+'</p>'+
    '<button class="btn hot block" data-at="resume" data-serial="'+esc(serial)+'" data-step="'+(m.seen?4:3)+'">'+(m.seen?'Add fingers':'Continue setup')+'</button><div class="sact"><button class="btn" data-at="resume" data-serial="'+esc(serial)+'" data-step="3">Show address</button><button class="btn" data-at="off" data-serial="'+esc(serial)+'" style="color:var(--red)">Disconnect</button></div></div>','pop');
}

document.addEventListener('click',e=>{
  const t=e.target.closest('[data-at]');if(!t)return;
  const a=t.dataset.at;
  if(a==='start'){w={step:1,serial:'',name:'',https:false};if(view()==='connect')render()}
  if(a==='later'){try{localStorage.setItem(LATER,'1')}catch(e){}$('#came').innerHTML='';toast('You find it under Attendance in the menu')}
  if(a==='reload'){failed='';render();load()}
  if(a==='day'){day=t.dataset.day;const y=scrollY;render();scrollTo(0,y)}
  if(a==='step')goStep(Number(t.dataset.step));
  if(a==='nomenu')$('#nomenu').hidden=false;
  if(a==='https'){w.https=!w.https;t.setAttribute('aria-checked',w.https);$('#lcd').innerHTML=lcd();$('#c-staff').href=staffHref()}
  if(a==='copy')(navigator.clipboard?navigator.clipboard.writeText(host()):Promise.reject()).then(()=>toast('Address copied'),()=>toast('Press and hold the address to copy it'));
  if(a==='wrong'){t.disabled=true;ask('remove',{serial:w.serial}).then(()=>{if(view()==='connect')goStep(2)},e=>{t.disabled=false;toast(e.message)})}
  if(a==='who')who(t.dataset.number);
  if(a==='num')numberCard(t.dataset.id);
  if(a==='is'){const c=all().find(c=>c.id===t.dataset.id);document.querySelectorAll('#w-list .row').forEach(b=>{b.disabled=true});
    save(asking,c.id,'Number '+asking+' is '+c.name).catch(e=>{document.querySelectorAll('#w-list .row').forEach(b=>{b.disabled=false});const x=$('#eerr');if(x){x.textContent=e.message;x.hidden=false}else toast(e.message)})}
  if(a==='machine'){const m=machines().find(m=>m.serial===t.dataset.serial);if(m)manage(m.serial)}
  if(a==='resume'){const m=machines().find(m=>m.serial===t.dataset.serial);w={step:Number(t.dataset.step),serial:m.serial,name:m.name,https:false};closeSheet();if(view()==='connect')render();else location.hash='connect'}
  if(a==='off'){
    if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Sure?';return}
    t.disabled=true;ask('remove',{serial:t.dataset.serial}).then(()=>{closeSheet();toast('Machine disconnected');render()},e=>{t.disabled=false;toast(e.message)});
  }
});

/* ---------- the demo answers like a machine would ---------- */
let D=null;
function demo(job,{serial,name,number,member}){
  const t=x.tdy(),now=Date.now();
  if(x.noMachines()){ // the sample gym abroad has only the poster
    const cs=x.state().clients.slice(0,7);
    return Promise.resolve({today:t,machines:[],qr:1,numbers:[],visits:Array.from({length:7},(_,d)=>cs.filter((c,i)=>(i+d)%3).map((c,i)=>({date:addDays(t,-d),time:String(6+(i*5+d)%4).padStart(2,'0')+':'+String((i*23+d*7)%60).padStart(2,'0')+':10',number:c.id,member:c.id,name:c.name}))).flat()});
  }
  if(!D){
    const cs=x.state().clients.slice(0,9),visits=[];
    for(let d=0;d<12;d++)cs.forEach((c,i)=>{if((i*3+d*5)%4||!d)visits.push({date:addDays(t,-d),time:String(6+(i*7+d)%5).padStart(2,'0')+':'+String((i*17+d*11)%60).padStart(2,'0')+':10',number:String(i+1),member:c.id,name:c.name})});
    visits.push({date:t,time:'09:41:22',number:'10',member:'',name:''});
    D={machines:[{serial:'CGKK204760123',name:'Front door',seen:now,touched:now-9e5,odd:''}],visits,numbers:cs.map((c,i)=>({number:String(i+1),member:c.id}))};
  }
  if(job==='add'&&!D.machines.some(m=>m.serial===serial))D.machines.push({serial,name:name||'Machine '+(D.machines.length+1),seen:0,touched:0,odd:'',born:now});
  if(job==='remove')D.machines=D.machines.filter(m=>m.serial!==serial);
  if(job==='link'){D.numbers=D.numbers.filter(n=>n.number!==number&&n.member!==member);if(member){D.numbers.push({number,member});const c=x.state().clients.find(c=>c.id===member);D.visits.forEach(v=>{if(v.number===number&&!v.member)Object.assign(v,{member,name:c.name})})}}
  for(const m of D.machines){
    if(!m.born||now-m.born>5000)m.seen=now;
    if(m.born&&m.seen&&!m.touched&&view()==='connect'&&w.step===4){m.at=m.at||now;if(now-m.at>4000){m.touched=now;const c=new Date(now);D.visits.unshift({date:t,time:[c.getHours(),c.getMinutes(),c.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':'),number:String(next()),member:'',name:''})}}
  }
  return Promise.resolve(JSON.parse(JSON.stringify({today:t,machines:D.machines,...(job==='status'?{}:{visits:D.visits,numbers:D.numbers})})));
}
return{V,load,gaveUp,shown,memberLines,homeCard:()=>'<div id="came">'+homeCard()+'</div>',has:()=>machines().length>0};
}
