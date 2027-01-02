/* What a personal trainer sees instead of the gym pages. app.js hands over its helpers as `x` and stays in charge of saving and moving between pages. */
import {noRenewal,showWeight,toKg} from './member-rules.js';
import {WEEK,cleanDays,counts,daysBetween,packOf,plusDays,schedule,standing,unmarked,wantsReminder,weekday} from './trainer-rules.js';

export function trainerApp(x){
const {sendLink,otherWays,sendBy,WAYS,payLine,para,owing,helper,callBtn,quick,esc,nice,short,first,initials,money,cur,tdy,all,openSheet,closeSheet,run,tryRun,toast,render,refresh,$,WA_ICON,waUrl,waBtn,row,remRow,paged,plateOf,barbell,popTop,refuse,DAY,pd,fmtPhone,startQueue,hourText}=x;
const S=()=>x.state(),set=()=>S().settings,G=()=>set().gym||'your trainer';
const log=()=>S().sessions||[],body=()=>S().progress||[];
const data=()=>({clients:S().clients,sessions:log(),today:tdy()});
const slots=(from,to)=>schedule(data(),from,to);
const client=id=>all().find(c=>c.id===id);

/* ---------- words ---------- */
const clock=t=>{if(!t)return 'Any time';const [h,m]=t.split(':').map(Number);return (h%12||12)+(m?':'+String(m).padStart(2,'0'):'')+(h>=12?' PM':' AM')};
const dayName=d=>{const n=daysBetween(tdy(),d);return n===0?'Today':n===1?'Tomorrow':n===-1?'Yesterday':weekday(d)+', '+short(d)};
const fullDay=d=>DAY[pd(d).getDay()]+', '+short(d);
const inText=d=>{const n=daysBetween(tdy(),d);return n===0?'today':n===1?'tomorrow':'on '+fullDay(d)};
function weekText(days){
  if(!days.length)return 'No fixed days';
  if(days.length===7)return 'Every day';
  const i=days.map(d=>WEEK.indexOf(d)),run=i.every((v,n)=>!n||v===i[n-1]+1);
  return run&&days.length>2?days[0]+' to '+days.at(-1):days.join(', ');
}
const slotText=c=>c.week.length?weekText(c.week)+' · '+clock(c.time):'No fixed days';
const sessionsText=n=>n+(n===1?' session':' sessions');
const ofPack=(n,c)=>'Session '+n+(c.total?' of '+c.total:'');
/* Renewals leave a line in the notes. On screen only what the trainer wrote is useful. */
const ownNote=c=>String(c.notes||'').split(' | ').filter(t=>t&&!/^Renewed \d{4}-/.test(t)).join(' | ');

/* ---------- where each client stands ---------- */
function info(c){
  const k=standing(c,log(),tdy(),{remindDays:x.rd(),lowSessions:set().lowSessions||2});
  return{...c,...k,week:c.days||[],st:k.st==='over'?'expired':k.st,fixed:noRenewal(c,tdy()),k};
}
function left(c){
  if(c.days<0||!c.total||c.st==='frozen'||c.leaving)return x.daysLeftText(c);
  if(c.left<=0)return c.left?sessionsText(-c.left)+' over':'Pack finished';
  return c.st==='soon'&&c.left>(set().lowSessions||2)?x.daysLeftText(c):sessionsText(c.left)+' left';
}
const toRemind=()=>all().filter(c=>wantsReminder(c,c.k,tdy())).sort((a,b)=>(a.left??99)-(b.left??99));
const rank=c=>Math.min(c.days,c.total?c.left*2.3:1e4);
/* Paid for a pack that is running, but has not come for a week. */
const quiet=()=>all().filter(c=>c.st!=='expired'&&c.st!=='frozen'&&daysBetween(c.last||c.daysFrom,tdy())>=7).sort((a,b)=>(a.last||'').localeCompare(b.last||''));

/* ---------- messages ---------- */
const renewCost=c=>(S().plans.find(p=>p.name===c.plan)||{price:c.amount}).price,unit=()=>set().unit==='lb'?'lb':'kg',shown=b=>b&&{...b,weight:showWeight(b.weight,unit())};
const rule=()=>{const h=set().cancelHours;return h?`If you can't make it, please tell me at least ${h} hours before. After that the session counts as used.`:''};
const hi=c=>`Hi ${first(c.name)},\n\n`,sign=()=>`\n\n*${G()}*`;
const standText=c=>c.total?(c.left>0?`*${sessionsText(c.left)} left*, valid till ${nice(c.expiry)}.`:c.left<0?`You are *${sessionsText(-c.left)} past your pack*.`:'That was the last session of your pack.'):`Your plan is valid till ${nice(c.expiry)}.`;
const MSG={
  soon:c=>hi(c)+(c.total&&c.left<=(set().lowSessions||2)?`You have *${sessionsText(c.left)} left* in your *${c.plan}* pack.`:`Your *${c.plan}* plan ends *${x.when(c.days)}* (${nice(c.expiry)}).${c.total?` You still have *${sessionsText(c.left)}* to use.`:''}`)+`\n\nShall I renew it, so your ${c.week.length?`*${slotText(c).replace(' · ',', ')}* slot stays yours`:'training goes on without a break'}? Just reply here. 💪`+para(payLine(renewCost(c),'Renew here'))+sign(),
  expired:c=>hi(c)+(c.days<0?`Your *${c.plan}* plan ended on *${nice(c.expiry)}*.`:`You have finished all *${c.total} sessions* of your pack. Well done!`)+(c.total&&c.left<0?` We have done *${sessionsText(-c.left)}* beyond it.`:'')+`\n\nReply here to start your next pack. 💪`+(c.leaving?'':para(payLine(renewCost(c),'Renew here')))+sign(),
  came:c=>MSG.expired(c),
  pay:c=>hi(c)+(c.rolling?`Your *${c.plan}* plan ${c.owed>1?`has *${c.owed} payments* open, *${cur()}${money(owing(c))}* in all`:`started a new period on ${nice(c.start)}. *${cur()}${money(c.amount)}* is due`}.`:`A payment of *${cur()}${money(c.amount)}* for your *${c.plan}* plan is pending.`)+`\n\n${payLine(owing(c))?payLine(owing(c))+'\n\n':'Please pay when you can, or reply here for the payment details. '}Thank you!`+sign(),
  welcome:c=>`Welcome, ${first(c.name)}! 🎉\n\nYour training plan: *${c.plan}*${c.total?`, ${sessionsText(c.total)}`:''}\n${c.week.length?`Days: *${slotText(c).replace(' · ',', ')}*\n`:''}${c.rolling?`Starts ${nice(c.start)} and renews by itself. Next payment: ${nice(plusDays(c.expiry,1))}`:`Valid: ${nice(c.start)} to ${nice(c.expiry)}`}\nPayment: ${cur()}${money(c.amount)} ${c.payment==='Paid'?'received':'pending'}${c.payment==='Paid'?'':para(payLine(c.amount))}\n\n${c.total?'I will send you the count after sessions, so we both always know how many are left.':'I will remind you here before each session.'}${rule()?' '+rule():''}`+sign(),
  /* One session. */
  done:(c,s)=>hi(c)+`*${ofPack(s.n,c)}* is done ✅ (${fullDay(s.date)})\n${standText(c)}`+sign(),
  missed:(c,s)=>hi(c)+`We missed your session on *${fullDay(s.date)}, ${clock(s.time)}*. It counts as used${set().cancelHours?`, as it was not cancelled ${set().cancelHours} hours before`:''}.\n${standText(c)}`+sign(),
  cancelled:(c,s)=>hi(c)+`Your session ${inText(s.date)}, *${clock(s.time)}*, is cancelled. It does not count, so you keep it.`+sign(),
  moved:(c,s,fresh)=>hi(c)+`Your session is ${fresh?'booked for':'now'} *${fullDay(s.date)}, ${clock(s.time)}*. See you then! 💪`+sign(),
  remind:(c,s)=>hi(c)+`You have a training session *${inText(s.date)}* at *${clock(s.time)}*.${c.total&&s.n===c.total?' It is the last one of your pack.':''}\n\n${rule()?rule()+'\n\n':''}See you! 💪`+sign(),
  list:c=>hi(c)+`Your sessions in this pack:\n${c.usedBefore?`• ${sessionsText(c.usedBefore)} before\n`:''}${c.taken.map(s=>`• ${weekday(s.date)}, ${short(s.date)}${s.status==='Missed'?' (missed, counted)':''}`).join('\n')||(c.usedBefore?'':'None yet')}\n\n*${c.used}${c.total?' of '+c.total:''} used.* ${standText(c)}`.replace(/\n\n\n/g,'\n\n')+sign(),
  checkin:c=>hi(c)+`We have not trained ${c.last?`since *${fullDay(c.last)}*`:'yet'}. Is everything okay?\n\n${c.total?`You still have *${sessionsText(c.left)}*, valid till ${nice(c.expiry)}. `:''}Tell me which day suits you and I will book it. 💪`+sign(),
  progress:c=>{const p=body().filter(b=>b.client===c.id).map(shown),line=(k,label,unit)=>{const v=p.filter(b=>b[k]);return v.length>1?`• ${label}: ${v[0][k]} → *${v.at(-1)[k]} ${unit}*\n`:v.length?`• ${label}: *${v[0][k]} ${unit}*\n`:''};
    return hi(c)+`Your progress${p.length>1?` since ${nice(p[0].date)}`:''}:\n${line('weight','Weight',unit())}${line('waist','Waist','in')}${p.at(-1).note?`• ${p.at(-1).note}\n`:''}\nKeep going! 💪`+sign()},
};

/* Which session messages were opened from this phone today. Only for the button's label, so it is not saved to the sheet. */
const SENT='gymos-sent-v1';
const sent=()=>{try{const v=JSON.parse(localStorage.getItem(SENT));return v&&v.day===tdy()?v.keys:[]}catch(e){return[]}};
const markSent=k=>{try{localStorage.setItem(SENT,JSON.stringify({day:tdy(),keys:[...new Set([...sent(),k])]}))}catch(e){}};
function wa(c,text,label,key,cls='sm'){
  const was=key&&sent().includes(key);
  const l=sendLink(c,text);
  return '<a class="btn wa '+cls+l.cls+(was?' done':'')+'" '+l.attrs+(key?' data-sent="'+esc(key)+'"':'')+'>'+l.icon+esc(was?'Sent today':label)+'</a>';
}

/* ---------- one session ---------- */
const keyOf=s=>[s.client,s.usual,s.id,s.date].join('|');
/* The key still finds a session after its first save gave it an ID, or after it was moved. */
function slotOf(key){
  const [cl,usual,id,date]=key.split('|'),saved=log().find(s=>s.client===cl&&(id?s.id===id:usual&&s.usual===usual)),d=saved?saved.date:date;
  return slots(d,d).find(s=>s.client===cl&&(saved?s.id===saved.id:s.usual===usual));
}
const newId=()=>'S'+tdy().slice(2).replace(/-/g,'')+'-'+String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000);
const save=(s,change,msg)=>tryRun('saveSession',[{id:s.id||newId(),client:s.client,date:s.date,time:s.time,usual:s.usual,status:s.status,note:s.note,...change}],msg);
const over=(s,c)=>c.total&&s.n>c.total;
const NOW={Done:'<span class="pill p-active">Done</span>',Missed:'<span class="pill p-expired">Missed</span>',Cancelled:'<span class="pill p-paid">Cancelled</span>'};
/* A line in today's list or the schedule: time first, because that is what a trainer looks for. */
function slotRow(s,right,sub){
  const c=client(s.client);if(!c)return '';
  const [t,ap]=s.time?clock(s.time).split(' '):['Any','time'],note=ownNote(c),k=esc(keyOf(s));
  const act=right??(s.status==='Planned'&&s.date<=tdy()?'<button class="btn hot sm" data-done="'+k+'">Done</button>':s.status==='Done'?wa(c,MSG.done(c,s),'Send count','done'+s.id):s.status==='Planned'?'':NOW[s.status]);
  return '<div class="row slot is-'+s.status.toLowerCase()+'"><button class="tm" data-slot="'+k+'" tabindex="-1" aria-hidden="true"><b>'+esc(t)+'</b>'+esc(ap)+'</button><button class="who" data-slot="'+k+'"><b>'+esc(c.name)+'</b><span'+(!sub&&over(s,c)?' class="warn"':'')+'>'+
    esc(sub||s.status==='Cancelled'?sub||'Does not count':over(s,c)?'Pack finished':s.n?ofPack(s.n,c):'Earlier pack')+'</span>'+(note&&!sub&&s.status==='Planned'?'<span>'+esc(note)+'</span>':'')+'</button>'+act+'</div>';
}
function slotCard(key){
  const s=slotOf(key),c=s&&client(s.client);if(!c)return;
  const k=esc(key),note=ownNote(c),open=s.status==='Planned',here=s.date<=tdy();
  const b=(to,label,cls='')=>'<button class="btn'+cls+'" data-to="'+to+'" data-key="'+k+'">'+label+'</button>';
  openSheet('<div class="mini">'+popTop(c.name)+
    '<div class="group"><div class="chg"><span>'+esc(fullDay(s.date))+'</span><b>'+esc(clock(s.time))+'</b></div><div class="chg"><span>'+(over(s,c)?'Pack finished':open?'This will be':'Marked as '+s.status.toLowerCase())+'</span><b>'+esc(s.n?ofPack(s.n,c):s.status==='Cancelled'?'Does not count':'Earlier pack')+'</b></div>'+(note?'<div class="chg"><span>Remember</span>'+esc(note)+'</div>':'')+'</div>'+
    (open?(here?b('Done','Done',' hot block')+'<div class="sact">'+b('Missed','Missed, count it')+b('Cancelled','Cancelled')+'</div>':wa(c,MSG.remind(c,s),'Remind '+first(c.name),'tmr'+keyOf(s),'block')+'<div class="sact">'+b('Cancelled','Cancel it','')+'<button class="btn" data-move="'+k+'">Move it</button></div>')
      :(s.status==='Cancelled'?wa(c,MSG.cancelled(c,s),'Tell '+first(c.name),'','block'):wa(c,s.status==='Done'?MSG.done(c,s):MSG.missed(c,s),'Send count',s.status==='Done'?'done'+s.id:'','block'))+b('Planned','Undo',' block'))+
    '<div class="sact">'+(open&&here?'<button class="btn sm" data-move="'+k+'">Move it</button>':'')+callBtn(c)+'<button class="btn sm'+(!(open&&here)===!!callBtn(c)?'':' full')+'" data-open="'+esc(c.id)+'">Open '+esc(first(c.name))+'</button></div></div>','pop');
}
/* After a change the client should know about: one tap tells them. */
function tell(c,title,text){
  openSheet('<div class="mini">'+popTop(title)+'<pre class="rep">'+esc(text)+'</pre>'+wa(c,text,'Tell '+first(c.name),'','block')+'<button class="btn block" data-act="close">Not now</button></div>','pop');
}
function mark(key,status){
  const s=slotOf(key);if(!s)return;
  const id=s.id||newId();save({...s,id},{status},status==='Planned'?'Put back on the schedule':'');
  const now=slotOf([s.client,s.usual,id,s.date].join('|')),c=client(s.client);
  if(!now||now.status!==status)return; // refused, and the reason is on screen
  if(status==='Done'){closeSheet();toast(first(c.name)+': '+ofPack(now.n,c).toLowerCase()+' done')}
  else if(status==='Missed')tell(c,'Marked as missed',MSG.missed(c,now));
  else if(status==='Cancelled')tell(c,'Cancelled',MSG.cancelled(c,now));
  else closeSheet();
}
/* Move a session, or add one outside the regular days. */
function dateCard(s){
  const cs=all().slice().sort((a,b)=>a.name.localeCompare(b.name)),c=s&&client(s.client);
  if(!cs.length){toast('Add a client first');return}
  openSheet('<form class="mini" id="when" novalidate>'+popTop(s?'Move '+first(c.name)+'\'s session':'Add a session')+
    (s?'':'<div class="group"><label class="cell" for="w-c"><span>Client</span><select id="w-c">'+cs.map(c=>'<option value="'+esc(c.id)+'"'+(c.id===dateCard.for?' selected':'')+'>'+esc(c.name)+'</option>').join('')+'</select></label></div>')+
    '<div class="group half"><label class="cell up" for="w-d"><span>Day</span><input id="w-d" type="date" value="'+esc(s?s.date:day)+'"></label><label class="cell up" for="w-t"><span>Time</span><input id="w-t" type="time" value="'+esc(s?s.time:'07:00')+'"></label></div>'+
    '<p class="sub chg-note" id="w-clash" hidden></p><p class="err" id="eerr" role="alert" hidden></p><button class="btn hot block" id="e-go" type="submit">'+(s?'Move it':'Add session')+'</button></form>','pop');
  const look=()=>{const o=busy($('#w-d').value,$('#w-t').value,s?s.client:$('#w-c').value),e=$('#w-clash');e.hidden=!o;e.textContent=o};
  $('#when').oninput=look;look();
  $('#when').onsubmit=e=>{e.preventDefault();
    const date=$('#w-d').value,time=$('#w-t').value,who=s?s.client:$('#w-c').value;
    if(!date)return refuse('Please pick a day.',$('#w-d'));
    if(!time)return refuse('Please pick a time.',$('#w-t'));
    if(s&&date===s.date&&time===s.time)return refuse('That is the same as now.');
    const id=s&&s.id||newId();
    save(s?{...s,id}:{id,client:who,usual:'',note:''},{date,time,status:'Planned'});
    day=date;if(x.view()==='schedule')render();
    const c=client(who),now=slotOf([who,s?s.usual:'',id,date].join('|'));
    if(now&&date>=tdy())tell(c,s?'Session moved':'Session booked',MSG.moved(c,now,!s));else closeSheet();
  };
}
/* Two people at the same time may be on purpose, so this only says it. */
function busy(date,time,me){
  if(!date||!time||date<plusDays(tdy(),-30)||date>plusDays(tdy(),400))return '';
  const s=slots(date,date).filter(s=>s.client!==me&&s.time===time&&s.status!=='Cancelled').map(s=>first(client(s.client).name));
  return s.length?s.join(' and ')+(s.length>1?' also train':' also trains')+' then.':'';
}

/* ---------- pages ---------- */
let day=tdy();
function month(){
  const m=tdy().slice(0,7),lastDay=plusDays(m+'-01',-1),was=lastDay.slice(0,7),cs=all(),pending=cs.filter(c=>c.payment!=='Paid');
  const of=(k,st)=>log().filter(s=>s.date.slice(0,7)===k&&s.status===st);
  const owed=cs.filter(c=>c.total&&c.left>0&&c.days>=0&&c.payment==='Paid');
  return{cs,pending,due:pending.reduce((a,c)=>a+owing(c),0),collected:cs.filter(c=>c.payment==='Paid'&&String(c.paidOn).slice(0,7)===m).reduce((a,c)=>a+c.amount,0),
    done:of(m,'Done'),missed:of(m,'Missed'),cancelled:of(m,'Cancelled'),before:of(was,'Done').length,owed:owed.reduce((a,c)=>a+c.left,0),owedMoney:Math.round(owed.reduce((a,c)=>a+c.left*c.amount/c.total,0)),
    active:cs.filter(c=>c.st!=='expired'),soon:cs.filter(c=>c.st==='soon'),expired:cs.filter(c=>c.st==='expired')};
}
const kpi=(n,label,pre='')=>'<div class="kpi"><b'+(pre?' data-pre="'+esc(pre)+'"':'')+' data-n="'+n+'">'+esc(pre)+money(n)+'</b><span>'+label+'</span></div>';
const addSession='<button class="btn sm" data-act="book">Add a session</button>';
const V={};
V.home=()=>{
  const t=tdy(),m=month(),today=slots(t,t),live=today.filter(s=>s.status!=='Cancelled'),todo=live.filter(s=>s.status==='Planned'),done=live.filter(s=>s.status==='Done').length,missed=live.length-todo.length-done;
  const late=unmarked(data()),next=todo[0],tm=slots(plusDays(t,1),plusDays(t,1)).filter(s=>s.status==='Planned');
  const facts=next?'Next is <strong>'+esc(first(client(next.client).name))+'</strong> at '+esc(clock(next.time)):live.length?'All done for today':'No sessions today';
  return `<section class="hero">
    <div class="stage">${plateOf({top:G(),bottom:'SESSIONS TODAY',n:live.length,label:live.length+' sessions today',parts:[[done,'#fff'],[todo.length,'#ffc24d'],[missed,'#ff8fa0']]})}
      <div class="facts"><b>${esc(DAY[pd(t).getDay()])},<br>${esc(short(t))}</b><span>${facts}</span></div></div>
    <div class="hstats">
      <a class="hstat" href="#reminders" style="--c:#ffc24d"><b data-n="${m.soon.length}">${m.soon.length}</b><span>Ending soon</span></a>
      <a class="hstat" href="#reminders" style="--c:#ff8fa0"><b data-n="${m.expired.length}">${m.expired.length}</b><span>To renew</span></a>
      <a class="hstat" href="#reminders" style="--c:#8aa2ff"><b data-n="${m.pending.length}">${m.pending.length}</b><span>Unpaid</span></a>
    </div>
  </section>
  ${x.homeCards()}
  <div class="grid two">
    <div class="grid" style="margin-top:0;align-content:start">
    <section class="card"><h2>Today <small>${live.length?done+' of '+live.length+' done':''}</small></h2>
      <div class="list">${today.map(s=>slotRow(s)).join('')||'<p class="empty">'+(m.cs.length?'Nobody is booked today.':'Tap + to add your first client. Pick their days and time, and they show up here.')+'</p>'}</div>
      ${m.cs.length?'<div class="actions" style="margin-top:10px">'+addSession+'</div>':''}
    </section>
    ${late.length?`<section class="card"><h2>Did these happen? <small>${late.length}</small></h2><p class="sub">Mark them so the count stays right.</p><div class="list">${paged('late',late,s=>slotRow(s,'<button class="btn sm" data-slot="'+esc(keyOf(s))+'">Mark</button>',dayName(s.date)))}</div></section>`:''}
    </div>
    <div class="grid" style="margin-top:0;align-content:start">
    ${tm.length?`<section class="card"><h2>Tomorrow <small>${sessionsText(tm.length)}</small></h2><div class="list">${tm.map(s=>slotRow(s,wa(client(s.client),MSG.remind(client(s.client),s),'Remind','tmr'+keyOf(s)))).join('')}</div></section>`:''}
    <section class="card"><h2>This month <small><a href="#report">Full report</a></small></h2>
      <div class="kpis" style="margin-top:0">${kpi(m.collected,'Collected',cur())}${kpi(m.due,'Payment pending',cur())}${kpi(m.done.length,'Sessions taken')}${kpi(m.owed,'Paid, still to give')}</div>
      ${m.pending.length?'<div class="actions" style="margin-top:12px"><button class="btn hot" data-act="collect">Collect payments</button></div>':''}
    </section>
    </div>
  </div>
  ${x.homeCard()}`;
};
V.schedule=()=>{
  const monday=plusDays(day,-WEEK.indexOf(weekday(day))),week=slots(monday,plusDays(monday,6)).filter(s=>s.status!=='Cancelled'),list=slots(day,day),t=tdy();
  const live=list.filter(s=>s.status!=='Cancelled').length;
  return `<h1>Schedule</h1>
  <section class="card week"><div class="week-top"><button class="x" data-week="-7" aria-label="Week before"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 6l-6 6 6 6"/></svg></button>
    <b>${esc(short(monday))} to ${esc(short(plusDays(monday,6)))}</b><button class="x" data-week="7" aria-label="Week after"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6l6 6-6 6"/></svg></button></div>
    <div class="days">${WEEK.map((w,i)=>{const d=plusDays(monday,i),n=week.filter(s=>s.date===d).length;return '<button data-day="'+d+'"'+(d===t?' class="now"':'')+' aria-pressed="'+(d===day)+'" aria-label="'+esc(fullDay(d))+', '+sessionsText(n)+'"><span>'+w+'</span><b>'+Number(d.slice(8))+'</b><em>'+(n||'')+'</em></button>'}).join('')}</div>
  </section>
  <section class="card" style="margin-top:16px"><h2>${esc(dayName(day))} <small>${live?sessionsText(live):''}</small></h2>
    <div class="list">${list.map(s=>slotRow(s)).join('')||'<p class="empty">Nobody is booked.</p>'}</div>
    <div class="actions" style="margin-top:10px">${addSession}${day===t?'':'<button class="btn sm" data-day="'+t+'">Go to today</button>'}</div>
  </section>`;
};
V.reminders=()=>{
  const m=month(),t=plusDays(tdy(),1),tm=slots(t,t).filter(s=>s.status==='Planned'),due=toRemind(),gone=m.expired.filter(c=>daysBetween(c.since,tdy())<=30),away=quiet();
  const part=(title,small,rows,empty)=>'<section class="card"><h2>'+title+' <small>'+small+'</small></h2><div class="list">'+(rows||'<p class="empty">'+empty+'</p>')+'</div></section>';
  return `<h1>Reminders</h1><p class="sub" style="margin:8px 0 16px">Each button opens ${WAYS[sendBy()].app} with the message already typed. You just press send.</p>
  ${due.length>1?'<button class="btn wa block'+WAYS[sendBy()].cls+'" data-act="queue" style="margin-bottom:12px;min-height:54px">'+WAYS[sendBy()].icon+'Remind all '+due.length+' to renew</button>':''}
  ${x.alertCard()}
  <div class="grid" style="margin-top:0">
  ${x.remindCards()}
  ${part('Tomorrow\'s sessions',tm.length||'',tm.map(s=>slotRow(s,wa(client(s.client),MSG.remind(client(s.client),s),'Remind','tmr'+keyOf(s)))).join('')+(tm.length>1?'<button class="btn block more" data-act="tomorrow" style="margin-top:8px">Remind all, one after another</button>':''),'Nobody is booked tomorrow.')}
  ${part('Ending soon',m.soon.length||'',m.soon.sort((a,b)=>rank(a)-rank(b)).map(c=>remRow(c,'soon','Remind')).join(''),'Clients show up here when '+sessionsText(set().lowSessions||2)+' or '+x.rd()+' days are left.')}
  ${part('Time to renew',gone.length||'',gone.map(c=>remRow(c,'expired','Renew')).join(''),'No finished packs.')}
  ${part('Payment pending',esc(cur())+money(m.due),paged('pending',m.pending,c=>remRow(c,'pay','Ask')),'Everyone has paid.')}
  ${away.length?part('Not seen for a week',away.length,paged('away',away,c=>'<div class="row"><span class="av '+c.st+'">'+esc(initials(c.name))+'</span><button class="who" data-open="'+esc(c.id)+'"><b>'+esc(c.name)+'</b><span>'+esc(c.last?'Last trained '+short(c.last):'No session yet')+'</span></button>'+wa(c,MSG.checkin(c),'Check in','in'+c.id)+'</div>'),''):''}
  </div>`;
};
V.report=()=>{
  const m=month(),tot=Math.max(1,m.cs.length),B=[['Active',m.active.length,'#2f56e8'],['Ending soon',m.soon.length,'#ec4a22'],['To renew',m.expired.length,'#c8102e'],['Unpaid',m.pending.length,'#e0a100']];
  const per=m.cs.map(c=>({c,n:m.done.filter(s=>s.client===c.id).length,miss:m.missed.filter(s=>s.client===c.id).length})).filter(p=>p.n||p.miss).sort((a,b)=>b.n-a.n);
  return `<h1>Report</h1><p class="sub" style="margin:8px 0 16px">${esc(['January','February','March','April','May','June','July','August','September','October','November','December'][pd(tdy()).getMonth()])} so far</p>
  <div class="grid two" style="margin-top:0">
    <section class="card"><h2>Money</h2><div class="kpis" style="margin-top:0">${kpi(m.collected,'Collected',cur())}${kpi(m.due,'Payment pending',cur())}</div>
      <p class="sub" style="margin:14px 0 0">${m.owed?'Clients have paid for '+sessionsText(m.owed)+' you still have to give, worth about '+esc(cur()+money(m.owedMoney))+'.':'You owe no sessions right now.'}</p></section>
    <section class="card"><h2>Sessions <small>${m.before?m.before+' taken last month':''}</small></h2><div class="kpis" style="margin-top:0">${kpi(m.done.length,'Taken')}${kpi(m.missed.length,'Missed, counted')}${kpi(m.cancelled.length,'Cancelled')}${kpi(m.owed,'Paid, still to give')}</div></section>
    <section class="card"><h2>Clients <small>${m.cs.length} total</small></h2><div class="bars">${B.map(b=>'<div class="bar"><span>'+b[0]+'</span><div><i style="width:'+(b[1]/tot*100).toFixed(1)+'%;--c:'+b[2]+'"></i></div><b>'+b[1]+'</b></div>').join('')}</div></section>
    <section class="card"><h2>By client</h2><div class="list">${paged('per',per,p=>row(p.c,'<span class="tags"><b>'+sessionsText(p.n)+'</b>'+(p.miss?'<span class="pill p-expired">'+p.miss+' missed</span>':'')+'</span>'))||'<p class="empty">No sessions marked this month.</p>'}</div></section>
  </div>`;
};

/* ---------- one client ---------- */
/* The pack as a punch card: one plate for each session. */
function punch(c){
  if(!c.total)return '<p class="sub" style="margin:14px 0 0">'+sessionsText(c.used)+' in this period. This plan does not count them.</p>';
  const head='<div class="punch-top"><b>'+c.used+' of '+c.total+' used</b><span>'+esc(left(c))+'</span></div>';
  if(c.total>40)return head+'<div class="bar solo"><div><i style="--c:#ec4a22;width:'+Math.min(100,c.used/c.total*100).toFixed(1)+'%"></i></div></div>';
  return head+'<div class="punch" aria-hidden="true">'+Array.from({length:Math.max(c.total,c.used)},(_,i)=>{const s=c.taken[i-c.usedBefore];return '<i class="'+(i>=c.used?'':i>=c.total?'extra':s&&s.status==='Missed'?'miss':'on')+'"></i>'}).join('')+'</div>';
}
/* Weight or waist over time. */
function chart(p,k,label,unit){
  const v=p.filter(b=>b[k]);if(!v.length)return '';
  const a=v[0],z=v.at(-1),diff=Math.round((z[k]-a[k])*10)/10,head='<div class="punch-top"><b>'+label+' '+z[k]+' '+unit+'</b><span>'+(v.length>1?(diff>0?'+':diff<0?'−':'')+Math.abs(diff)+' '+unit+' since '+esc(short(a.date)):esc(nice(z.date)))+'</span></div>';
  if(v.length<2)return head;
  const lo=Math.min(...v.map(b=>b[k])),hi=Math.max(...v.map(b=>b[k])),span=Math.max(1,daysBetween(a.date,z.date)),X=b=>8+284*daysBetween(a.date,b.date)/span,Y=b=>12+46*(hi-b[k])/(hi-lo||1);
  return head+'<svg class="line" viewBox="0 0 300 70" role="img" aria-label="'+label+' from '+a[k]+' to '+z[k]+' '+unit+'"><polyline points="'+v.map(b=>X(b).toFixed(1)+','+Y(b).toFixed(1)).join(' ')+'"/>'+v.map(b=>'<circle cx="'+X(b).toFixed(1)+'" cy="'+Y(b).toFixed(1)+'" r="4"><title>'+esc(nice(b.date))+': '+b[k]+' '+unit+'</title></circle>').join('')+'</svg>';
}
function member(id,justPaid){
  const c=client(id);if(!c)return;
  const k=x.kindOf(c),i=esc(c.id),note=ownNote(c),p=body().filter(b=>b.client===id).map(shown),paid=c.payment==='Paid';
  const past=log().filter(s=>s.client===id&&s.pack===c.pack&&s.status!=='Planned').sort((a,b)=>b.date.localeCompare(a.date));
  openSheet(`<div style="display:flex;gap:12px;align-items:center"><span class="av ${c.st}" style="width:52px;height:52px;font-size:18px">${esc(initials(c.name))}</span>
    <div class="who"><h2 style="font-size:24px">${esc(c.name)}</h2><span>${esc(fmtPhone(c.phone))}</span></div>${x.payPill(c).replace('p-paid',justPaid?'p-paid stamp':'p-paid')}</div>
    ${quick(c)}${punch(c)}
    <dl class="dl"><dt>Plan</dt><dd>${esc(c.plan)}</dd><dt>Trains</dt><dd>${esc(slotText(c))}</dd>${c.rolling?'':'<dt>Valid till</dt><dd>'+esc(nice(c.expiry))+'</dd>'}<dt>Amount</dt><dd>${esc(cur()+money(c.amount))}</dd>${c.owed>1?'<dt>Owes now</dt><dd>'+esc(cur()+money(owing(c)))+'</dd>':''}${c.paidOn?'<dt>Paid on</dt><dd>'+esc(nice(c.paidOn))+'</dd>':''}${c.reminded?'<dt>Last reminder</dt><dd>'+esc(nice(c.reminded))+'</dd>':''}${x.clubLines(c)}${x.memberLines(c)}${note?'<dt>Remember</dt><dd>'+esc(note)+'</dd>':''}</dl>
    <div class="sact">
      ${k&&(c.st!=='active'||!paid)?'<div class="full">'+waBtn(c,k,k==='pay'?'Send payment reminder':'Send renewal reminder',false).replace('class="btn wa','class="btn wa block')+'</div>'+otherWays(c,k):''}
      ${paid?'':'<button class="btn ink" data-act="paid" data-id="'+i+'">Mark as paid</button>'}
      <button class="btn hot${paid?' full':''}" data-act="renew" data-id="${i}">${c.rolling&&c.st!=='expired'?'Change plan':'Renew pack'}</button>
      ${wa(c,MSG.list(c),'Send count','')}<button class="btn sm" data-act="book" data-id="${i}">Add a session</button>
      ${wa(c,MSG.welcome(c),'Welcome msg','').replace('btn wa sm','btn sm full')}
      ${x.memberExtras(c)}
    </div>
    <h3 class="sub-h">Progress</h3>
    ${chart(p,'weight','Weight',unit())}${chart(p,'waist','Waist','in')}${p.length&&p.at(-1).note?'<p class="sub" style="margin:8px 0 0">'+esc(nice(p.at(-1).date)+': '+p.at(-1).note)+'</p>':''}${p.length?'':'<p class="empty">Add a weight or waist, and show '+esc(first(c.name))+' the change when it is time to renew.</p>'}
    <div class="sact"><button class="btn sm${p.length?'':' full'}" data-act="body" data-id="${i}">Add progress</button>${p.length?wa(c,MSG.progress(c),'Send progress','')+'<button class="btn sm full" data-act="bodies" data-id="'+i+'">All entries</button>':''}</div>
    <h3 class="sub-h">Sessions in this pack</h3>
    <div class="list">${paged('past',past,s=>'<button class="row slot is-'+s.status.toLowerCase()+'" data-slot="'+esc(keyOf(s))+'"><span class="who"><b>'+esc(weekday(s.date)+', '+short(s.date))+'</b><span>'+esc(clock(s.time))+'</span></span>'+NOW[s.status]+'</button>').replace('data-more="past"','data-morepast="'+i+'"')||'<p class="empty">None marked yet.'+(c.usedBefore?' '+sessionsText(c.usedBefore)+' were used before GymOS.':'')+'</p>'}</div>
    ${helper()?'':'<div class="sact"><button class="btn sm full quiet" data-act="del" data-id="'+i+'" style="color:var(--red)">Delete client</button></div>'}`);
}
function bodyCard(id){
  const c=client(id);if(!c)return;
  openSheet(`<form class="mini" id="body" novalidate>${popTop(first(c.name)+'\'s progress')}
    <div class="group half"><label class="cell up" for="b-w"><span>Weight (${unit()})</span><input id="b-w" type="number" inputmode="decimal" step="0.1" placeholder="${unit()==='lb'?'160':'72.5'}"></label><label class="cell up" for="b-s"><span>Waist (inches)</span><input id="b-s" type="number" inputmode="decimal" step="0.1" placeholder="34"></label></div>
    <div class="group"><label class="cell" for="b-d"><span>Day</span><input id="b-d" type="date" max="${esc(tdy())}" value="${esc(tdy())}"></label></div>
    <label class="group" for="b-n"><textarea id="b-n" rows="2" maxlength="500" aria-label="Note" placeholder="e.g. Squat 60 kg for 8, slept well"></textarea></label>
    <p class="err" id="eerr" role="alert" hidden></p><button class="btn hot block" id="e-go" type="submit">Save progress</button></form>`,'pop');
  $('#body').onsubmit=e=>{e.preventDefault();
    const w=$('#b-w').value.trim(),s=$('#b-s').value.trim(),note=$('#b-n').value.trim(),date=$('#b-d').value;
    if(!w&&!s&&!note)return refuse('Please enter a weight, a waist or a note.',$('#b-w'));
    const kg=toKg(w,unit());
    if(w&&!(kg>=20&&kg<=400))return refuse(unit()==='lb'?'Weight must be from 45 to 880 lb.':'Weight must be from 20 to 400 kg.',$('#b-w'));
    if(s&&!(+s>=15&&+s<=100))return refuse('Waist must be from 15 to 100 inches.',$('#b-s'));
    if(!date||date>tdy())return refuse('Please pick today or an earlier day.',$('#b-d'));
    tryRun('saveProgress',[{id:'P'+newId().slice(1),client:id,date,weight:kg,waist:s,note}],'Progress saved');member(id);
  };
}
function bodies(id){
  const c=client(id),p=body().filter(b=>b.client===id).map(shown).reverse();if(!c)return;
  openSheet('<h2>'+esc(first(c.name))+'\'s progress</h2><div class="list" style="margin-top:12px">'+p.map(b=>'<div class="row"><span class="who"><b>'+esc([b.weight&&b.weight+' '+unit(),b.waist&&b.waist+' in'].filter(Boolean).join(', ')||'Note')+'</b><span>'+esc(nice(b.date)+(b.note?' · '+b.note:''))+'</span></span><button class="btn sm" data-act="unbody" data-id="'+esc(b.id)+'" data-c="'+esc(id)+'" style="color:var(--red)"'+(helper()?' hidden':'')+'>Delete</button></div>').join('')+'</div><button class="btn block" style="margin-top:12px" data-open="'+esc(id)+'">Back</button>');
}

/* ---------- parts of the shared add, edit and renew cards ---------- */
const form={
  fields(c,f){
    const d=f.draft||{};f.days??=d.days??(c?c.days:[]);f.time??=d.time??(c&&c.time||'07:00');f.used??=d.used??'';
    return '<div class="group"><div class="pick" role="group" aria-label="Training days">'+WEEK.map(w=>'<button type="button" data-wd="'+w+'" aria-pressed="'+f.days.includes(w)+'" aria-label="'+w+'">'+w[0]+'</button>').join('')+'</div>'+
      '<div class="half line-top"><label class="cell up" for="f-time"><span>Time</span><input id="f-time" type="time" value="'+esc(f.time)+'"></label>'+
      (c?'<div class="cell up"><span>In this pack</span><i>'+esc(c.sessions?c.sessions+' sessions':'Not counted')+'</i></div>':'<label class="cell up" for="f-used"><span>Already used</span><input id="f-used" type="number" inputmode="numeric" min="0" placeholder="0" value="'+esc(f.used)+'"></label>')+'</div></div>';
  },
  bind(el,f,id){
    const show=()=>{const n=$('#f-clash');if(!n)return;const days=f.days.length&&f.time?[...new Set(S().clients.filter(o=>o.id!==id&&o.time===f.time&&(o.days||[]).some(w=>f.days.includes(w))&&standing(o,log(),tdy(),{remindDays:3,lowSessions:2}).days>=0).map(o=>first(o.name)))]:[];n.hidden=!days.length;n.textContent=days.length?days.slice(0,3).join(', ')+(days.length>1?' also train':' also trains')+' at this time.':''};
    el.querySelectorAll('[data-wd]').forEach(b=>b.onclick=()=>{const w=b.dataset.wd;f.days=f.days.includes(w)?f.days.filter(v=>v!==w):cleanDays([...f.days,w]);b.setAttribute('aria-pressed',f.days.includes(w));show()});
    $('#f-time').oninput=e=>{f.time=e.target.value;show()};
    const u=$('#f-used');if(u)u.oninput=()=>{f.used=u.value};
    show();
  },
  values:f=>({days:f.days,time:f.time,used:f.used||0}),
  problem:f=>f.days.length&&!f.time?'Please pick a training time.':f.used&&!/^\d{1,3}$/.test(f.used)?'Sessions already used must be a whole number.':'',
};
/* At renewal, sessions left over (or given beyond the pack) can go into the new one. */
function carryLine(c){
  if(!c.total||!c.left)return '';
  return '<div class="group" style="margin:12px 0"><button class="cell" type="button" role="switch" id="r-carry" aria-checked="'+(c.left<0||c.days>=0)+'"><span>'+(c.left>0?'Add the '+sessionsText(c.left)+' left':'Take off '+sessionsText(-c.left)+' already given')+'</span><em class="tog"></em></button></div>';
}

/* ---------- taps ---------- */
document.addEventListener('click',e=>{
  if(!x.on())return;
  const t=e.target.closest('[data-done],[data-slot],[data-to],[data-move],[data-day],[data-week],[data-sent],[data-morepast],[data-act]');if(!t)return;
  const d=t.dataset;
  if(d.sent){markSent(d.sent);setTimeout(()=>{if(t.closest('.queue'))x.queueNext();else refresh()},400);return}
  if(d.done)return mark(d.done,'Done');
  if(d.to)return mark(d.key,d.to);
  if(d.move){const s=slotOf(d.move);if(s)dateCard(s);return}
  if(d.slot)return slotCard(d.slot);
  if(d.day){day=d.day;render();return}
  if(d.week){day=plusDays(day,Number(d.week));render();return}
  if(d.morepast){x.more('past');member(d.morepast);return}
  if(d.act==='book'){dateCard.for=d.id;if(x.view()!=='schedule')day=tdy();dateCard()}
  if(d.act==='body')bodyCard(d.id);
  if(d.act==='bodies')bodies(d.id);
  if(d.act==='unbody'){if(d.sure){tryRun('deleteProgress',[d.id],'Entry deleted');bodies(d.c)}else{d.sure='1';t.textContent='Sure?'}}
  if(d.act==='tomorrow'){const n=plusDays(tdy(),1);startQueue(slots(n,n).filter(s=>s.status==='Planned'&&!sent().includes('tmr'+keyOf(s))).map(s=>{const c=client(s.client);return{id:c.id,sub:'Tomorrow, '+clock(s.time),text:MSG.remind(c,s),key:'tmr'+keyOf(s)}}))}
});

const icon=p=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+p+'</svg>';
return{info,left,toRemind,rank,MSG,V,member,form,carryLine,slotText,wa,
  titles:{home:'Today',members:'Clients',schedule:'Schedule',reminders:'Reminders',report:'Report',online:'Clients online',settings:'Settings',attendance:'Attendance',connect:'Connect machine'},
  /* The bottom bar: the schedule takes the place of the report, which is on Home and in the menu. */
  tab:icon('<rect x="3.5" y="5" width="17" height="15.500" rx="2.500"/><path d="M3.500 10h17M8 3v4M16 3v4"/>')+'Schedule',
  openToday(){day=tdy()}};
}

/* ---------- the same rules for the demo, and for showing a save before the sheet answers ---------- */
export function trainerDemo(Demo,ymd){
  return Object.assign(Object.create(Demo),{db:null,key:(Demo.key||'').replace('gymcrm-demo','gymos-trainer-demo'),
    /* The gym's day once its sheet has been read; this phone's day before that. */
    day(){return this.load().today||ymd(new Date())},
    seed(){
      const t=ymd(new Date()),plans=[{name:'12 sessions',months:1,price:8400,sessions:12},{name:'16 sessions',months:1,price:10400,sessions:16},{name:'36 sessions',months:3,price:23400,sessions:36},{name:'Monthly',months:1,price:8000,sessions:0}];
      const sessions=[],progress=[];let n=100000;
      // name, plan, sessions taken before today, training days counted from today, time, payment, note, done today, weights, waists
      const rows=[['Rohan Mehta',0,7,[0,2,4],'06:00','Paid','Weak left knee, no jumps',1,[84.5,83.2,82,81.1],[37,36.5,36,35.5]],['Priya Nair',1,13,[0,2,3,5],'07:00','Paid','',1,[68,67.1,66.4],[32,31.5,31]],
        ['Vikram Singh',0,9,[0,2,5],'08:30','Pending','Training for a half marathon'],['Ananya Iyer',2,14,[0,3,5],'17:30','Paid','Lower back pain, go easy on deadlifts',0,[59,58.6],[]],['Karan Patel',3,8,[0,1,3,4],'19:00','Paid',''],
        ['Sneha Kulkarni',0,12,[1,3,6],'06:30','Paid','Wants to renew after a trip'],['Arjun Reddy',0,5,[1,4,6],'07:30','Pending',''],['Meera Joshi',0,10,[1,3,5],'18:00','Paid','Diabetic, keep a snack ready']];
      const clients=rows.map(([name,pi,used,offs,time,pay,note,doneToday,kg=[],inch=[]],i)=>{
        const p=plans[pi],id='M'+(2001+i),days=cleanDays(offs.map(o=>weekday(plusDays(t,o)))),add=(date,status)=>sessions.push({id:'S261201-'+n++,client:id,date,time,status,pack:1,usual:date,note:''});
        let d=plusDays(t,-1),left=used,start=t,skip=i===2; // one session of the third client is left unmarked, to show the question
        while(left){if(days.includes(weekday(d))){if(skip)skip=false;else{add(d,left===4&&i===4?'Missed':'Done');left--}start=d}d=plusDays(d,-1)}
        if(doneToday)add(t,'Done');
        kg.forEach((w,k)=>progress.push({id:'P261201-'+n++,client:id,date:plusDays(t,(k-kg.length)*5),weight:w,waist:inch[k]||0,note:''}));
        const s=new Date(+start.slice(0,4),start.slice(5,7)-1+p.months,+start.slice(8)-1);
        return{id,name,phone:'9155501'+String(10000+i*37),plan:p.name,months:p.months,amount:p.price,start,expiry:ymd(s),payment:pay,paidOn:pay==='Paid'?start:'',notes:note,created:start,reminded:'',sessions:p.sessions,usedBefore:0,pack:1,days,time,daysFrom:start};
      });
      return this.abroad({settings:{gym:'Arjun Rao Fitness',owner:'Arjun Rao',ownerEmail:'',ownerPhone:'915550000000',cc:'91',cur:'₹',remindDays:3,reportHour:6,hasEmail:false,live:false,type:'trainer',lowSessions:2,cancelHours:12},plans,clients,sessions,progress});
    },
    saveClient(f){
      const was=f.id&&{...this.find(f.id)};Demo.saveClient.call(this,f);
      const c=f.id?this.find(f.id):this.load().clients.at(-1),days=cleanDays(f.days),t=this.day();
      const from=was&&was.days.join()===days.join()?was.daysFrom:c.start>t?c.start:t;
      Object.assign(c,{sessions:was&&was.plan===f.plan?was.sessions:this.plan(f.plan).sessions,usedBefore:was?was.usedBefore:Number(f.used)||0,pack:was?was.pack:1,days,time:days.length?f.time:'',daysFrom:from});
      this.save();return this.out();
    },
    renewClient(id,plan,start,pay,carry){
      const c=this.find(id),left=packOf(c,this.load().sessions).left;Demo.renewClient.call(this,id,plan,start,pay);
      const n=this.plan(c.plan).sessions;Object.assign(c,{sessions:n&&carry===true&&left?Math.max(1,n+left):n,usedBefore:0,pack:c.pack+1});
      this.save();return this.out();
    },
    savePlans(list){Demo.savePlans.call(this,list);const d=this.load();d.plans.forEach((p,i)=>{p.sessions=Number(list[i].sessions)||0});this.save();return this.out()},
    saveSession(f){
      const d=this.load(),c=this.find(f.client);
      if(counts(f)&&f.date>this.day())throw new Error('That session is still to come. Mark it once the day is here.');
      const old=d.sessions.find(s=>s.id===f.id)||(f.usual&&d.sessions.find(s=>s.client===c.id&&s.usual===f.usual));
      const next={date:f.date,time:f.time,status:f.status,pack:old&&counts(old)?old.pack:c.pack,note:f.note||''};
      if(old)Object.assign(old,next);else d.sessions.push({id:f.id,client:c.id,date:next.date,time:next.time,status:next.status,pack:next.pack,usual:f.usual||'',note:next.note});
      this.save();return this.out();
    },
    saveProgress(f){
      const d=this.load(),r=v=>v?Math.round(v*100)/100:0,old=d.progress.find(p=>p.client===f.client&&p.date===f.date),next={weight:r(f.weight),waist:r(f.waist),note:f.note||''};
      if(old)Object.assign(old,next);else d.progress.push({id:f.id,client:f.client,date:f.date,...next});
      d.progress.sort((a,b)=>a.date.localeCompare(b.date));this.save();return this.out();
    },
    deleteProgress(id){const d=this.load();d.progress=d.progress.filter(p=>p.id!==id);this.save();return this.out()},
  });
}
