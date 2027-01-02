/* The admin dashboard's screens. The numbers come from admin-rules.js, the changes are made by src/admin.js. */
import{GROUPS,attention,csv,dayOf,groupOf,stats}from'/admin-rules.js';

const $=s=>document.querySelector(s),DAY=864e5,DEMO=new URLSearchParams(location.search).has('demo');
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const num=n=>Math.round(Number(n)||0).toLocaleString('en-IN'),rs=n=>'₹'+num(n);
const SIGN={INR:'₹',GBP:'£',USD:'$'},paidText=p=>!p.currency||p.currency==='INR'?rs(p.paise/100):(SIGN[p.currency]||p.currency+' ')+(p.paise/100).toLocaleString('en-GB');
const pricesOf=u=>{const l=(D.abroad&&D.abroad[u.country])||D.prices;return l[u.kind]||l.gym},signOf=u=>({GB:'£',US:'$'})[u.country]||'₹';
const dayText=(k,year)=>{const[y,m,d]=k.split('-').map(Number);return d+' '+MON[m-1]+(year?' '+y:'')};
const nice=t=>t?dayText(dayOf(t),true):'';
const monthText=k=>MON[k.slice(5)-1]+' '+k.slice(0,4);
const some=(n,one,many=one+'s')=>num(n)+' '+(n===1?one:many);
const phone=p=>p?p.length>10?'+'+p.slice(0,-10)+' '+p.slice(-10,-5)+' '+p.slice(-5):p:'';
function ago(t){
  if(!t)return'Never';
  const ms=Date.now()-Date.parse(t),n=Math.round((Date.parse(dayOf(Date.now()))-Date.parse(dayOf(t)))/DAY);
  return ms<36e5?Math.max(1,Math.round(ms/6e4))+' min ago':n<=0?'Today':n===1?'Yesterday':n<31?n+' days ago':nice(t);
}
const clock=t=>new Date(t).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'});

/* ---------- data ---------- */
let D=null,STAT=null,seen=null; // seen: the account whose panel is open
let find={q:'',group:'',kind:'',sort:'joined'};
async function api(body){
  if(DEMO)return(await import('/admin-demo.js')).demo(body);
  const r=await fetch(body?'/api/admin/do':'/api/admin/data',body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{}).catch(()=>{throw new Error('You are offline. Check your internet and try again.')});
  const j=await r.json().catch(()=>({}));
  if(r.status===401){location.replace('/auth/google?next=admin');return new Promise(()=>{})}
  if(!j.ok)throw new Error(j.error||'Something went wrong. Please try again.');
  return j.data;
}
function take(d){D=d;STAT=stats(d)}
async function load(){
  document.body.classList.add('busy');if(!D)wait();
  try{take(await api());draw()}catch(e){if(D)toast(e.message);else $('#view').innerHTML='<p class="wait">'+esc(e.message)+'</p>'}
  document.body.classList.remove('busy');
}
const user=id=>D.users.find(u=>u.id===id);
const called=u=>u?u.gym||u.name||u.email:'Deleted account';
const planName=(id,kind='gym')=>((D.prices[kind]||D.prices.gym).find(p=>p.id===id)||{name:id||''}).name;

/* ---------- words for an account ---------- */
const STATE={paid:'Paying',trial:'Free trial',free:'Free days',trial_ended:'Trial ended',plan_ended:'Plan ended',free_ended:'Free days ended',blocked:'Paused'};
const state=u=>'<span class="st c-'+groupOf(u)+'">'+STATE[u.access.status]+'</span>';
const until=u=>u.access.until?nice(u.access.until):'';
const leftText=u=>{const n=Math.round((Date.parse(dayOf(u.access.until))-Date.parse(dayOf(Date.now())))/DAY);return n<=0?'ends today':n===1?'ends tomorrow':'ends in '+n+' days'};
const WHY={ends:u=>(u.access.status==='paid'?'Plan':u.access.status==='free'?'Free access':'Free trial')+' '+leftText(u),ended:u=>STATE[u.access.status]+', the app is locked',setup:()=>'Signed up but has no Google Sheet yet',quiet:u=>'Last used '+ago(u.seen).toLowerCase()};

/* ---------- charts: one colour, a value on hover or focus, and the same numbers in a table ---------- */
function scale(max){const step=[1,2,5].map(k=>k*10**Math.floor(Math.log10(Math.max(1,max)/2))).map(s=>Math.max(1,s)).find(s=>max/s<=4)||10**Math.ceil(Math.log10(max/2));const top=Math.max(step,Math.ceil(max/step)*step);return{top,ticks:Array.from({length:Math.round(top/step)+1},(_,i)=>i*step)}}
const short=n=>n>=1e7?+(n/1e7).toFixed(1)+' Cr':n>=1e5?+(n/1e5).toFixed(1)+' L':num(n);
const PHONE=matchMedia('(max-width:700px)');PHONE.addEventListener('change',()=>draw());
function chart(list,{line,value,label,name,every,w=640,h=190}){
  if(PHONE.matches)w=330,h=170; // drawn at its real size, so the words stay readable
  const max=Math.max(...list.map(p=>p.n)),{top,ticks}=scale(max),L=Math.max(24,short(top).length*7.5+14),R=line?64:4,T=14,B=24;
  const step=(w-L-R)/(line?list.length-1:list.length),x=i=>L+step*(line?i:i+.5),y=n=>T+(h-T-B)*(1-n/top),base=y(0);
  const marks=list.map((p,i)=>{
    const a=line?Math.max(L,x(i)-step/2):x(i)-step/2,bw=Math.min(24,step-2),r=Math.min(4,bw/2,base-y(p.n));
    return'<rect class="hit" tabindex="0" role="img" aria-label="'+esc(label(p)+': '+value(p))+'" data-tip="'+esc(value(p))+'" data-of="'+esc(label(p))+'" x="'+a+'" y="'+T+'" width="'+step+'" height="'+(h-T-B)+'"/><g class="mk">'+
      (line?'<path class="hair" d="M'+x(i)+' '+T+'V'+base+'"/><circle class="dot" r="5" cx="'+x(i)+'" cy="'+y(p.n)+'"/>'
        :p.n?'<path class="bar" d="M'+(x(i)-bw/2)+' '+base+'V'+(y(p.n)+r)+'q0 '+-r+' '+r+' '+-r+'h'+(bw-2*r)+'q'+r+' 0 '+r+' '+r+'V'+base+'z"/>':'')+'</g>'}).join('');
  const path=list.map((p,i)=>(i?'L':'M')+x(i)+' '+y(p.n)).join(''),last=list.length-1;
  return'<div class="chart"><svg viewBox="0 0 '+w+' '+h+'" role="group" aria-label="'+esc(name)+'">'+
    ticks.map(t=>'<path class="grid" d="M'+L+' '+y(t)+'H'+(w-R)+'"/><text x="'+(L-8)+'" y="'+(y(t)+4)+'" text-anchor="end">'+short(t)+'</text>').join('')+
    list.map((p,i)=>(last-i)%every?'':'<text x="'+x(i)+'" y="'+(h-4)+'" text-anchor="'+(line||i<last?'middle':'end')+'">'+esc(p.tick)+'</text>').join('')+
    (line?'<path class="wash" d="'+path+'V'+base+'H'+L+'z"/><path class="ln" d="'+path+'"/>':'')+marks+
    (line?'<circle class="dot" r="5" cx="'+x(last)+'" cy="'+y(list[last].n)+'"/><text class="end" x="'+(x(last)+10)+'" y="'+(y(list[last].n)+4)+'">'+esc(value(list[last]))+'</text>':'')+
    '</svg><details class="data"><summary>Show as a table</summary><div><table>'+[...list].reverse().map(p=>'<tr><td>'+esc(label(p))+'</td><td>'+esc(value(p))+'</td></tr>').join('')+'</table></div></details></div>';
}
function tip(e){
  const t=e.target.closest&&e.target.closest('[data-tip]'),box=$('#tip');
  if(!t){box.hidden=true;return}
  const b=document.createElement('b');b.textContent=t.dataset.tip;box.replaceChildren(b,t.dataset.of);box.hidden=false;
  const r=t.getBoundingClientRect(),at=e.type==='focusin'?r.left+r.width/2:e.clientX;
  box.style.left=Math.max(8,Math.min(innerWidth-box.offsetWidth-8,at-box.offsetWidth/2))+'px';
  box.style.top=Math.max(8,(e.type==='focusin'?r.top:e.clientY)-box.offsetHeight-14)+'px';
}
for(const n of['pointermove','pointerdown','focusin'])document.addEventListener(n,tip);
document.addEventListener('scroll',()=>{$('#tip').hidden=true},true);

/* ---------- pages ---------- */
const figs=list=>'<dl class="figs">'+list.map(([k,v,s])=>'<div><dt>'+k+'</dt><dd>'+v+(s?'<small>'+s+'</small>':'')+'</dd></div>').join('')+'</dl>';
const box=(title,side,body,cls='')=>'<section class="box '+cls+'">'+(title?'<header><h2>'+title+'</h2>'+(side?'<span>'+side+'</span>':'')+'</header>':'')+body+'</section>';
const page=(title,side,body)=>'<div class="title"><h1>'+title+'</h1><span class="mute">'+side+'</span></div>'+(DEMO?'<p class="demo">Sample data. These accounts are made up, so try anything.</p>':'')+body;
const line=(id,a,b,c='',d='')=>'<button class="r" type="button" data-user="'+esc(id)+'"><span class="w"><b>'+a+'</b><span>'+b+'</span></span>'+(c||d?'<span class="e"><b>'+c+'</b>'+d+'</span>':'')+'</button>';

const P={
  overview(){
    const s=STAT,n=D.users.length,todo=attention(D.users);
    const paidPct=s.converted?Math.round(s.converted.paid/s.converted.of*100)+'%':'No data yet';
    const join=s.signups.reduce((a,p)=>a+p.n,0),busy=s.active.at(-1);
    return page('Overview','Updated '+clock(Date.now()),
      box('','','<div class="rev"><div><h2>Monthly revenue (MRR)</h2><p class="big">'+rs(s.mrr)+'</p><span class="mute">'+(s.count.paid?'From '+some(s.count.paid,'paying account'):'Nobody is paying yet. Trials and free days are not counted.')+'</span></div>'+
        chart(s.months.map(m=>({...m,n:m.mrr,tick:MON[m.key.slice(5)-1]})),{line:true,every:PHONE.matches?3:1,name:'Monthly revenue over the last 12 months',value:p=>rs(p.n),label:p=>monthText(p.key),h:200})+'</div>')+
      box('Accounts',some(n,'account'),'<div class="split">'+GROUPS.filter(([k])=>s.count[k]).map(([k,t])=>{const pc=Math.round(s.count[k]/n*100);return'<button type="button" class="c-'+k+(pc<9?' thin':'')+'" style="flex:'+s.count[k]+'" data-group="'+k+'" data-tip="'+s.count[k]+' ('+pc+'%)" data-of="'+t+'" aria-label="'+t+', '+s.count[k]+', '+pc+'%">'+(pc<9?'':pc+'%')+'</button>'}).join('')+'</div>'+
        '<ul class="key">'+GROUPS.map(([k,t])=>'<li><button type="button" class="c-'+k+'" data-group="'+k+'"><i></i>'+t+' <b>'+num(s.count[k])+'</b></button></li>').join('')+'</ul>')+
      (D.offer?box('Launch offer',!D.offer.active?'Off':D.offer.taken<D.offer.spots?'On':'Full','<p class="offer"><span><b>'+D.offer.taken+' of '+D.offer.spots+'</b> places taken. '+(!D.offer.active?'New accounts get the 7-day trial, and the home page does not show the offer.':D.offer.taken<D.offer.spots?'Each new account gets '+some(D.offer.months,'month')+' free, and the home page says so.':'The home page went back to the 7-day trial by itself.')+'</span><button class="btn" type="button" data-offer>'+(D.offer.active?'Turn off':'Turn on')+'</button></p>'):'')+
      '<div class="pair wide">'+
        box('Needs you',todo.length?some(todo.length,'account'):'',todo.length?'<div class="rows">'+todo.slice(0,6).map(({user:u,why})=>line(u.id,esc(called(u)),esc(WHY[why](u)))).join('')+'</div>'+(todo.length>6?'<p class="mute">And '+(todo.length-6)+' more in Users.</p>':''):'<p class="none">Nothing right now. Accounts show up here when a plan is about to end or someone stops using the app.</p>')+
        box('Money','',figs([['Yearly pace',rs(s.arr),'MRR times 12'],['Received this month',rs(s.collectedMonth)],['Received in total',rs(s.collected)],['Average per paying account',s.count.paid?rs(s.average)+' a month':'No data yet'],
          ['Paid after the trial',paidPct,s.converted?s.converted.paid+' of '+s.converted.of:''],['Stopped paying, last 30 days',num(s.lost)]]))+'</div>'+
      '<div class="pair">'+
        box('New accounts',join+' in 30 days',chart(s.signups.map(p=>({...p,tick:dayText(p.day)})),{every:7,name:'New accounts a day',value:p=>some(p.n,'new account'),label:p=>dayText(p.day),w:560}))+
        box('Accounts used each day',busy.n+' today',chart(s.active.map(p=>({...p,tick:dayText(p.day)})),{every:7,name:'Accounts used each day',value:p=>some(p.n,'account')+', '+some(p.saves,'change'),label:p=>dayText(p.day),w:560}))+'</div>'+
      box('From sign-up to paying','','<dl class="steps">'+s.steps.map(([t,v])=>'<div><dt>'+t+'</dt><dd>'+num(v)+'</dd><i style="width:'+(n?v/n*100:0)+'%"></i></div>').join('')+'</dl>'));
  },
  users(){
    const pick=(id,name,list,at)=>'<select class="in" id="'+id+'" aria-label="'+name+'">'+list.map(([v,t])=>'<option value="'+v+'"'+(v===at?' selected':'')+'>'+t+'</option>').join('')+'</select>';
    return page('Users',some(D.users.length,'account'),
      '<div class="tools"><input class="in" id="q" type="search" placeholder="Search name, email or phone" aria-label="Search accounts" value="'+esc(find.q)+'"><div class="duo">'+
        pick('group','Status',[['','All statuses'],...GROUPS],find.group)+pick('kind','Type',[['','Gyms and trainers'],['gym','Gyms'],['trainer','Trainers']],find.kind)+'</div><div class="duo">'+
        pick('sort','Order',[['joined','Newest first'],['ends','Ending soonest'],['seen','Used last'],['quiet','Unused longest'],['name','Name']],find.sort)+'<button class="btn" type="button" id="csv">Download list</button></div></div><section class="box flush" id="found"></section>');
  },
  payments(){
    const s=STAT,got=D.payments;
    return page('Payments',({live:'',test:'Razorpay is in test mode. Only you see the Pay buttons'})[D.setup.payments]??'Razorpay is not connected yet',
      '<div class="pair wide">'+box('Received each month','',chart(s.months.map(m=>({...m,n:m.collected,tick:MON[m.key.slice(5)-1]})),{every:PHONE.matches?3:1,name:'Money received each month',value:p=>rs(p.n),label:p=>monthText(p.key)}))+
      box('Money','',figs([['MRR',rs(s.mrr)],['Received this month',rs(s.collectedMonth)],['Received in total',rs(s.collected)],...s.abroad.map(a=>['In '+a.currency+', not in the totals above',(SIGN[a.currency]||a.currency+' ')+a.collected.toLocaleString('en-GB'),(SIGN[a.currency]||'')+a.mrr.toFixed(2)+' a month'])]))+'</div>'+
      box('All payments',got.length?some(got.length,'payment'):'',got.length?'<div class="rows">'+got.slice(0,200).map(p=>{const u=user(p.user);return line(p.user||'',esc(called(u)),esc(planName(p.plan,u&&u.kind)+', '+p.via+(p.note?', '+p.note:'')),(p.status==='paid'?'':'<s>')+paidText(p)+(p.status==='paid'?'':'</s>'),p.status==='paid'?nice(p.at):'Undone')}).join('')+'</div>'
        :'<p class="none">No payments yet. When someone pays you by UPI or cash, open their account in Users and press Record payment.</p>'));
  },
  system(){
    const on=(ok,yes,no)=>ok?yes:no,w=D.setup,noGoogle=D.users.filter(u=>u.sheet&&!u.google).length;
    return page('System','Updated '+clock(Date.now()),
      '<div class="pair">'+box('Health','',figs([['App and database','Working'],['Errors in the last 24 hours',num(D.errorsDay)],['Accounts without Google access',num(noGoogle),noGoogle?'They must connect Google again':''],['Changes saved today',num(STAT.active.at(-1).saves)]]))+
      box('Services','',figs([['Razorpay payments',({live:'On',test:'Test mode'})[w.payments]||'Not connected'],['Dodo payments (UK, USA)',({live:'On',test:'Test mode'})[w.abroad]||'Not connected'],['Trial emails (Resend)',on(w.email,'On','Off','')],['Automatic WhatsApp test',on(w.whatsapp,'On','Off')],['Use an existing sheet',on(w.picker,'On','Off')]]))+'</div>'+
      '<div class="pair">'+box('What you changed','Last 100','<div class="rows">'+(D.log.map(l=>'<div class="r"><span class="w"><b>'+(ACT[l.action]||esc(l.action))+'</b><span class="full">'+esc([l.action==='offer'?'':called(user(l.user)),l.detail].filter(Boolean).join('. '))+'</span></span><span class="e">'+dayText(dayOf(l.at))+'<br>'+clock(l.at)+'</span></div>').join('')||'<div class="r"><span class="w mute">Nothing yet.</span></div>')+'</div>')+
      box('Errors','Kept for 30 days','<div class="rows">'+(D.errors.map(l=>'<div class="r"><span class="w"><b>'+(PLACE[l.place]||esc(l.place))+'</b><span class="full">'+esc(l.message+(l.user?' ('+called(user(l.user))+')':''))+'</span></span><span class="e">'+dayText(dayOf(l.at))+'<br>'+clock(l.at)+'</span></div>').join('')||'<div class="r"><span class="w mute">No errors.</span></div>')+'</div>')+'</div>');
  },
};
const PLACE={action:'Opening or saving',setup:'Making a sheet',useSheet:'Using an existing sheet',morning:'Morning alert','sign-in':'Sign-in','trial email':'Trial email',payment:'Online payment'};
const ACT={offer:'Launch offer',free:'Gave free days',endFree:'Ended free days',pay:'Recorded a payment',undoPay:'Undid a payment',edit:'Edited details',note:'Changed the note',block:'Paused the account',unblock:'Opened the account again',remove:'Deleted an account'};

function matching(){
  const q=find.q.trim().toLowerCase(),digits=q.replace(/\D/g,''),t=v=>Date.parse(v)||0,far=u=>t(u.access.until)||Infinity;
  const order={joined:(a,b)=>t(b.joined)-t(a.joined),ends:(a,b)=>far(a)===far(b)?0:far(a)-far(b),seen:(a,b)=>t(b.seen)-t(a.seen),quiet:(a,b)=>t(a.seen)-t(b.seen),name:(a,b)=>called(a).localeCompare(called(b))};
  return D.users.filter(u=>(!find.group||groupOf(u)===find.group)&&(!find.kind||u.kind===find.kind)&&
    (!q||[u.gym,u.name,u.email].some(v=>String(v).toLowerCase().includes(q))||(digits.length>2&&String(u.whatsapp).includes(digits)))).sort(order[find.sort]);
}
let shown=100;
function drawFound(){
  const all=matching(),list=all.slice(0,shown),kind=u=>u.kind==='trainer'?'Trainer':'Gym',you=u=>u.admin?' <span class="mute">(you)</span>':'';
  $('#found').innerHTML=all.length?'<table class="list"><thead><tr><th>Account</th><th>Type</th><th>Status</th><th>Until</th><th>Last used</th><th>Joined</th></tr></thead><tbody>'+
    list.map(u=>'<tr data-user="'+esc(u.id)+'"><td><button type="button" data-user="'+esc(u.id)+'"><b>'+esc(called(u))+'</b>'+you(u)+'<small>'+esc(u.email)+'</small></button></td><td>'+kind(u)+'</td><td>'+state(u)+'</td><td class="nw">'+(until(u)||'<span class="mute">Locked</span>')+'</td><td class="nw">'+ago(u.seen)+'</td><td class="nw">'+nice(u.joined)+'</td></tr>').join('')+'</tbody></table>'+
    '<div class="rows">'+list.map(u=>line(u.id,esc(called(u))+you(u),esc(u.email),state(u),until(u)?'until '+dayText(dayOf(u.access.until)):'')).join('')+'</div>'+
    (all.length>shown?'<p class="none"><button class="btn" type="button" id="more">Show more ('+(all.length-shown)+')</button></p>':''):'<p class="none">No account matches.</p>';
}
function download(){
  const rows=[['Name','Owner','Email','WhatsApp','Type','Status','Until','Plan','Joined','Last used','Days used (30)','Note'],...matching().map(u=>[u.gym,u.name,u.email,u.whatsapp,u.kind,STATE[u.access.status],u.access.until?dayOf(u.access.until):'',u.plan||'',dayOf(u.joined),u.seen?dayOf(u.seen):'',u.days,u.note])];
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv(rows)],{type:'text/csv'}));a.download='gymos-accounts-'+D.today+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1e4);
}
/* ---------- loading shapes, for the first load only: later ones keep the old numbers on screen ---------- */
const bar=(w,cls='')=>'<i class="sk '+cls+'" style="width:'+w+'"></i>',times=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
const W={
  chart:size=>'<div class="sk-chart '+size+'"></div><div class="sk-more">'+bar('104px')+'</div>',
  figs:list=>figs(list.map(k=>[k,bar('44px')])),
  rows:(n,end=true)=>'<div class="rows">'+times(n,i=>'<div class="r"><span class="w"><b>'+bar(['46%','62%','38%','54%'][i%4])+'</b><span>'+bar(['58%','44%','66%'][i%3])+'</span></span>'+(end?'<span class="e"><b>'+bar('74px')+'</b>'+bar('52px')+'</span>':'')+'</div>')+'</div>',
  overview:()=>box('','','<div class="rev"><div><h2>Monthly revenue (MRR)</h2><p class="big">'+bar('62%')+'</p><span class="mute">'+bar('70%')+'</span></div><div>'+W.chart('tall')+'</div></div>')+
    box('Accounts',bar('68px'),'<div class="split">'+bar('100%','fill')+'</div><ul class="key">'+GROUPS.map(([,t])=>'<li><button type="button" disabled class="c-locked"><i></i>'+t+' <b>'+bar('16px')+'</b></button></li>').join('')+'</ul>')+
    box('Launch offer',bar('20px'),'<p class="offer"><span>'+bar('86%')+'</span>'+bar('90px','field')+'</p>')+'<div class="pair wide">'+box('Needs you',bar('68px'),W.rows(4,false))+box('Money','',W.figs(['Yearly pace','Received this month','Received in total','Average per paying account','Paid after the trial','Stopped paying, last 30 days']))+'</div>'+
    '<div class="pair">'+box('New accounts',bar('82px'),W.chart('half'))+box('Accounts used each day',bar('60px'),W.chart('half'))+'</div>',
  users:()=>'<div class="tools">'+bar('100%','field')+'<div class="duo">'+bar('170px','field').repeat(2)+'</div><div class="duo">'+bar('170px','field').repeat(2)+'</div></div><section class="box flush"><table class="list"><thead><tr><th>Account</th><th>Type</th><th>Status</th><th>Until</th><th>Last used</th><th>Joined</th></tr></thead><tbody>'+
    times(8,i=>'<tr><td><b>'+bar(['150px','190px','128px'][i%3])+'</b><small>'+bar(['190px','160px','210px'][i%3])+'</small></td>'+times(5,n=>'<td class="nw">'+bar(['46px','84px','78px','66px','78px'][n])+'</td>')+'</tr>')+'</tbody></table>'+W.rows(8)+'</section>',
  payments:()=>'<div class="pair wide">'+box('Received each month','',W.chart('mid'))+box('Money','',W.figs(['MRR','Received this month','Received in total']))+'</div>'+box('All payments',bar('74px'),W.rows(6)),
  system:()=>'<div class="pair">'+box('Health','',W.figs(['App and database','Errors in the last 24 hours','Accounts without Google access','Changes saved today']))+box('Services','',W.figs(['Razorpay payments','Trial emails (Resend)','Automatic WhatsApp test','Use an existing sheet']))+'</div>'+
    '<div class="pair">'+box('What you changed','Last 100',W.rows(4))+box('Errors','Kept for 30 days',W.rows(3))+'</div>',
};
function wait(){
  const v=at();lit(v);
  $('#view').innerHTML='<div class="skel" role="status"><span class="vh">Loading…</span><div aria-hidden="true">'+page(v[0].toUpperCase()+v.slice(1),bar('108px'),W[v]())+'</div></div>';
}
const lit=v=>document.querySelectorAll('nav a').forEach(a=>a.hash==='#'+v?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
const at=()=>P[location.hash.slice(1)]?location.hash.slice(1):'overview';
function draw(){
  if(!D){if($('#view .skel'))wait();return}
  const v=at();
  $('#view').innerHTML=P[v]();lit(v);
  if(v==='users')drawFound();
  if(seen){if(user(seen))drawPanel();else shut($('#panel'))}
}

/* ---------- one account ---------- */
const X='<button class="ib" type="button" data-shut aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
const shut=d=>{if(d.open)d.close()};
function drawPanel(){
  const u=user(seen),a=u.access,mine=D.payments.filter(p=>p.user===u.id),last=mine.find(p=>p.status==='paid'),p=u.pending||{};
  const row=(k,v,s='')=>'<div><span>'+k+'</span><b>'+(v||'Not given')+(s?'<small>'+s+'</small>':'')+'</b></div>',soon=k=>k in p?'Changes to '+esc(k==='ownerPhone'?phone(p[k]):p[k])+' when they open the app':'';
  const about={paid:()=>planName(u.plan,u.kind)+', paid until '+until(u),trial:()=>'Until '+until(u)+', '+leftText(u),free:()=>'Until '+until(u)+', '+leftText(u),blocked:()=>'You paused this account on '+nice(u.blocked_at)+'. They cannot use the app.',
    trial_ended:()=>'Ended '+nice(u.trial_ends_at)+'. The app is locked.',plan_ended:()=>'Ended '+nice(u.paid_until)+'. The app is locked.',free_ended:()=>'Ended '+nice(u.free_until)+'. The app is locked.'}[a.status]();
  $('#panel').innerHTML='<div class="dt"><h2>'+esc(called(u))+'</h2>'+X+'</div><p class="lead">'+esc(u.email)+'</p>'+
    '<div class="now">'+state(u)+'<p>'+esc(about)+'</p><div class="two"><button class="btn hot" type="button" data-do="free">Give free days</button><button class="btn" type="button" data-do="pay">Record payment</button></div></div>'+
    '<div class="two" style="margin-bottom:18px">'+(u.whatsapp?'<a class="btn" href="https://wa.me/'+esc(u.whatsapp)+'" target="_blank" rel="noopener">WhatsApp</a>':'<button class="btn" disabled>No WhatsApp</button>')+'<a class="btn" href="mailto:'+esc(u.email)+'">Email</a></div>'+
    '<h3 class="sh">Details</h3><div class="set">'+row(u.kind==='trainer'?'Business':'Gym',esc(u.gym),soon('gym'))+row('Owner',esc(u.name),soon('owner'))+row('WhatsApp',esc(phone(u.whatsapp)),soon('ownerPhone'))+row('Type',u.kind==='trainer'?'Trainer':'Gym')+(u.country?row('Country',esc(u.country)):'')+'<button class="link-row" type="button" data-do="edit"><b style="color:var(--hot2);font-weight:600">Edit details</b></button></div>'+
    '<h3 class="sh">Use</h3><div class="set">'+row('Joined',nice(u.joined))+row('Last used',ago(u.seen))+row('Last 30 days',some(u.days,'day')+' used',some(u.opens,'visit')+', '+some(u.saves,'change')+' saved')+row('Google Sheet',!u.sheet?'Not set up':u.google?'Connected':'Must connect Google again')+'</div>'+
    '<h3 class="sh">Payments</h3><div class="set">'+(mine.map(x=>'<div><b style="text-align:left">'+(x.status==='paid'?paidText(x):'<s>'+paidText(x)+'</s> undone')+'<small>'+esc(planName(x.plan,u.kind)+', '+x.via+', '+nice(x.at)+(x.note?', '+x.note:''))+'</small></b>'+(x===last?'<button class="link" type="button" data-do="undoPay">Undo</button>':'')+'</div>').join('')||'<div><span>None yet</span></div>')+'</div>'+
    '<h3 class="sh">Your private note</h3><div class="set"><button type="button" data-do="note"><b style="text-align:left;white-space:pre-wrap">'+(esc(u.note)||'<span>Add a note only you can see</span>')+'</b></button></div>'+
    '<h3 class="sh">Account</h3><div class="set">'+(u.free_until&&Date.parse(u.free_until)>Date.now()?'<button type="button" data-do="endFree">End the free days now</button>':'')+
      (u.admin?'<div><span>This is your own account, so it cannot be paused or deleted.</span></div>':(a.status==='blocked'?'<button type="button" data-do="unblock">Open the account again</button>':'<button type="button" data-do="block">Pause the account</button>')+'<button type="button" class="danger" data-do="remove">Delete the account</button>')+'</div>';
}
function openUser(id){if(!user(id))return;seen=id;drawPanel();const p=$('#panel');if(!p.open)p.showModal();p.scrollTop=0}
$('#panel').addEventListener('close',()=>{seen=null});

/* ---------- small cards: each one changes one thing ---------- */
const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join('');
/* `read` gives what to send, or throws the message to show. */
function ask(title,body,button,action,read,done,red){
  const c=$('#card'),id=seen;
  c.innerHTML='<div class="dt"><h2>'+title+'</h2>'+X+'</div><form novalidate>'+body+'<p class="err" role="alert" hidden></p><button class="btn '+(red?'red':'hot')+'">'+button+'</button></form>';
  const f=c.querySelector('form'),err=f.querySelector('.err'),go=f.querySelector('.btn:last-child');
  f.onsubmit=async e=>{e.preventDefault();err.hidden=true;
    try{
      const more=read?read(f):{};
      go.disabled=true;go.textContent='Saving…';
      take(await api({action,id,...more}));
      if(c.contains(f))shut(c);
      draw();toast(done);
    }catch(x){err.textContent=x.message;err.hidden=false;go.disabled=false;go.textContent=button}
  };
  if(!c.open)c.showModal();
  return f;
}
const pressed=(f,sel,b)=>f.querySelectorAll(sel).forEach(o=>o.setAttribute('aria-pressed',o===b));
const CARD={
  free(u){
    const f=ask('Free days','<p class="mute">'+esc(called(u))+' can use everything without paying, counted from today.</p><div class="chips">'+[7,30,90,365].map(n=>'<button type="button" data-n="'+n+'" aria-pressed="false">'+(n===365?'1 year':n)+'</button>').join('')+'</div><label class="f">Number of days<input class="in" name="days" type="number" inputmode="numeric" min="1" max="3650" value="30"></label><p class="say" aria-live="polite"></p>',
      'Give free days','free',()=>{const n=Number(f.days.value);if(!Number.isInteger(n)||n<1||n>3650)throw new Error('Type a whole number of days, from 1 to 3650.');return{days:n}},'Free days saved');
    const say=()=>{
      const n=Number(f.days.value),end=Date.now()+n*DAY,ok=Number.isInteger(n)&&n>=1&&n<=3650;
      pressed(f,'[data-n]',[...f.querySelectorAll('[data-n]')].find(b=>+b.dataset.n===n));
      f.querySelector('.say').textContent=!ok?'Type how many days.':u.access.status==='blocked'?'Free until '+nice(end)+', but the account stays paused until you open it again.':u.access.status==='paid'&&Date.parse(u.paid_until)>end?'They have already paid until '+nice(u.paid_until)+', which is later, so this changes nothing.':u.access.status==='trial'&&Date.parse(u.trial_ends_at)>end?'Their free trial runs until '+nice(u.trial_ends_at)+', which is later, so this changes nothing.':'Free until '+nice(end)+'.'+(u.free_until&&Date.parse(u.free_until)>Date.now()?' This replaces the '+nice(u.free_until)+' date.':'');
    };
    f.days.oninput=say;f.onclick=e=>{const b=e.target.closest('[data-n]');if(b){f.days.value=b.dataset.n;say()}};say();
  },
  pay(u){
    const list=pricesOf(u),ref=uid();let plan=list[0];
    const f=ask('Record a payment','<p class="mute">For money you received yourself. It opens the plan and counts in MRR.</p><div class="chips three">'+list.map((p,i)=>'<button type="button" data-p="'+p.id+'" aria-pressed="'+!i+'">'+esc(p.name)+'<small>'+signOf(u)+num(p.price)+'</small></button>').join('')+'</div>'+
      '<div class="two"><label class="f">Amount ('+signOf(u)+')<input class="in" name="amount" type="number" inputmode="numeric" min="1" value="'+plan.price+'"></label><label class="f">Paid by<select class="in" name="via"><option>UPI</option><option>Cash</option><option>Bank transfer</option><option>Other</option></select></label></div><label class="f">Note (optional)<input class="in" name="note" maxlength="200" placeholder="e.g. UPI reference"></label><p class="say" aria-live="polite"></p>',
      'Save payment','pay',()=>{const n=Number(f.amount.value);if(!Number.isInteger(n)||n<1)throw new Error('Type the amount as a whole number.');return{plan:plan.id,amount:n,via:f.via.value,note:f.note.value,ref}},'Payment saved');
    const say=()=>{const from=new Date(Math.max(Date.now(),Date.parse(u.paid_until)||0));f.querySelector('.say').textContent=(from>Date.now()+6e4?'Added after the current plan, from '+nice(from)+' for ':'From today for ')+some(plan.months,'month')+'.'};
    f.onclick=e=>{const b=e.target.closest('[data-p]');if(!b)return;plan=list.find(p=>p.id===b.dataset.p);pressed(f,'[data-p]',b);f.amount.value=plan.price;say()};say();
  },
  edit(u){
    const p=u.pending||{},v={gym:p.gym??u.gym,owner:p.owner??u.name,ownerPhone:p.ownerPhone??u.whatsapp};
    const f=ask('Edit details','<label class="f">'+(u.kind==='trainer'?'Business name':'Gym name')+'<input class="in" name="gym" maxlength="80" value="'+esc(v.gym)+'"></label><label class="f">Owner name<input class="in" name="owner" maxlength="80" value="'+esc(v.owner)+'"></label><label class="f">WhatsApp<input class="in" name="ownerPhone" type="tel" maxlength="20" value="'+esc(phone(v.ownerPhone))+'"></label><p class="mute">'+(u.sheet?'Saved in their Google Sheet the next time they open the app. ':'')+'The email is their Google sign-in and cannot be changed.</p>',
      'Save details','edit',()=>({gym:f.gym.value,owner:f.owner.value,ownerPhone:f.ownerPhone.value}),u.sheet?'Saved. It shows when they open the app':'Details saved');
  },
  note(u){const f=ask('Private note','<label class="f">Only you can see this<textarea class="in" name="text" maxlength="1000">'+esc(u.note)+'</textarea></label>','Save note','note',()=>({text:f.text.value}),'Note saved')},
  endFree(u){ask('End the free days?','<p>They were free until '+nice(u.free_until)+'. '+(Date.parse(u.paid_until)>Date.now()?'Their paid plan goes on.':Date.parse(u.trial_ends_at)>Date.now()?'Their free trial goes on until '+nice(u.trial_ends_at)+'.':'The app locks for them now.')+'</p>','Yes, end them','endFree',null,'Free days ended',true)},
  block(u){ask('Pause this account?','<p>'+esc(called(u))+' cannot use the app until you open it again. Nothing is deleted, and their Google Sheet stays theirs. Paid and free days keep running.</p>','Yes, pause it','block',null,'Account paused',true)},
  unblock(u){ask('Open it again?','<p>'+esc(called(u))+' gets back what is left of their plan, trial or free days.</p>','Yes, open it','unblock',null,'Account opened again')},
  undoPay(u){const p=D.payments.find(x=>x.user===u.id&&x.status==='paid');ask('Undo this payment?','<p>'+paidText(p)+' from '+nice(p.at)+' stops counting, and the plan goes back to what it was before. This does not send any money back. For an online payment, refund it in Razorpay too.</p>','Yes, undo it','undoPay',()=>({payment:p.id}),'Payment undone',true)},
  remove(u){const f=ask('Delete this account?','<p>This cannot be undone. Their sign-in, details and use are deleted. Their Google Sheet stays in their Drive, and past payments stay in your totals without a name. If they sign in again, they start a new free trial.</p><label class="f">Type '+esc(u.email)+' to confirm<input class="in" name="email" type="email" autocomplete="off" autocapitalize="none"></label>','Delete for good','remove',()=>{if(f.email.value.trim().toLowerCase()!==u.email.toLowerCase())throw new Error('That is not the same email address.');return{email:f.email.value}},'Account deleted',true)},
};
function offerCard(){
  const on=!D.offer.active;
  ask(on?'Turn the offer on?':'Turn the offer off?','<p>'+(on?'The next '+some(Math.max(0,D.offer.spots-D.offer.taken),'new account')+' will get '+some(D.offer.months,'month')+' free, and the home page will say so.':'It leaves the home page, and new accounts get the 7-day trial. Accounts that already have their free months keep them.')+'</p>',on?'Yes, turn it on':'Yes, turn it off','offer',()=>({on}),on?'Offer is on':'Offer is off',!on);
}
const TOAST=$('#toast'); // it moves into the open panel, which would otherwise cover it
function toast(m){const t=TOAST,open=$('#panel').open?$('#panel'):document.body;open.append(t);t.textContent=m;t.offsetWidth;t.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove('on'),2600)}

/* ---------- taps ---------- */
document.addEventListener('click',e=>{
  const t=e.target,near=s=>t.closest(s);
  if(near('#again'))return load();
  if(near('[data-shut]')||t.matches('dialog')&&t.id&&outside(e,t))return shut(near('dialog'));
  if(near('[data-offer]'))return offerCard();
  if(near('[data-do]'))return CARD[near('[data-do]').dataset.do](user(seen));
  if(near('[data-group]')){find={...find,q:'',kind:'',group:near('[data-group]').dataset.group};location.hash='users';return}
  if(near('#csv'))return download();
  if(near('#more')){shown+=200;return drawFound()}
  if(near('[data-user]'))openUser(near('[data-user]').dataset.user);
});
const outside=(e,d)=>{const r=d.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom};
document.addEventListener('input',e=>{const k={q:'q',group:'group',kind:'kind',sort:'sort'}[e.target.id];if(!k)return;find[k]=e.target.value;shown=100;drawFound()});
window.addEventListener('hashchange',()=>{draw();scrollTo(0,0)});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&D&&!$('#card').open&&Date.now()-(load.at||0)>3e5){load.at=Date.now();load()}});
load.at=Date.now();load();
