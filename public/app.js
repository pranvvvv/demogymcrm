import{trainerApp,trainerDemo}from'/trainer.js';
import{attendanceApp}from'/attendance.js';
import{gymDemo}from'/demo.js';
import{clubApp}from'/club.js';
import{COUNTRIES,country,countryOfSheet,fullPhone,localPhone,showPhone}from'/countries.js';
import{endOf,isFrozen,noRenewal,owing,rollingDue,samePeriod}from'/member-rules.js';
const WA_ICON='<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.66 15l-1.3 4.76 4.88-1.28A10 10 0 1 0 12 2zm0 1.8a8.2 8.2 0 1 1-4.2 15.25l-.3-.18-2.9.76.78-2.83-.2-.31A8.2 8.2 0 0 1 12 3.8zm-3.2 4.3c-.2 0-.5.07-.77.36-.26.29-1 .98-1 2.4s1.03 2.78 1.17 2.97c.14.2 2 3.07 4.87 4.3 2.4 1.03 2.88.82 3.4.77.52-.05 1.68-.69 1.92-1.35.24-.66.24-1.23.17-1.35-.07-.12-.26-.19-.55-.33-.29-.15-1.68-.83-1.94-.92-.26-.1-.45-.15-.64.14-.19.29-.74.92-.9 1.11-.17.2-.34.22-.62.07-.29-.14-1.2-.44-2.3-1.42-.85-.76-1.42-1.7-1.59-1.98-.17-.29-.02-.44.12-.59.13-.13.29-.34.43-.5.15-.17.2-.29.29-.48.1-.2.05-.36-.02-.5-.07-.15-.63-1.55-.88-2.12-.22-.53-.45-.46-.62-.47h-.53z"/></svg>';
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const WEEK=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const DAY=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const $=s=>document.querySelector(s);
const SK=window.gymSkeleton||{draw:()=>'home',homeCard:()=>'',attendance:()=>'<h1>Attendance</h1>',seen:()=>false,kind(){},came(){}}; // the app also works without its loading shapes
const calm=matchMedia('(prefers-reduced-motion:reduce)');
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const pd=s=>{const m=String(s||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?new Date(+m[1],m[2]-1,+m[3]):null};
const nice=s=>{const d=pd(s);return d?d.getDate()+' '+MON[d.getMonth()]+' '+d.getFullYear():''};
const short=s=>{const d=pd(s);return d?d.getDate()+' '+MON[d.getMonth()]:''};
const money=n=>(n=Number(n||0),inIndia()?n.toLocaleString('en-IN'):n.toLocaleString('en-GB',Number.isInteger(n)?{}:{minimumFractionDigits:2,maximumFractionDigits:2}));
const first=n=>String(n).trim().split(/\s+/)[0];
const initials=n=>String(n).trim().split(/\s+/).slice(0,2).map(w=>w[0]||'').join('').toUpperCase();
const fmtPhone=p=>showPhone(p,S.settings.cc);
function addMonths(s,n){const d=pd(s);const r=new Date(d.getFullYear(),d.getMonth()+Number(n||1),d.getDate());if(r.getDate()!==d.getDate()){r.setDate(0);return ymd(r)}r.setDate(r.getDate()-1);return ymd(r)}
function addDays(s,n){const d=pd(s);d.setDate(d.getDate()+n);return ymd(d)}

/* ---------- data layer: the Worker's /api, or a local demo at /app?demo ---------- */
const Demo=gymDemo(new URLSearchParams(location.search).get('in')),TrainerDemo=trainerDemo(Demo,ymd);
const DEMO=new URLSearchParams(location.search).has('trainer')?TrainerDemo:Demo;
const MODE=new URLSearchParams(location.search).has('demo')||location.protocol==='file:'?'demo':'api';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const newKey=()=>crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
/* A save carries its own ID, so trying again after a lost signal can never save it twice. */
function api(path,body,once){
  const go=()=>fetch(path,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json',...(once?{'idempotency-key':once}:{})},body:JSON.stringify(body)});
  return go().catch(e=>{if(body!==undefined&&!once)throw e;return wait(1200).then(go)})
    .catch(()=>{throw new Error('You are offline. Check your internet and try again.')})
    .then(r=>r.json().catch(()=>({}))).then(j=>{if(j.ok)return j.data;const e=new Error(j.error||'Something went wrong. Please try again.');e.code=j.code;throw e});
}
const NUMBERS=['remindDays','reportHour','lowSessions','cancelHours','bookMins'];
/* Problems with a one-tap fix open their own screen instead of a message. */
const GATES=['signed_out','plan_needed','reconnect','sheet_missing','setup'];
const READS=['getData'];
function call(fn,...a){
  if(MODE==='api')return api('/api',{action:fn,args:a},READS.includes(fn)?'':newKey()).catch(e=>{if(GATES.includes(e.code))gate(e.code);throw e});
  return new Promise((res,rej)=>{try{res(DEMO[fn](...a))}catch(e){rej(e)}})}

/* ---------- state ---------- */
let S={settings:{},plans:[],clients:[],today:ymd(new Date())};
let filter='all',query='',editId='',form=null;
let ME=null,gated=''; // signed-in owner, and the setup/plan screen that is blocking the app
/* The sheet says if it belongs to a gym or a personal trainer. Trainers get their own pages from trainer.js. */
const isT=()=>S.settings.type==='trainer';
const one=()=>isT()?'client':'member',One=()=>isT()?'Client':'Member';
const G=()=>S.settings.gym||'our gym';
const cur=()=>S.settings.cur||'₹';
const rd=()=>Number(S.settings.remindDays)||3;
const tdy=()=>S.today||ymd(new Date());
function info(c){if(isT())return T.info(c);const t=tdy(),fixed=noRenewal(c,t),d=Math.round((pd(endOf(c))-pd(t))/864e5);return{...c,fixed,days:d,st:d<0?'expired':isFrozen(c,t)?'frozen':!fixed&&d<=rd()?'soon':'active'}}
const all=()=>S.clients.map(info);
/* Ending soon and not reminded since the reminder days began. */
const toRemind=()=>isT()?T.toRemind():all().filter(c=>rollingDue(c,tdy())??(c.st==='soon'&&!(c.reminded&&c.reminded>=addDays(c.expiry,-rd())))).sort((a,b)=>a.days-b.days);
const hourText=h=>(h%12||12)+(h>=12?' PM':' AM');
const reportAt=()=>{const h=Number(S.settings.reportHour);return hourText(h>=0&&h<24?h:7)};
const when=d=>d===0?'today':d===1?'tomorrow':'in '+d+' days';
const left=c=>isT()?T.left(c):daysLeftText(c);
function daysLeftText(c){const d=c.days;return c.st==='frozen'?'Frozen till '+short(c.frozenUntil):d>=0&&c.leaving?'Leaves '+short(endOf(c)):d>=0&&c.rolling?'Renews '+short(addDays(c.expiry,1)):d<0?(d===-1?'Ended yesterday':'Ended '+(-d)+' days ago'):d===0?'Ends today':d===1?'Ends tomorrow':d+' days left'}
const stPill=c=>'<span class="pill p-'+c.st+'">'+esc(c.st!=='expired'?left(c):c.leaving?'Left':!isT()?'Expired':c.days<0?'Ended':left(c))+'</span>';
const payPill=c=>c.payment==='Paid'?'<span class="pill p-paid">Paid</span>':'<span class="pill p-pend">Unpaid</span>';

/* ---------- WhatsApp messages ---------- */
/* The owner's own payment page, when they have one. */
const payLine=(n,say='Pay here')=>S.settings.payLink&&n>0?`${say}: ${S.settings.payLink.replaceAll('{amount}',n)}`:'';
const para=t=>t&&'\n\n'+t;
/* Renewing costs what the plan costs now. */
const renewCost=c=>(S.plans.find(p=>p.name===c.plan)||{price:c.amount}).price;
const MSG={
  soon:c=>`Hi ${first(c.name)},\n\nThis is a friendly reminder from *${G()}*. Your *${c.plan}* membership ends *${when(c.days)}* (${nice(c.expiry)}).\n\nRenew before it ends to keep your training going without a break. Just reply to this message or visit the front desk.${para(payLine(renewCost(c),'Renew here'))}\n\nSee you at the gym! 💪`,
  expired:c=>`Hi ${first(c.name)},\n\nYour *${c.plan}* membership at *${G()}* ended on *${nice(endOf(c))}*.\n\nWe miss you at the gym! Reply to this message to ${c.leaving?'come back':'renew today'} and get back on track. 💪${c.leaving?'':para(payLine(renewCost(c),'Renew here'))}`,
  came:c=>`Hi ${first(c.name)},\n\nGood to see you at *${G()}*! Your *${c.plan}* membership ended on *${nice(endOf(c))}*.\n\nPlease renew it at the front desk, or just reply here. 💪`,
  pay:c=>`Hi ${first(c.name)},\n\n${c.rolling?`Your *${c.plan}* membership at *${G()}* ${c.owed>1?`has *${c.owed} payments* open, *${cur()}${money(owing(c))}* in all`:`started a new period on ${nice(c.start)}. *${cur()}${money(c.amount)}* is due`}.`:`A payment of *${cur()}${money(c.amount)}* for your *${c.plan}* membership at *${G()}* is pending.`}\n\n${payLine(owing(c))||'Please clear it at the front desk or reply here for payment details.'}${payLine(owing(c))?'\n\n':' '}Thank you!`,
  welcome:c=>`Welcome to *${G()}*, ${first(c.name)}! 🎉\n\nYour *${c.plan}* membership is active from *${nice(c.start)}*${c.rolling?' and renews by itself. The next payment is on *'+nice(addDays(c.expiry,1))+'*':' to *'+nice(c.expiry)+'*'}.\nPayment: ${c.payment==='Paid'?'received ('+cur()+money(c.amount)+')':'pending ('+cur()+money(c.amount)+')'}${c.payment==='Paid'?'':para(payLine(c.amount))}\n\n${c.rolling?'':"We'll remind you here before your plan ends. "}Let's get started! 💪`
};
const msg=(kind,c)=>(isT()?T.MSG:MSG)[kind](c);
/* Calls open the phone's own dialer. A number typed wrongly in the sheet gets no Call button. */
const CALL_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M5 3h4l2 5-2.6 1.7a12 12 0 0 0 5.9 5.9L16 13l5 2v4a2 2 0 0 1-2.2 2A17 17 0 0 1 3 5.2 2 2 0 0 1 5 3z"/></svg>';
const EDIT_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19zM13.5 7l3.5 3.5"/></svg>';
function callBtn(c,cls='sm',label='Call'){
  const p=phoneOf(c.phone);if(p.length<10||p.length>15)return '';
  return '<a class="btn '+cls+'" href="tel:+'+p+'" aria-label="Call '+esc(c.name)+'">'+CALL_ICON+esc(label)+'</a>';
}
/* The row under a member's name: call, open the WhatsApp chat with nothing typed, edit. */
function quick(c){
  const p=phoneOf(c.phone),ok=p.length>=10&&p.length<=15;
  return '<div class="quick">'+callBtn(c,'')+(ok&&!inIndia()?'<a class="btn" href="sms:+'+p+'" aria-label="Text '+esc(c.name)+'">'+SMS_ICON+'Text</a>':'')+(c.email?'<a class="btn" href="mailto:'+esc(mailTo(c.email))+'" aria-label="Email '+esc(c.name)+'">'+MAIL_ICON+'Email</a>':'')+(ok?'<a class="btn chat" target="_blank" rel="noopener" href="https://wa.me/'+p+'" aria-label="Open WhatsApp chat with '+esc(c.name)+'">'+WA_ICON+'WhatsApp</a>':'')+
    '<button class="btn" data-act="edit" data-id="'+esc(c.id)+'">'+EDIT_ICON+'Edit</button></div>';
}
const waUrl=(p,t)=>'https://wa.me/'+String(p).replace(/\D/g,'')+'?text='+encodeURIComponent(t);
/* What there is to remind them of. Nothing for a paid plan that goes on by itself. */
const kindOf=c=>c.st==='expired'?'expired':c.st==='soon'?'soon':c.payment!=='Paid'?'pay':c.fixed?'':'soon';

/* Messages go by WhatsApp, by text or by email, as the owner picked in Settings. The owner always presses send. */
const SMS_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 5h16v11H10l-4 4v-4H4zM8.500 10.500h.1M12 10.500h.1M15.500 10.500h.1"/></svg>';
const MAIL_ICON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><rect x="3" y="5.500" width="18" height="13" rx="2"/><path d="M3.500 7l8.500 6 8.500-6"/></svg>';
const WAYS={WhatsApp:{icon:WA_ICON,app:'WhatsApp',cls:''},Text:{icon:SMS_ICON,app:'your messages app',cls:' via'},Email:{icon:MAIL_ICON,app:'your email app',cls:' via'}};
const sendBy=()=>WAYS[S.settings.sendBy]?S.settings.sendBy:'WhatsApp';
const mailTo=e=>encodeURIComponent(e).replace('%40','@');
/* Somebody without an email address still gets the message another way. */
const howFor=c=>{const h=sendBy();return h==='Email'&&!c.email?S.settings.country==='US'?'Text':'WhatsApp':h};
function sendLink(c,text,how=howFor(c)){
  const plain=text.replace(/\*([^*\n]+)\*/g,'$1'),w=WAYS[how]; // the stars are WhatsApp's way to write bold
  const href=how==='WhatsApp'?waUrl(c.phone,text):how==='Text'?'sms:+'+phoneOf(c.phone)+'?&body='+encodeURIComponent(plain):'mailto:'+mailTo(c.email)+'?subject='+encodeURIComponent(G())+'&body='+encodeURIComponent(plain);
  return{...w,how,attrs:'href="'+esc(href)+'"'+(how==='WhatsApp'?' target="_blank" rel="noopener"':'')};
}
function waBtn(c,kind,label,sm=true){
  const sent=c.reminded===tdy()&&kind!=='welcome',l=sendLink(c,msg(kind,c));
  return '<a class="btn wa'+(sm?' sm':'')+l.cls+(sent?' done':'')+'" '+l.attrs+(kind==='welcome'?'':' data-remind="'+esc(c.id)+'"')+'>'+l.icon+esc(sent?'Sent today':label)+'</a>';
}
/* The same reminder by the other ways, for when the usual one does not reach them. */
function otherWays(c,kind){
  const ways=['Text','WhatsApp','Email'].filter(h=>h!==howFor(c)&&(h!=='Email'||c.email)&&(h!=='Text'||!inIndia()));
  return ways.length?'<p class="full ways">Or send it by '+ways.map(h=>'<a '+sendLink(c,msg(kind,c),h).attrs+' data-remind="'+esc(c.id)+'">'+(h==='WhatsApp'?h:h.toLowerCase())+'</a>').join(' or ')+'</p>':'';
}

/* ---------- report ---------- */
function stats(){
  const cs=all();
  const active=cs.filter(c=>c.days>=0),soon=cs.filter(c=>c.st==='soon').sort((a,b)=>a.days-b.days),
    expired=cs.filter(c=>c.st==='expired').sort((a,b)=>b.days-a.days),pending=cs.filter(c=>c.payment!=='Paid');
  const due=pending.reduce((a,c)=>a+owing(c),0);
  const m=tdy().slice(0,7);const collected=cs.filter(c=>c.payment==='Paid'&&String(c.paidOn).slice(0,7)===m).reduce((a,c)=>a+c.amount,0);
  const joined=cs.filter(c=>String(c.created).slice(0,7)===m).length;
  return{cs,active,soon,expired,pending,due,collected,joined};
}
function reportText(){
  const s=stats();const L=['*'+G()+' · Daily report*',nice(tdy()),'','Active members: '+s.active.length,'Ending in '+rd()+' days: '+s.soon.length,'Expired: '+s.expired.length,'Payment pending: '+s.pending.length+' ('+cur()+money(s.due)+')'];
  if(s.soon.length){L.push('','*Send renew reminders to:*');s.soon.forEach(c=>L.push('• '+c.name+' ('+c.plan+') ends '+when(c.days)+' · '+fmtPhone(c.phone)))}
  if(s.pending.length){L.push('','*Collect payment from:*');s.pending.slice(0,15).forEach(c=>L.push('• '+c.name+' · '+cur()+money(owing(c))+' · '+fmtPhone(c.phone)))}
  return L.join('\n');
}

/* ---------- views ---------- */
/* Long lists show 30 at a time, so a gym with thousands of members stays quick. */
const PAGE=30,shown={};
function paged(key,items,draw){
  const n=shown[key]||PAGE;
  return items.slice(0,n).map(draw).join('')+(items.length>n?'<button class="btn block more" data-more="'+key+'">Show more ('+(items.length-n)+')</button>':'');
}
function row(c,right){return '<button class="row" data-open="'+esc(c.id)+'"><span class="av '+c.st+'">'+esc(initials(c.name))+'</span><span class="who"><b>'+esc(c.name)+'</b><span>'+(isT()?esc(T.slotText(c)):esc(c.plan)+(c.st==='active'&&c.fixed?'':' · till '+esc(short(endOf(c)))))+'</span></span>'+(right||'<span class="tags">'+stPill(c)+payPill(c)+'</span>')+'</button>'}
function remRow(c,kind,label){return '<div class="row"><span class="av '+c.st+'">'+esc(initials(c.name))+'</span><button class="who" style="background:none;border:0;padding:0;text-align:left" data-open="'+esc(c.id)+'"><b>'+esc(c.name)+'</b><span>'+esc(kind==='pay'?cur()+money(owing(c))+' · '+c.plan:left(c)+' · '+short(c.expiry))+'</span></button>'+waBtn(c,kind,label)+'</div>'}

/* A bumper plate with the gym's own name on it. The bright ring splits members into active, ending soon and expired. */
const plate=s=>plateOf({top:G(),bottom:'ACTIVE MEMBERS',n:s.active.length,label:s.active.length+' active members',parts:[[s.active.length-s.soon.length,'#fff'],[s.soon.length,'#ffc24d'],[s.expired.length,'#ff8fa0']]});
function plateOf({top,bottom,n:big,label,parts}){
  const up=top.toUpperCase().slice(0,26),fit=n=>Math.min(15,205/(n*.74)).toFixed(1),C=2*Math.PI*58,tot=Math.max(1,parts.reduce((a,p)=>a+p[0],0));
  let at=0;const arc=(n,c)=>{const l=n/tot*C,o=at;at+=l;return n?'<circle class="ring" cx="100" cy="100" r="58" stroke="'+c+'" stroke-dasharray="'+Math.max(1,l-(n<tot?3:0)).toFixed(1)+' '+C.toFixed(1)+'" stroke-dashoffset="'+(-o).toFixed(1)+'"/>':''};
  return '<div class="stand"><button class="plate" id="plate" type="button" aria-label="'+esc(label)+'"><span class="disc">'+Array.from({length:7},(_,i)=>'<i style="--z:'+(7-i)+'"></i>').join('')+
  `<svg viewBox="0 0 200 200" aria-hidden="true"><defs>
    <radialGradient id="pg" cx=".36" cy=".26" r=".9"><stop offset="0" stop-color="#ff8a68"/><stop offset=".45" stop-color="#f2522b"/><stop offset="1" stop-color="#b52f0d"/></radialGradient>
    <linearGradient id="pr" x1="0" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="#ffb49e"/><stop offset=".5" stop-color="#e2461e"/><stop offset="1" stop-color="#8e240a"/></linearGradient>
    <linearGradient id="ps" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#f4f4f7"/><stop offset=".5" stop-color="#8f8f99"/><stop offset="1" stop-color="#d5d5db"/></linearGradient>
    <radialGradient id="pc" cx=".4" cy=".25" r=".95"><stop offset="0" stop-color="#4a4a53"/><stop offset="1" stop-color="#141417"/></radialGradient>
    <path id="pt" d="M27 100a73 73 0 0 1 146 0"/><path id="pb" d="M17 100a83 83 0 0 0 166 0"/></defs>
    <circle cx="100" cy="100" r="100" fill="url(#pr)"/><circle cx="100" cy="100" r="95" fill="url(#pg)"/>
    <g text-anchor="middle" letter-spacing="1.2"><g fill="#7c1f08" transform="translate(0 1.3)"><text font-size="${fit(up.length)}"><textPath href="#pt" startOffset="50%">${esc(up)}</textPath></text><text font-size="12"><textPath href="#pb" startOffset="50%">${bottom}</textPath></text></g>
    <g fill="#fff"><text font-size="${fit(up.length)}"><textPath href="#pt" startOffset="50%">${esc(up)}</textPath></text><text font-size="12"><textPath href="#pb" startOffset="50%">${bottom}</textPath></text></g></g>
    <circle cx="100" cy="100" r="64" fill="#8e240a"/><g fill="none" stroke-width="7" transform="rotate(-90 100 100)">${parts.map(p=>arc(...p)).join('')}</g>
    <circle cx="100" cy="100" r="52" fill="url(#ps)"/><circle cx="100" cy="100" r="46" fill="url(#pc)"/>
    <text class="big" x="100" y="101" fill="#fff" text-anchor="middle" dominant-baseline="central" font-size="${big>999?30:big>99?38:50}" data-n="${big}">${big}</text>
  </svg></span></button></div>`;
}
/* A side-on barbell. Its plates slide on when a member joins. */
function barbell(cls){
  const p=(x,h,c,k)=>'<g class="'+k+'"><rect x="'+x+'" y="'+(50-h/2)+'" width="15" height="'+h+'" rx="4" fill="'+c+'"/><rect x="'+(x+2)+'" y="'+(52-h/2)+'" width="3" height="'+(h-4)+'" rx="1.5" fill="#fff" opacity=".35"/></g>';
  return '<svg class="'+cls+'" viewBox="0 0 300 100" aria-hidden="true"><g class="all"><rect x="12" y="46" width="276" height="8" rx="4" fill="#9a9aa4"/><rect x="12" y="47" width="276" height="2.5" rx="1" fill="#fff" opacity=".6"/>'+
    p(66,84,'#ec4a22','l one')+p(219,84,'#ec4a22','r one')+p(48,62,'#2f56e8','l two')+p(237,62,'#2f56e8','r two')+'<rect x="84" y="42" width="6" height="16" rx="2" fill="#6b6b75"/><rect x="210" y="42" width="6" height="16" rx="2" fill="#6b6b75"/></g></svg>';
}

const V={};
V.home=()=>{
  const s=stats();const d=pd(tdy());
  return `<section class="hero">
    <div class="stage">${plate(s)}
      <div class="facts"><b>${esc(DAY[d.getDay()])},<br>${esc(short(tdy()))}</b><span>${s.cs.length===1?'1 member':money(s.cs.length)+' members'} in your sheet</span></div></div>
    <div class="hstats">
      <a class="hstat" href="#reminders" style="--c:#ffc24d"><b data-n="${s.soon.length}">${s.soon.length}</b><span>Ending in ${rd()} days</span></a>
      <a class="hstat" href="#reminders" style="--c:#ff8fa0"><b data-n="${s.expired.length}">${s.expired.length}</b><span>Expired</span></a>
      <a class="hstat" href="#reminders" style="--c:#8aa2ff"><b data-n="${s.pending.length}">${s.pending.length}</b><span>Unpaid</span></a>
    </div>
  </section>
  ${CL.homeCards()}
  <div class="grid two">
    <section class="card"><h2>Renew reminders <small>${s.soon.length} due</small></h2>
      <p class="sub">Members whose plan ends in the next ${rd()} days. ${sendBy()==='WhatsApp'?'Tap WhatsApp':'Tap Remind'} to send a ready message.</p>
      <div class="list">${s.soon.map(c=>remRow(c,'soon','Remind')).join('')||'<p class="empty">Nobody ends in the next '+rd()+' days.</p>'}</div>
    </section>
    <section class="card"><h2>Today's report <small>for the owner</small></h2>
      <div class="kpis" style="margin-top:0">
        <div class="kpi"><b data-pre="${esc(cur())}" data-n="${s.due}">${esc(cur())}${money(s.due)}</b><span>Payment pending</span></div>
        <div class="kpi"><b data-pre="${esc(cur())}" data-n="${s.collected}">${esc(cur())}${money(s.collected)}</b><span>Collected this month</span></div>
      </div>
      <div class="actions" style="margin-top:12px">
        ${s.pending.length?'<button class="btn hot" data-act="collect">Collect payments</button>':''}
        <a class="btn" href="#report">Full report</a>
      </div>
    </section>
  </div>
  ${AT.homeCard()}
  <section class="card" style="margin-top:16px"><h2>Recently added <small><a href="#members">See all</a></small></h2>
    <div class="mgrid">${s.cs.slice().sort((a,b)=>String(b.created).localeCompare(String(a.created))).slice(0,4).map(c=>row(c)).join('')||'<p class="empty">No members yet. Tap + to add your first one.</p>'+CL.importHint()}</div>
  </section>`;
};
V.members=()=>{
  const cs=all();const n={all:cs.length,active:cs.filter(c=>c.st==='active').length,soon:cs.filter(c=>c.st==='soon').length,expired:cs.filter(c=>c.st==='expired').length,unpaid:cs.filter(c=>c.payment!=='Paid').length,frozen:cs.filter(c=>c.st==='frozen').length};
  const F=[['all','All'],['active','Active'],...(n.frozen||filter==='frozen'?[['frozen','Frozen']]:[]),['soon','Ending soon'],['expired',isT()?'To renew':'Expired'],['unpaid','Unpaid']];
  return `<h1>${One()}s</h1>
  <div class="search" style="margin-top:14px"><input id="q" type="search" placeholder="Search name or phone" value="${esc(query)}" autocomplete="off" aria-label="Search ${one()}s"></div>
  <div class="chips"><i class="ink-pill"></i>${F.map(f=>'<button class="chip" data-f="'+f[0]+'" aria-pressed="'+(filter===f[0])+'">'+f[1]+'<em>'+n[f[0]]+'</em></button>').join('')}</div>
  <div class="mgrid" id="mlist">${memberList()}</div>`;
};
function memberList(){
  const q=query.trim().toLowerCase();const qd=q.replace(/\D/g,'');
  const cs=all().filter(c=>filter==='all'||(filter==='unpaid'?c.payment!=='Paid':c.st===filter))
    .filter(c=>!q||c.name.toLowerCase().includes(q)||(qd&&c.phone.includes(qd)))
    .sort((a,b)=>isT()?T.rank(a)-T.rank(b):a.days-b.days);
  const live=cs.filter(c=>c.st!=='expired'),dead=cs.filter(c=>c.st==='expired').sort((a,b)=>b.days-a.days);
  return paged('members',live.concat(dead),c=>row(c))||'<p class="empty">No '+one()+'s match.</p>';
}
/* Adding or editing a member happens on a small card over whatever page is open. */
function addCard(){
  const c=editId?S.clients.find(x=>x.id===editId):null;
  form=form||{plan:c?c.plan:(S.plans[0]||{}).name,start:c?c.start:tdy(),payment:c?c.payment:'Paid'};
  form.rolling??=c?!!c.rolling:rollsBefore();
  const d=form.draft; // what was typed before the card was closed, or before a save that failed
  const plans=plansFor(c),plan=plans.find(p=>p.name===form.plan)||plans[0]||{months:1,price:0};
  const ph=d?d.phone:c?localPhone(c.phone,S.settings.cc||'91'):'',note=d?d.notes:c?c.notes:'',mail=d?d.email||'':c&&c.email||'';
  openSheet(`<form id="f" class="mini" novalidate>
    <div class="mini-top"><h2>${(c?'Edit ':'New ')+one()}</h2><button class="x" type="button" data-act="close" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <div class="group">
      <label class="cell" for="f-name"><span>Name</span><input id="f-name" name="name" required autocomplete="off" autocapitalize="words" enterkeyhint="next" placeholder="Rahul Verma" value="${esc(d?d.name:c?c.name:'')}"></label>
      <label class="cell" for="f-phone"><span>${inIndia()?'WhatsApp':'Mobile'}</span><i>+${esc(S.settings.cc||'91')}</i><input id="f-phone" name="phone" type="tel" inputmode="numeric" maxlength="20" required placeholder="${inIndia()?'10-digit mobile':'Mobile number'}" value="${esc(ph)}"></label>
      ${!inIndia()||mail||sendBy()==='Email'?'<label class="cell" for="f-email"><span>Email</span><input id="f-email" name="email" type="email" inputmode="email" autocomplete="off" autocapitalize="none" maxlength="200" placeholder="If you have it" value="'+esc(mail)+'"></label>':''}
    </div>
    <div class="mini-plans" role="group" aria-label="Plan" style="--c:${Math.min(4,plans.length||1)}">${plans.map(p=>'<button type="button" data-plan="'+esc(p.name)+'" aria-pressed="'+(p.name===form.plan)+'"><b>'+esc(p.name)+'</b><span>'+esc(cur())+money(p.price)+'</span></button>').join('')}</div>
    ${isT()?T.form.fields(c,form):''}
    <div class="group half">
      <label class="cell up" for="f-start"><span>Starts</span><input id="f-start" name="start" type="date" required value="${esc(form.start)}"></label>
      <label class="cell up" for="f-amount"><span>Amount (${esc(cur())})</span><input id="f-amount" name="amount" type="number" inputmode="${digits()}" step="any" min="0" value="${esc(d?d.amount:c&&c.plan===form.plan?c.amount:plan.price)}"></label>
    </div>
    <div class="group"><button class="cell" type="button" role="switch" id="f-paid" aria-checked="${form.payment==='Paid'}"><span id="f-paidt"></span><em class="tog"></em></button>${!inIndia()||form.rolling?'<button class="cell" type="button" role="switch" id="f-roll" aria-checked="'+form.rolling+'"><span>Renews by itself</span><em class="tog"></em></button>':''}</div>
    <label class="group" id="notebox" for="f-notes"${note?'':' hidden'}><textarea id="f-notes" name="notes" rows="2" aria-label="Notes" placeholder="${isT()?'Goal, injury, anything to remember':'Goal, trainer, timing…'}">${esc(note)}</textarea></label>
    <div class="mini-end"><span id="sum"></span><button type="button" id="addnote"${note?' hidden':''}>Add a note</button></div>
    ${isT()?'<p class="sub chg-note" id="f-clash" hidden></p>':''}
    <p class="err" id="ferr" role="alert" hidden></p>
    <button class="btn hot block" id="save" type="submit">${c?'Save changes':'Add '+one()}</button>
  </form>`,'pop');
  bindForm();
}
const digits=()=>inIndia()?'numeric':'decimal';
/* A gym that lets one membership run on usually does so for the next one too. */
const ROLLS='gymos-rolls';
const rollsBefore=()=>{try{return!inIndia()&&localStorage.getItem(ROLLS)==='1'}catch(e){return false}};
/* A member keeps the plan they joined on, even if it was changed or removed since. */
function plansFor(c){
  if(!c||!c.months||!c.plan)return S.plans;
  const own=S.plans.find(p=>p.name===c.plan);
  return own?S.plans.map(p=>p===own?{...p,months:c.months}:p):[{name:c.plan,months:c.months,price:c.amount},...S.plans];
}
function updSum(){
  const c=S.clients.find(x=>x.id===editId),plans=plansFor(c),p=plans.find(p=>p.name===form.plan)||plans[0]||{months:1};
  const from=$('#f-start').value||tdy(),end=samePeriod(c,from,p.months)?c.expiry:addMonths(from,p.months),roll=$('#f-roll');
  if(roll)roll.hidden=!!p.sessions; // a pack of sessions ends when it is used up
  $('#sum').innerHTML=roll&&!p.sessions&&form.rolling?'Renews on <b>'+esc(nice(addDays(end,1)))+'</b>':'Valid till <b>'+esc(nice(end))+'</b>';
  $('#f-paidt').textContent=form.payment==='Paid'?'Paid':'Not paid yet';
}
/* An empty list says why it is empty and who comes next. */
function nobodyDue(){
  const next=all().filter(c=>c.st==='active').sort((a,b)=>a.days-b.days)[0];
  return barbell('rack')+'<p class="empty">Nobody needs a renewal reminder today. Members show up here '+rd()+' days before their plan ends.'+
    (next?' Next is <b>'+esc(next.name)+'</b>, whose plan ends on '+esc(nice(next.expiry))+'.':'')+'</p>';
}
V.reminders=()=>{
  const s=stats();const recent=s.expired.filter(c=>c.days>=-30);
  return `<h1>Reminders</h1><p class="sub" style="margin:8px 0 16px">Each button opens ${WAYS[sendBy()].app} with a clear message already typed. You just press send.</p>
  ${toRemind().length>1?'<button class="btn wa block'+WAYS[sendBy()].cls+'" data-act="queue" style="margin-bottom:12px;min-height:54px">'+WAYS[sendBy()].icon+'Remind all '+toRemind().length+', one after another</button>':''}
  ${alertCard()}
  <div class="grid" style="margin-top:0">
  ${CL.remindCards()}
  <section class="card"><h2>Ending in ${rd()} days <small>${s.soon.length}</small></h2><div class="list">${s.soon.map(c=>remRow(c,'soon','Remind')).join('')||nobodyDue()}</div></section>
  <section class="card"><h2>Payment pending <small>${esc(cur())}${money(s.due)}</small></h2><div class="list">${paged('pending',s.pending,c=>remRow(c,'pay','Ask'))||'<p class="empty">Everyone has paid.</p>'}</div></section>
  <section class="card"><h2>Expired, last 30 days <small>${recent.length}</small></h2><div class="list">${paged('expired',recent,c=>remRow(c,'expired','Win back'))||'<p class="empty">No recent expiries.</p>'}</div></section>
  </div>`;
};
/* The owner's own report goes the way their messages go. */
const me=()=>({phone:S.settings.ownerPhone,email:S.settings.ownerEmail}),ownerWay=()=>howFor(me());
const reportBtn=()=>{const l=sendLink(me(),reportText());return '<a class="btn wa'+l.cls+'" '+l.attrs+'>'+l.icon+({WhatsApp:'Send to my WhatsApp',Text:'Text it to me',Email:'Email it to me'})[l.how]+'</a>'};
V.report=()=>{
  const s=stats();const tot=Math.max(1,s.cs.length);const B=[['Active',s.active.length,'#2f56e8'],['Ending soon',s.soon.length,'#ec4a22'],['Expired',s.expired.length,'#c8102e'],['Unpaid',s.pending.length,'#e0a100']];
  return `<h1>Daily report</h1><p class="sub" style="margin:8px 0 16px">${esc(nice(tdy()))} · send it to your ${ownerWay()==='WhatsApp'?'WhatsApp':ownerWay()==='Text'?'phone':'email'} in one tap</p>
  <div class="grid two" style="margin-top:0">
    <section class="card"><h2>Members <small>${s.cs.length} total</small></h2>
      <div class="bars">${B.map(b=>'<div class="bar"><span>'+b[0]+'</span><div><i style="width:'+(b[1]/tot*100).toFixed(1)+'%;--c:'+b[2]+'"></i></div><b>'+b[1]+'</b></div>').join('')}</div>
      <div class="kpis"><div class="kpi"><b data-pre="${esc(cur())}" data-n="${s.due}">${esc(cur())}${money(s.due)}</b><span>Payment pending</span></div><div class="kpi"><b data-pre="${esc(cur())}" data-n="${s.collected}">${esc(cur())}${money(s.collected)}</b><span>Collected this month</span></div>
      <div class="kpi"><b>${s.joined}</b><span>New this month</span></div><div class="kpi"><b>${s.soon.length}</b><span>Reminders due</span></div></div>
    </section>
    <section class="card"><h2>Message to owner</h2>
      <pre class="rep" id="rep">${esc(reportText())}</pre>
      <div class="actions">
        ${S.settings.ownerPhone?reportBtn():'<a class="btn" href="#settings">Add your WhatsApp number</a>'}
        <button class="btn" id="copy" type="button">Copy</button>
      </div>
    </section>
  </div>`;
};

/* ---------- member sheet ---------- */
const phone=matchMedia('(max-width:699px)');
let opener=null;
/* kind 'pop' is a small card in the middle of the screen, 'side' a panel from the right; without it, a sheet from the bottom. */
function openSheet(html,kind=''){
  const s=$('#sheet'),sc=$('#scrim');
  if((s.dataset.kind||'')!==kind){ // start from the other shape's closed position, without sliding between the two
    s.style.transition='none';sc.classList.remove('on');s.classList.toggle('pop',kind==='pop');s.classList.toggle('side',kind==='side');s.dataset.kind=kind;void s.offsetWidth;s.style.transition='';
  }
  const fresh=!sc.classList.contains('on');
  s.innerHTML='<div class="grab"></div>'+html;
  if(!fresh)return;
  opener=document.activeElement;
  s.scrollTop=0;s.style.removeProperty('--drag');
  document.documentElement.style.setProperty('--mid',scrollY+innerHeight/2+'px'); // the page shrinks towards the middle of the screen
  sc.inert=false;sc.classList.add('on');document.documentElement.classList.add('sheeted');
  s.focus({preventScroll:true});
}
function closeSheet(){
  const sc=$('#scrim');if(!sc.classList.contains('on'))return;
  if($('#sheet').contains(document.activeElement))document.activeElement.blur(); // puts the keyboard away
  sc.classList.remove('on');sc.inert=true;document.documentElement.classList.remove('sheeted');
  if(opener&&opener.isConnected)opener.focus({preventScroll:true});
}
/* Pull the sheet down, or the side panel to the right, to put it away. Pulling the other way gives a little and springs back. */
{
  const s=$('#sheet');let y0=null,x0=0,dy=0,last=0,speed=0,at=0;
  let side=false;const along=t=>side?t.clientX:t.clientY,across=t=>side?t.clientY:t.clientX;
  s.addEventListener('touchstart',e=>{side=s.dataset.kind==='side';y0=e.touches.length===1&&(side||phone.matches)&&!e.target.closest('pre,input,textarea,select')&&(side||s.scrollTop<=0)?along(e.touches[0]):null;x0=across(e.touches[0]);dy=0;speed=0;last=y0;at=e.timeStamp},{passive:true});
  s.addEventListener('touchmove',e=>{
    if(y0===null)return;
    const y=along(e.touches[0]),d=y-y0;
    if(!dy&&(Math.abs(d)<6||Math.abs(across(e.touches[0])-x0)>Math.abs(d)))return;
    if(!side&&d<0&&!dy&&s.scrollHeight>s.clientHeight){y0=null;return} // reading further down
    if(e.cancelable)e.preventDefault();
    speed=(y-last)/Math.max(1,e.timeStamp-at);last=y;at=e.timeStamp;dy=d||.1;
    s.classList.add('held');s.style.setProperty('--drag',(d>0?d:-Math.sqrt(-d)*2)+'px');
  },{passive:false});
  const drop=()=>{if(y0===null)return;y0=null;s.classList.remove('held');if(dy>(side?90:130)||(dy>20&&speed>.5))closeSheet();s.style.removeProperty('--drag')};
  s.addEventListener('touchend',drop);s.addEventListener('touchcancel',drop);
}
/* Everyone who still has to pay: ask on WhatsApp, or tick them off once the money is in. */
function collectRow(c){
  return '<div class="row"><button class="who" data-open="'+esc(c.id)+'"><b>'+esc(c.name)+'</b><span>'+esc(cur()+money(owing(c))+' · '+c.plan)+'</span></button>'+
    callBtn(c,'sm round','')+waBtn(c,'pay','Ask').replace('Sent today','Sent')+'<button class="btn sm" data-act="got" data-id="'+esc(c.id)+'" aria-label="Mark '+esc(c.name)+' as paid">Paid</button></div>';
}
function collect(){
  const s=stats(),n=s.pending.length;
  openSheet('<div class="collect"><h2>Collect payments</h2>'+(n?
    '<p class="sub">'+cur()+money(s.due)+' from '+people(n)+'. Ask opens '+WAYS[sendBy()].app+' with the message ready.</p><div class="list">'+paged('collect',s.pending.sort((a,b)=>owing(b)-owing(a)),collectRow)+'</div>':
    barbell('rack')+'<p class="empty">Everyone has paid.</p>')+'<button class="btn block" data-act="close">Done</button></div>');
}
/* How far the plan has run, from its first day to its last. */
function ranFor(c){
  const total=Math.max(1,Math.round((pd(c.expiry)-pd(c.start))/864e5)+1),used=Math.min(total,Math.max(0,total-c.days-1));
  return '<div class="span '+c.st+'"><div class="track" role="img" aria-label="'+used+' of '+total+' days used"><i style="width:'+(used/total*100).toFixed(1)+'%"></i></div>'+
    '<div><span>'+(c.rolling?'This period':'Started')+'<b>'+esc(nice(c.start))+'</b></span><span>'+(c.leaving?'Last day':c.rolling?'Renews':'Valid till')+'<b>'+esc(nice(c.leaving?endOf(c):c.rolling?addDays(c.expiry,1):c.expiry))+'</b></span></div></div>';
}
function member(id,justPaid){
  if(isT())return T.member(id,justPaid);
  const c=info(S.clients.find(x=>x.id===id)||{});if(!c.id)return;
  const k=kindOf(c),calm=c.payment==='Paid'&&(c.st==='active'||!k); // nothing to ask for yet, so the reminder is a small button
  openSheet(`<div style="display:flex;gap:12px;align-items:center"><span class="av ${c.st}" style="width:52px;height:52px;font-size:18px">${esc(initials(c.name))}</span>
    <div class="who"><h2 style="font-size:24px">${esc(c.name)}</h2><span>${esc(fmtPhone(c.phone))}</span></div></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px">${stPill(c)}${justPaid?payPill(c).replace('p-paid','p-paid stamp'):payPill(c)}</div>
    ${quick(c)}${ranFor(c)}
    <dl class="dl"><dt>Plan</dt><dd>${esc(c.plan)}</dd>
    <dt>Amount</dt><dd>${esc(cur()+money(c.amount))}</dd>${c.owed>1?'<dt>Owes now</dt><dd>'+esc(cur()+money(owing(c)))+'</dd>':''}${c.paidOn?'<dt>Paid on</dt><dd>'+esc(nice(c.paidOn))+'</dd>':''}${c.reminded?'<dt>Last reminder</dt><dd>'+esc(nice(c.reminded))+'</dd>':''}${CL.memberLines(c)}${AT.memberLines(c)}${c.notes?'<dt>Notes</dt><dd>'+esc(c.notes)+'</dd>':''}</dl>
    <div class="sact">
      ${calm?'':'<div class="full">'+waBtn(c,k,k==='expired'?'Send win-back message':k==='pay'?'Send payment reminder':'Send renewal reminder',false).replace('class="btn wa','class="btn wa block')+'</div>'+otherWays(c,k)}
      ${c.payment!=='Paid'?'<button class="btn ink" data-act="paid" data-id="'+esc(c.id)+'">Mark as paid</button>':''}
      <button class="btn hot${c.payment!=='Paid'?'':' full'}" data-act="renew" data-id="${esc(c.id)}">${c.rolling&&c.st!=='expired'?'Change plan':'Renew plan'}</button>
      ${calm&&k?waBtn(c,k,'Send reminder').replace('btn wa sm','btn sm'):''}${waBtn(c,'welcome','Welcome msg').replace('btn wa sm','btn sm'+(calm&&k?'':' full'))}
      ${CL.memberButtons(c)}
      ${helper()?'':'<button class="btn sm full quiet" data-act="del" data-id="'+esc(c.id)+'" style="color:var(--red)">Delete member</button>'}
    </div>`);
}
function renew(id){
  const c=info(S.clients.find(x=>x.id===id));let plan=(S.plans.find(p=>p.name===c.plan)||S.plans[0]).name,pay='Paid';const nx=addDays(c.expiry,1);const st=nx>tdy()&&!(isT()&&c.total)?nx:tdy();
  openSheet(`<h2>Renew ${esc(first(c.name))}'s plan</h2><p class="sub" style="margin-top:6px">${c.owed>1?'Still to pay from before: '+esc(cur()+money(owing(c)))+'. Mark it as paid first if the money came in.':'Current '+(c.rolling?'period':'plan')+' ends '+esc(nice(c.expiry))+'.'}</p>
    <div class="plans" style="margin:12px 0">${S.plans.map(p=>'<button type="button" class="plan" data-rplan="'+esc(p.name)+'"><b>'+esc(p.name)+'</b><span>'+esc(cur())+money(p.price)+'</span></button>').join('')}</div>
    ${isT()?T.carryLine(c):''}<label for="r-start">New period starts<input class="in" id="r-start" type="date" value="${esc(st)}"></label>
    <div class="seg" style="margin:12px 0"><button type="button" class="paid" data-rpay="Paid">Paid</button><button type="button" class="pend" data-rpay="Pending">Not paid yet</button></div>
    <div class="summary" id="r-sum"></div>
    <div class="sact" style="margin-top:12px"><button class="btn" data-act="close">Cancel</button><button class="btn hot" id="r-go">Renew</button></div>`);
  const draw=()=>{
    const p=S.plans.find(x=>x.name===plan)||S.plans[0],s=$('#r-start').value||st;
    document.querySelectorAll('[data-rplan]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.rplan===plan));
    document.querySelectorAll('[data-rpay]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.rpay===pay));
    $('#r-sum').innerHTML=`<div><span>New valid till</span><b>${esc(nice(addMonths(s,p.months)))}</b></div><div style="text-align:right"><span>${isT()&&p.sessions?Math.max(1,p.sessions+(extra()?c.left:0))+' sessions':esc(p.name)}</span><b>${esc(cur()+money(p.price))}</b></div>`;
  };
  $('#r-start').onchange=draw;
  const carry=$('#r-carry');if(carry)carry.onclick=()=>{carry.setAttribute('aria-checked',carry.getAttribute('aria-checked')!=='true');draw()};
  const extra=()=>carry&&carry.getAttribute('aria-checked')==='true';
  document.querySelectorAll('[data-rplan]').forEach(b=>b.onclick=()=>{plan=b.dataset.rplan;draw()});
  document.querySelectorAll('[data-rpay]').forEach(b=>b.onclick=()=>{pay=b.dataset.rpay;draw()});
  $('#r-go').onclick=()=>{tryRun('renewClient',[id,plan,$('#r-start').value,pay,...(isT()?[!!extra()]:[])],'Plan renewed');member(id,pay==='Paid')};
  draw();
}

/* ---------- render & events ---------- */
function toast(t){const el=$('#toast');el.textContent=t;el.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove('on'),2600)}
const pages=()=>isT()?TV:V;
function view(){const v=(location.hash||'#home').slice(1);return pages()[v]?v:'home'}
function render(){
  if(gated||!ready)return;
  const v=view();
  chrome(v);
  $('#view').innerHTML=pages()[v]();
  if(v==='members')slidePill(false);
  if(v==='home')holdPlate();
  AT.shown(v);
  roll();
}
const titles=()=>isT()?T.titles:TITLE;
const TITLE={home:'Home',classes:'Classes',online:'Members online',members:'Members',reminders:'Reminders',report:'Daily report',settings:'Settings',attendance:'Attendance',connect:'Connect machine'};
/* The dark pill behind the chosen filter. */
function slidePill(move){
  const on=document.querySelector('.chip[aria-pressed=true]'),pill=$('.ink-pill');if(!on||!pill)return;
  pill.classList.toggle('go',move);pill.style.setProperty('--x',on.offsetLeft+'px');pill.style.setProperty('--w',on.offsetWidth+'px');
  const box=on.parentNode;box.scrollTo({left:on.offsetLeft-(box.clientWidth-on.offsetWidth)/2,behavior:move&&!calm.matches?'smooth':'instant'});
}
/* Numbers count up from what was last shown, so a payment or a new member is seen to move them. */
const seen={};
function roll(){
  document.querySelectorAll('#view [data-n]').forEach((el,i)=>{
    const key=view()+i,to=Number(el.dataset.n),from=seen[key]||0,pre=el.dataset.pre||'';seen[key]=to;
    if(from===to||calm.matches)return;
    const t0=performance.now();
    const step=t=>{const k=Math.min(1,Math.max(0,(t-t0)/700));el.textContent=pre+money(k<1?Math.round(from+(to-from)*(1-(1-k)**3)):to);if(k<1&&el.isConnected)requestAnimationFrame(step)};
    el.textContent=pre+money(from);requestAnimationFrame(step);
  });
}
/* The plate leans towards a finger or mouse, and spins when tapped. */
function holdPlate(){
  const p=$('#plate');if(!p||calm.matches)return;
  const lean=e=>{const b=p.getBoundingClientRect(),c=v=>Math.max(-1,Math.min(1,v));p.style.setProperty('--ry',c((e.clientX-b.left)/b.width*2-1)*24+'deg');p.style.setProperty('--rx',c((e.clientY-b.top)/b.height*2-1)*-16+'deg')};
  const rest=()=>{p.style.removeProperty('--ry');p.style.removeProperty('--rx')};
  p.onpointerdown=lean;p.onpointermove=lean;p.onpointerleave=p.onpointercancel=rest;
  p.onclick=()=>{p.classList.remove('spin');void p.offsetWidth;p.classList.add('spin')};
}
/* Play the entrance once per visit to a tab, never when data refreshes behind it. */
function enter(dir){
  const v=$('#view');clearTimeout(enter.t);v.classList.remove('enter');void v.offsetWidth;
  v.style.setProperty('--dir',dir);
  [...v.children].forEach((x,i)=>x.style.setProperty('--n',i));v.querySelectorAll('.row').forEach((x,i)=>x.style.setProperty('--n',i+1));
  v.classList.add('enter');enter.t=setTimeout(()=>v.classList.remove('enter'),1100);
}
/* Which tab is lit, and the page's name for the header. */
function tabs(v){
  const all=[...document.querySelectorAll('nav>*:not(.ind)')],nav=$('#nav');nav.dataset.at=v;const at=all.findIndex(a=>a.dataset.v===v);nav.classList.toggle('none',at<0);if(at>=0)nav.style.setProperty('--i',at);
  $('#ttl').textContent=titles()[v]||T.titles[v];
  all.forEach(a=>{if(a.dataset.v===v)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
}
/* Header, tab bar and badge. */
function chrome(v){
  document.body.classList.toggle('trainer',isT());
  if(isT()&&!$('nav [data-v=schedule]')){ // the trainer's bar: Home, Clients, Schedule, Reminders
    const a=$('nav [data-v=report]');a.dataset.v='schedule';a.hash='schedule';a.innerHTML=T.tab;$('nav [data-v=reminders]').before(a);
    $('nav [data-v=members]').lastChild.textContent='Clients';$('nav .add').setAttribute('aria-label','Add client');
    $('#demo').innerHTML=$('#demo').innerHTML.replace('members','clients');
  }
  $('#gym').textContent=G();
  $('#today').textContent=short(tdy());
  $('#demo').hidden=!!S.settings.live;
  accountBar();
  tabs(v);
  const due=toRemind().length;const b=$('#badge');b.classList.toggle('new',b.textContent!==String(due));b.hidden=!due;b.textContent=due;
}
/* New data arrived while the owner may be typing: keep the search box as it is. The member card is outside the page, so it stays too. */
function refresh(){
  if(gated||!ready)return;
  if($('#scrim.on .collect'))collect();
  document.body.classList.remove('roll');$('#view').classList.remove('enter');
  const v=view();
  const q=$('#q');
  if(v==='connect'){chrome(v);return} // the steps redraw their own live part
  if(q&&document.activeElement===q){chrome(v);$('#mlist').innerHTML=memberList();return}
  render();
}

/* ---------- saving: shown at once, saved to the sheet behind it ---------- */
let ready=false,saved=S,waiting=0,line=Promise.resolve();
/* Works out the result here with the same rules as the demo. The sheet's own answer replaces it a moment later. */
function guess(fn,args){
  const g=Object.assign(Object.create(isT()?TrainerDemo:Demo),{db:JSON.parse(JSON.stringify(S)),save(){}});
  g[fn](...args);g.db.today=S.today;return g.db;
}
function run(fn,args,msg){
  try{S=guess(fn,args)}catch(e){toast(e.message);return Promise.reject(e)}
  refresh();if(msg)toast(msg);
  waiting++;
  const job=line.then(()=>call(fn,...args)).then(d=>{waiting--;take(d)},e=>{
    waiting--;
    if(!waiting){S=saved;refresh();if(!gated)load().catch(()=>{})}
    throw e;
  });
  line=job.catch(()=>{});
  return job;
}
/* Owner's details and plans: shown only once the sheet has them, because the owner is waiting for a yes or no. */
function saveSure(fn,args){
  waiting++;
  const job=line.then(()=>call(fn,...args)).then(d=>{
    waiting--;
    if(ME&&!ME.staff)Object.assign(ME,{gym:d.settings.gym,whatsapp:d.settings.ownerPhone||ME.whatsapp,name:d.settings.owner==='Owner'?ME.name:d.settings.owner});
    const{brought,...data}=d;take(data);
    return d;
  },e=>{
    waiting--;
    if(!waiting&&!gated){S=saved;refresh();if(e.code==='changed')load().catch(()=>{})}
    throw e;
  });
  line=job.catch(()=>{});
  return job;
}
const tryRun=(...a)=>run(...a).catch(e=>toast('Not saved. '+((e&&e.message)||'Please try again.')));
/* The sheet's answer. While other saves are still on their way, keep showing them. */
function take(d){saved=d;if(!waiting){const same=JSON.stringify(S)===JSON.stringify(d);S=d;if(!same)refresh();else if(ready&&!gated)chrome(view())}remember();if(d.settings.type!==take.type){take.type=d.settings.type;if(MODE==='api')SK.kind(d.settings.type||'gym');tellWorker()}}
const load=()=>call('getData').then(take);
/* The morning alert arrives without any content, so the service worker needs to know which wording to show. */
function tellWorker(){if(MODE==='api'&&'caches' in window)caches.open('gymos-kind').then(c=>c.put('/kind',new Response(S.settings.type||'gym'))).catch(()=>{})}
window.addEventListener('beforeunload',e=>{if(waiting)e.preventDefault()});

/* The last view is kept on this device so the app opens at once. Signing out removes it. */
const LAST='gymos-last-v1';
function remember(){if(MODE==='api'&&ME)try{localStorage.setItem(LAST,JSON.stringify({ME,data:saved}))}catch(e){}}
function forget(){try{localStorage.removeItem(LAST)}catch(e){}}
function recall(){try{return JSON.parse(localStorage.getItem(LAST)||'null')}catch(e){return null}}
const myZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'';
/* The day it is at the gym, wherever this phone is. */
const gymToday=s=>{try{return new Intl.DateTimeFormat('sv-SE',{timeZone:(s&&s.zone)||'Asia/Kolkata'}).format(new Date())}catch(e){return ymd(new Date())}};
function bindForm(){
  const f=$('#f');updSum();if(isT())T.form.bind(f,form,editId);
  /* Closing the card by accident must not lose what was typed. */
  const keep=()=>{form.start=$('#f-start').value;form.draft={...form.draft,name:$('#f-name').value,phone:$('#f-phone').value,amount:$('#f-amount').value,notes:$('#f-notes').value,email:$('#f-email')?.value||''}};
  f.addEventListener('input',()=>{keep();updSum();$('#ferr').hidden=true});
  $('#f-name').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('#f-phone').focus()}};
  const slide=move=>{const on=f.querySelector('.mini-plans [aria-pressed=true]'),box=on&&on.parentNode;if(!on)return;
    box.classList.toggle('go',move);box.style.setProperty('--x',on.offsetLeft+'px');box.style.setProperty('--y',on.offsetTop+'px');box.style.setProperty('--w',on.offsetWidth+'px');box.style.setProperty('--h',on.offsetHeight+'px')};
  slide(false);
  f.querySelectorAll('[data-plan]').forEach(b=>b.onclick=()=>{form.plan=b.dataset.plan;const p=plansFor(S.clients.find(x=>x.id===editId)).find(x=>x.name===form.plan);
    f.querySelectorAll('[data-plan]').forEach(x=>x.setAttribute('aria-pressed',x===b));slide(true);$('#f-amount').value=p.price;keep();updSum()});
  $('#f-paid').onclick=()=>{form.payment=form.payment==='Paid'?'Pending':'Paid';$('#f-paid').setAttribute('aria-checked',form.payment==='Paid');keep();updSum()};
  const roll=$('#f-roll');if(roll)roll.onclick=()=>{form.rolling=!form.rolling;roll.setAttribute('aria-checked',form.rolling);keep();updSum()};
  $('#addnote').onclick=()=>{$('#notebox').hidden=false;$('#addnote').hidden=true;$('#f-notes').focus()};
  f.onsubmit=e=>{e.preventDefault();const err=$('#ferr');err.hidden=true;
    const data={id:editId,name:$('#f-name').value.trim(),phone:$('#f-phone').value,plan:form.plan,start:$('#f-start').value,amount:$('#f-amount').value,payment:form.payment,notes:$('#f-notes').value,...($('#f-email')?{email:$('#f-email').value.trim()}:{}),...(roll?{rolling:form.rolling&&!roll.hidden}:{}),...(form.draft&&form.draft.join?{join:form.draft.join}:{}),...(isT()?T.form.values(form):{})};
    if(!data.name||phoneOf(data.phone).length<10||!data.start){const b=$('#save');b.classList.remove('nope');void b.offsetWidth;b.classList.add('nope')}
    if(!data.name){err.textContent='Please enter the client name.';err.hidden=false;$('#f-name').focus();return}
    if(phoneOf(data.phone).length<10){err.textContent=inIndia()?'Please enter a 10-digit WhatsApp number.':'Please enter a valid WhatsApp number.';err.hidden=false;$('#f-phone').focus();return}
    if(data.email&&!$('#f-email').checkValidity()){err.textContent='Please check the email address.';err.hidden=false;$('#f-email').focus();return}
    if(!data.start){err.textContent='Please pick a starting date.';err.hidden=false;return}
    const odd=isT()&&T.form.problem(form);if(odd){err.textContent=odd;err.hidden=false;return}
    const wasEdit=!!editId;
    if(!wasEdit&&roll&&!roll.hidden)try{localStorage.setItem(ROLLS,form.rolling?'1':'')}catch(e){}
    if(!wasEdit)data.newId=form.draft&&form.draft.newId?form.draft.newId:'M'+tdy().slice(2).replace(/-/g,'')+'-'+String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000);
    const job=run('saveClient',[data],wasEdit?'Changes saved':'');
    const back=e=>{ // open the form again with everything that was typed
      if(gated)return;
      editId=data.id;form={plan:data.plan,start:data.start,payment:data.payment,rolling:data.rolling,draft:data};
      addCard();const x=$('#ferr');x.textContent='Not saved. '+((e&&e.message)||'Please try again.');x.hidden=false};
    editId='';form=null;
    if(wasEdit){member(data.id);job.catch(back);return}
    const c=info(S.clients.find(x=>x.id===data.newId));
    openSheet(`${barbell('lift')}<h2>${esc(first(c.name))} is in!</h2><p class="sub" style="margin-top:8px"><span id="saving">Saving to your sheet…</span> ${esc(c.plan)} plan, ${c.rolling?'renews on '+esc(nice(addDays(c.expiry,1))):'valid till '+esc(nice(c.expiry))}.</p>
      <div class="sact"><div class="full">${waBtn(c,'welcome',howFor(c)==='WhatsApp'?'Send welcome on WhatsApp':'Send welcome message',false).replace('class="btn wa','class="btn wa block')}</div>
      <button class="btn" data-act="add">Add another</button><button class="btn" data-act="close">Done</button></div>`,'pop');
    job.then(()=>{const x=$('#saving');if(x)x.textContent='Saved to your sheet.'},back);
  };
}

document.addEventListener('click',e=>{
  const t=e.target.closest('[data-open],[data-act],[data-f],[data-remind],[data-more],#copy');if(!t)return;
  if(t.dataset.remind){const id=t.dataset.remind;const inQueue=!!t.closest('.queue');
    setTimeout(()=>{run('markReminded',[id]).catch(()=>{});if(inQueue)queueNext();else if($('#scrim').classList.contains('on')&&$('#sheet').querySelector('[data-act]')&&!$('#sheet .collect'))member(id)},400);return}
  if(t.dataset.more){const k=t.dataset.more;shown[k]=(shown[k]||PAGE)+PAGE;if(k==='members')$('#mlist').innerHTML=memberList();else if(k==='collect')collect();else{const y=scrollY;render();scrollTo(0,y)}return}
  if(t.dataset.open){member(t.dataset.open);return}
  if(t.dataset.f){filter=t.dataset.f;shown.members=PAGE;document.querySelectorAll('[data-f]').forEach(c=>c.setAttribute('aria-pressed',c===t));slidePill(true);$('#mlist').innerHTML=memberList();return}
  if(t.id==='copy'){navigator.clipboard?.writeText(reportText()).then(()=>toast('Report copied'),()=>toast('Select the text to copy'));return}
  const a=t.dataset.act,id=t.dataset.id;
  if(a==='close'){closeSheet();if(t.hash===location.hash)scrollTo(0,0);return}
  if(a==='add'){if(!ready){toast('One moment, still loading');return}if(editId){editId='';form=null}addCard();return}
  if(a==='paid'){tryRun('markPaid',[id],'Marked as paid');member(id,true)}
  if(a==='collect')collect();
  if(a==='got'){if(t.dataset.sure){tryRun('markPaid',[id],'Marked as paid');$('#sheet').focus({preventScroll:true})}else{t.dataset.sure='1';t.classList.add('ink');t.textContent='Sure?'}}
  if(a==='queue')startQueue();
  if(a==='skip')queueNext();
  if(a==='alerts')toggleAlerts(t);
  if(a==='install'&&installer){const p=installer;installer=null;p.prompt();p.userChoice.then(()=>refresh(),()=>{})}
  if(a==='renew')renew(id);
  if(a==='edit'){editId=id;form=null;addCard()}
  if(a==='del'){if(t.dataset.sure){closeSheet();tryRun('deleteClient',[id],One()+' deleted')}else{t.dataset.sure='1';t.textContent='Tap again to delete for good'}}
});
document.addEventListener('input',e=>{if(e.target.id==='q'){query=e.target.value;shown.members=PAGE;$('#mlist').innerHTML=memberList()}});
$('#scrim').addEventListener('click',e=>{if(e.target.id==='scrim')closeSheet()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeSheet()});
let tab=view();
/* #add comes from the phone's app shortcut: open the card over Home. */
function shortcut(){if(location.hash!=='#add')return;history.replaceState(null,'',location.pathname+location.search+'#home');editId='';form=null;addCard()}
window.addEventListener('hashchange',()=>{
  if(location.hash==='#add'&&ready&&!gated){shortcut();return}
  const order=Object.keys(titles()),v=view(),dir=Math.sign(order.indexOf(v)-order.indexOf(tab));tab=v;
  if(loading)skeleton();else render();
  window.scrollTo(0,0);
  if(ready&&!gated)enter(dir);
});
const onScroll=()=>{const c=document.body.classList;c.toggle('scrolled',scrollY>4);c.toggle('titled',scrollY>48&&!gated&&view()!=='home')};
window.addEventListener('scroll',onScroll,{passive:true});
window.addEventListener('resize',()=>slidePill(false));
/* Keep the card in the part of the screen the keyboard leaves free. */
if(window.visualViewport){const vv=visualViewport,fit=()=>{const st=$('#scrim').style;st.setProperty('--kb',Math.max(0,innerHeight-vv.height)+'px');st.setProperty('--vt',vv.offsetTop+'px')};vv.addEventListener('resize',fit);vv.addEventListener('scroll',fit)}
document.fonts.ready.then(()=>slidePill(false));
document.addEventListener('touchstart',()=>{},{passive:true}); // iPhones only show pressed buttons when the page listens for touches
/* Android phones give a small tap back. iPhones do not let web apps do this. */
document.addEventListener('click',e=>{if(e.target.closest('.btn,nav a,.addbtn,.chip,.plan,.seg button,.mini-plans button,#f-paid,#plate'))navigator.vibrate?.(8)});

/* ---------- reminders one after another ---------- */
let queue=[],queueAt=0;
/* Each entry is a client's ID, with its own text when it is not a renewal reminder. */
function startQueue(list=toRemind().map(c=>({id:c.id}))){queue=list;queueAt=-1;queueNext()}
function queueNext(){
  let c,q;do{queueAt++;q=queue[queueAt];c=q&&S.clients.find(x=>x.id===q.id)}while(!c&&queueAt<queue.length);
  if(!c){closeSheet();toast('All reminders done');return}
  c=info(c);const kind=kindOf(c)||'soon',text=q.text||msg(kind,c),app=WAYS[howFor(c)].app,open='Open '+(app==='WhatsApp'?app:app.replace('your ',''));
  openSheet(`<div class="queue"><p class="sub" style="margin:0 0 10px">${queueAt+1} of ${queue.length}</p><div class="bar solo"><div><i style="--c:#1fa855;width:${((queueAt+1)/queue.length*100).toFixed(1)}%"></i></div></div>
    <div class="named"><div><h2 style="font-size:26px">${esc(c.name)}</h2><p class="sub" style="margin:6px 0 14px">${esc(q.sub||c.plan+' · '+left(c))}</p></div>${callBtn(c)}</div>
    <pre class="rep" style="background:var(--card)">${esc(text)}</pre>
    <div class="sact"><div class="full">${q.text?T.wa(c,text,open,q.key,'block'):waBtn(c,kind,open,false).replace('class="btn wa','class="btn wa block')}</div>
    <button class="btn" data-act="close">Stop</button><button class="btn" data-act="skip">Skip</button></div>
    <p class="sub" style="margin:12px 0 0">Press send in ${app}, then come back here for the next one.</p></div>`);
}

/* ---------- morning alert on this phone ---------- */
let alertsOn=false,installer=null;
const alertPage=()=>['reminders','settings'].includes(view());
/* Android and desktop Chrome offer this when the app can be installed. */
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installer=e;if(alertPage())refresh()});
window.addEventListener('appinstalled',()=>{installer=null;if(alertPage())refresh()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&alertPage()&&!$('#scrim').classList.contains('on'))refresh()}); // back from browser settings
const canAlert=MODE==='api'&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
const phonePush=()=>navigator.serviceWorker.getRegistration().then(r=>r?r.pushManager.getSubscription():null);
/* Why this browser cannot show the alert, or nothing when it can. */
function alertBlocked(){
  if(MODE!=='api')return '';
  if(!canAlert)return /iPhone|iPad/.test(navigator.userAgent)?'On an iPhone, tap Share, then Add to Home Screen. Open GymOS from there to turn this on.':'This browser cannot show alerts. Open GymOS in Chrome to turn this on.';
  return Notification.permission==='denied'?'Notifications are blocked for GymOS. Tap the icon beside the web address, open Permissions or Site settings, and allow Notifications. Then come back here.':'';
}
function alertCard(){
  if(MODE!=='api'||helper())return '';
  const at=reportAt(),why=alertBlocked();
  const card=(text,button='')=>'<div class="card alerts"><div><b>Morning alert</b><span>'+text+'</span></div>'+button+'</div>';
  if(why)return card(why);
  const install=installer?'<button class="btn sm" data-act="install">Add to home screen</button>':'';
  return card((alertsOn?'This phone gets an alert at '+at+(isT()?' on days with sessions or packs about to end.':' when plans are about to end.'):'Get an alert at '+at+(isT()?' on days with sessions or packs about to end.':' when plans are about to end.')),
    '<div class="actions">'+install+'<button class="btn sm'+(alertsOn?'':' ink')+'" data-act="alerts">'+(alertsOn?'Turn off':'Turn on')+'</button></div>');
}
async function toggleAlerts(b){
  b.disabled=true;
  try{
    if(alertsOn){await alertsOff();toast('Morning alert is off')}
    else{
      if(await Notification.requestPermission()!=='granted')throw new Error('Allow notifications for this app in your browser settings, then try again.');
      const reg=await navigator.serviceWorker.ready,old=await reg.pushManager.getSubscription();
      if(old)await old.unsubscribe();
      const key=await api('/api/push-key',{});
      const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      await api('/api/push-on',{endpoint:sub.endpoint});
      alertsOn=true;toast('Morning alert is on');
      reg.showNotification('Morning alert is on',{body:isT()?'This is how GymOS will tell you about the day ahead.':'This is how GymOS will tell you when plans are about to end.',icon:'/icons/icon-192.png?v=2',tag:'morning'}).catch(()=>{});
    }
  }catch(e){toast(e.name==='AbortError'?'This browser could not turn on alerts.':e.message)}
  refresh();
}
async function alertsOff(){
  const sub=await phonePush();
  if(sub){await api('/api/push-off',{endpoint:sub.endpoint}).catch(()=>{});await sub.unsubscribe()}
  alertsOn=false;
}
if(canAlert)phonePush().then(s=>{if(s){alertsOn=true;if(alertPage())refresh()}}).catch(()=>{});

/* ---------- account, setup and plans ---------- */

/* What GymOS costs is in the money of the owner's country, which need not be the money in their sheet. */
const cash=()=>ME.money||{currency:'INR',cur:'₹',lang:'en-IN'},price=n=>cash().cur+n.toLocaleString(cash().lang);
const perMonth=p=>p.months>1?price(Math.round(p.price/p.months))+' a month':'One month';
const daysText=n=>n+(n===1?' day':' days');
const ownerName=()=>ME&&ME.staff?ME.name:S.settings.owner&&S.settings.owner!=='Owner'?S.settings.owner:ME?ME.name||'':'';
const myInitials=()=>initials(ownerName()||(ME?ME.email:G()));
const FREE={trial:'Free trial',free:'Free access'};
/* A paid plan, or free access given by GymOS, can run for months, so it is only counted down near its end. */
const onDays=()=>ME.access.status==='trial'||(ME.access.status==='free'||ME.access.status==='paid')&&ME.access.daysLeft<=7;
function accountBar(){
  const m=$('#me'),t=$('#trial');m.hidden=false;m.textContent=myInitials();
  if(!ME)return;
  t.hidden=!onDays();t.textContent=daysText(ME.access.daysLeft)+' left';
}
function planList(){return '<div class="price">'+ME.plans.map(p=>'<div class="plan"><span><b>'+esc(p.name)+'</b><span>'+esc(perMonth(p))+'</span></span>'+(ME.billing?'<button class="btn hot" type="button" data-pay="'+esc(p.id)+'">Pay '+esc(price(p.price))+'</button>':'<span class="amt">'+esc(price(p.price))+'</span>')+'</div>').join('')+'</div>'}
const payNote=()=>'<p class="note">Online payment is not open yet. <a href="/contact" target="_blank" rel="noopener">Contact us</a> to keep using GymOS. Everything you saved stays in your Google Sheet.</p>';
const payFoot=()=>ME.billing?'<p class="note">'+(cash().currency==='INR'?'Pay by UPI, card or net banking through Razorpay. ':'Pay by card on the secure page of our payment partner, Dodo Payments. Tax may be added there. ')+(ME.access.ok?'Your new plan starts when your current days end, so you lose nothing by paying early. ':'')+'It does not renew by itself.</p>':payNote();

/* ---------- paying for GymOS ---------- */
/* The order is remembered for an hour, in case the phone closes the app while the owner is in their UPI app. */
const ORDER='gymos-order';let paying=false;
function openOrder(){try{const o=JSON.parse(localStorage.getItem(ORDER));return o&&Date.now()-o.at<36e5?o.id:''}catch(e){return''}}
function keepOrder(id){try{id?localStorage.setItem(ORDER,JSON.stringify({id,at:Date.now()})):localStorage.removeItem(ORDER)}catch(e){}}
/* Our server asks Razorpay; what this page believes does not count. */
const checkOrder=id=>api('/api/pay/check',{order:id}).then(r=>{if(r.paid)keepOrder('');return r.paid});
const loadScript=(src,there,sorry)=>new Promise((res,rej)=>{if(there()){res();return}const s=document.createElement('script');s.src=src;s.onload=res;s.onerror=()=>{s.remove();rej(new Error(sorry))};document.head.append(s)});
function pay(b){
  if(paying)return;paying=true;
  const label=b.textContent,all=document.querySelectorAll('[data-pay]'),free=()=>{all.forEach(x=>{x.disabled=false});b.textContent=label};
  all.forEach(x=>{x.disabled=true});b.textContent='Opening…';
  Promise.all([api('/api/pay/order',{plan:b.dataset.pay}),cash().currency==='INR'?loadScript('https://checkout.razorpay.com/v1/checkout.js',()=>window.Razorpay,'Could not open the payment page. Check your internet and try again.'):null]).then(([o])=>{
    if(o.url){location.href=o.url;return} // abroad the payment page is a page of its own, and comes back here
    keepOrder(o.order);free();closeSheet();
    new Razorpay({key:o.key,order_id:o.order,amount:o.amount,currency:'INR',name:'GymOS',description:o.plan+' plan',image:location.origin+'/icons/icon-192.png',
      prefill:{name:ownerName(),email:ME.email,contact:ME.whatsapp?'+'+ME.whatsapp:''},theme:{color:'#c93a17'},
      handler:()=>afterPay(o.order,true),modal:{ondismiss:()=>afterPay(o.order,false)}}).open();
  }).catch(e=>{paying=false;free();toast(e.message)});
}
/* Closing the window can also follow a payment made in another app, so that is checked too. */
function afterPay(id,done){
  paying=false;if(done)toast('Checking your payment…');
  checkOrder(id).then(paid=>{
    if(paid)return start().then(()=>{if(!gated)openSheet(popTop('Payment received')+'<p class="sub" style="margin:0 4px 16px">Thank you! GymOS is paid until '+esc(planUntil())+'.</p><button class="btn hot block" data-act="close">Done</button>','pop')});
    if(done)throw 0;
  }).catch(()=>{if(done)openSheet(popTop('Payment is being confirmed')+'<p class="sub" style="margin:0 4px 16px">Please do not pay again. Your plan opens as soon as your bank confirms it, usually within a few minutes.</p><button class="btn hot block" data-recheck="'+esc(id)+'">Check again</button>','pop')});
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-pay],[data-recheck]');if(!b)return;if(b.dataset.pay)pay(b);else{closeSheet();afterPay(b.dataset.recheck,true)}});

/* The free trial or the plan is about to end: say so once a day. An app left open on the home screen asks again when it comes back to the front. */
const TOLD='gymos-trial-told';
function trialNotice(){
  if(!ME||helper()||!ready||gated||paying||document.hidden||!ME.access.ok||$('#scrim').classList.contains('on'))return;
  const end=new Date(ME.access.until),n=Math.ceil((end-Date.now())/864e5),day=ymd(new Date());
  if(n<1){ // it ended while the app was open: the account's answer brings up the plans screen
    if(Date.now()-(trialNotice.asked||0)>6e4){trialNotice.asked=Date.now();start()}
    return;
  }
  if(n>(ME.warnDays||0))return;
  try{if(localStorage.getItem(TOLD)===day)return;localStorage.setItem(TOLD,day)}catch(e){if(trialNotice.told)return;trialNotice.told=true}
  const when=ymd(end)===day?'today':ymd(end)===addDays(day,1)?'tomorrow':'on '+short(ymd(end));
  openSheet(popTop((FREE[ME.access.status]||'Your plan')+' ends '+when)+'<p class="sub" style="margin:0 4px 16px">After that the app locks until you '+(FREE[ME.access.status]?'have a plan':'renew')+'.</p>'+planList()+payFoot()+'<button class="btn '+(ME.billing?'':'hot ')+'block" data-act="close">'+(ME.billing?'Not now':'Got it')+'</button>','pop');
}
document.addEventListener('visibilitychange',trialNotice);
const IC={
  home:'<path d="M4 10.5l8-6.5 8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
  finger:'<path d="M5.5 8.2a7.8 7.8 0 0 1 13 0M4.6 14.5c.5-1 .7-2 .7-3M19.4 15.5c.3-1.4.4-2.8.3-4.2M8.6 19.2c1.2-2.2 1.7-4.6 1.6-7.2a1.8 1.8 0 0 1 3.6 0c.1 3-.4 5.700-1.600 8.300M7.400 16.300c.5-1.400.7-2.900.7-4.400a3.900 3.900 0 0 1 7.800 0c.1 2.400-.1 4.600-.7 6.700"/>',
  gear:'<path d="M4 7h9M17.5 7H20M4 17h2.5M11 17h9"/><circle cx="15.2" cy="7" r="2.2"/><circle cx="8.8" cy="17" r="2.2"/>',
  sheet:'<rect x="4.5" y="4" width="15" height="16" rx="2"/><path d="M4.5 9.5h15M4.5 14.8h15M10 9.5V20"/>',
  card:'<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M3.5 10h17"/>',
  chart:'<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  help:'<circle cx="12" cy="12" r="8.3"/><path d="M9.7 9.7a2.35 2.35 0 1 1 3.5 2c-.8.5-1.2.9-1.2 1.8M12 16.3v.1"/>',
  out:'<path d="M10 4.5H6a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h4M15 8.5l3.5 3.5-3.5 3.5M18.2 12H10"/>',
};
const icon=n=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">'+IC[n]+'</svg>';
const CROSS='<button class="x" type="button" data-act="close" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
const myPlan=()=>FREE[ME.access.status]||((ME.plans.find(p=>p.id===ME.access.plan)||{}).name||'');
const planUntil=()=>nice(ymd(new Date(ME.access.until)));
/* The panel behind the round button at the top right. */
/* theme.js, loaded with the page, does the switching. */
const FLIP='<button class="lamp" type="button" aria-label="Switch between light and dark"><svg class="sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/></svg><svg class="moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/></svg></button>';
function sidePanel(){
  const at=view(),name=gated&&ME?ME.gym||'GymOS':G();
  const top='<div class="side-top"><div><h2>'+esc(name)+'</h2><p>'+esc(ME?ME.email:ownerName())+'</p></div><span class="acts">'+FLIP+CROSS+'</span></div>';
  const go=(attr,n,label,value='')=>'<a class="go" '+attr+'>'+icon(n)+'<span>'+label+'</span>'+(value?'<em>'+esc(value)+'</em>':'')+'</a>';
  const page=(v,n,label)=>go('href="#'+v+'" data-act="close"'+(at===v?' aria-current="page"':''),n,label);
  openSheet(top+'<div class="menu">'+(gated?'':page('home','home','Dashboard')+page('attendance','finger','Attendance')+(isT()?page('report','chart','Report'):S.classes?page('classes','card','Classes'):'')+page('settings','gear','Settings'))+
    (ME&&ME.sheetUrl?go('href="#" data-go="plans"','card','GymOS plan',myPlan())+(ME.sheetUrl?go('href="'+esc(ME.sheetUrl)+'" target="_blank" rel="noopener"','sheet','Google Sheet'):''):'')+
    (ME&&ME.admin?go('href="/admin"','chart','Admin dashboard'):'')+go('href="/contact" target="_blank" rel="noopener"','help','Help')+'</div><div class="menu end">'+
    (ME?go('href="#" data-go="logout"','out','Sign out'):go('href="/auth/google"','out','Continue with Google'))+'</div>','side');
}

/* ---------- settings ---------- */
/* One line of an owner's own details. Tapping it opens a small card to change it. */
const setLine=(attr,label,value='',sub='',tag='button')=>'<'+tag+' class="set" '+(tag==='button'?'type="button" ':'')+attr+'><span>'+esc(label)+(sub?'<small>'+esc(sub)+'</small>':'')+'</span><b>'+esc(value)+'</b></'+tag+'>';
const FIELD={
  gym:{get label(){return isT()?'Business name':'Gym name'},type:'text',attr:'maxlength="80" autocapitalize="words"',effect:()=>'Changes in the app, your Google Sheet, WhatsApp messages and the daily report.'},
  owner:{label:'Your name',type:'text',attr:'maxlength="80" autocapitalize="words"',effect:()=>'Changes in the app and your Google Sheet.'},
  ownerPhone:{label:'WhatsApp',type:'tel',attr:'maxlength="20" inputmode="tel"',show:v=>v?fmtPhone(phoneOf(v)):'',effect:()=>'Your daily report will open a chat with this number.'},
  remindDays:{label:'Remind before plan ends',type:'number',attr:'min="1" max="30" inputmode="numeric"',show:v=>daysText(Number(v)),effect:v=>One()+'s will show up in Reminders '+daysText(Number(v))+' before their plan ends.'},
  lowSessions:{label:'Remind when sessions left',type:'number',attr:'min="1" max="20" inputmode="numeric"',show:v=>v+(Number(v)===1?' session':' sessions'),effect:v=>'Clients will show up in Reminders when '+v+(Number(v)===1?' session is':' sessions are')+' left in their pack.'},
  cancelHours:{label:'Cancel notice',type:'number',attr:'min="0" max="72" inputmode="numeric"',show:v=>Number(v)?v+(Number(v)===1?' hour':' hours'):'No rule',effect:v=>Number(v)?'Your WhatsApp messages will ask clients to tell you '+v+' hours before. You still decide each time if a missed session counts.':'Your WhatsApp messages will not mention a rule.'},
  reportHour:{label:'Morning alert time',show:v=>hourText(Number(v)),effect:v=>'The morning alert will come at about '+hourText(Number(v))+(S.settings.zone&&S.settings.zone!=='Asia/Kolkata'?' where your gym is.':', India time.')},
  zone:{label:'Time zone',options:()=>{let l=[];try{l=Intl.supportedValuesOf('timeZone')}catch(e){}return [...new Set([setting('zone'),...l])].sort().map(z=>[z,z.replace(/_/g,' ')])},show:v=>String(v).replace(/_/g,' '),effect:()=>'Due dates, the day\'s lists and the morning alert follow this clock.'},
  sendBy:{label:'Send messages by',options:()=>['WhatsApp','Text','Email'].map(v=>[v,v]),effect:v=>({WhatsApp:'Reminders open WhatsApp with the message ready.',Text:'Reminders open your messages app. Your phone plan may charge for texts.',Email:'Reminders open your email app. Members without an email address are asked another way.'})[v]+' You press send yourself.'},
  payLink:{label:'Payment link',type:'url',attr:'maxlength="500" inputmode="url" autocapitalize="none" placeholder="https://"',empty:true,note:'The page where members pay you, such as a Stripe payment link, PayPal.Me or Square. Write {amount} where the amount belongs, if your link can take one.',show:v=>v?String(v).replace(/^https:\/\//,''):'',effect:v=>v?'It is added to payment and renewal messages.':'Messages will not carry a payment link any more.'},
  unit:{label:'Weight in',options:()=>[['kg','kg'],['lb','lb']],effect:()=>'Weights already saved are shown in the new unit. Your sheet always keeps kg.'},
  waiver:{label:'Waiver',area:true,empty:true,note:'The text new members must agree to and sign with their name. Ask somebody who knows your local law to check it.',show:v=>v?String(v).slice(0,60)+(String(v).length>60?'…':''):'',effect:v=>v?'New members sign this wording from now on. Every wording is kept in your sheet.':'New members will not be asked to sign anything.'},
  bookDays:{label:'Days',days:true,effect:()=>'Clients can book on these days.'},
  bookHours:{label:'Hours',hours:true,effect:()=>'Clients can book inside these hours.'},
  bookMins:{label:'Session length',type:'number',attr:'min="15" max="240" inputmode="numeric"',show:v=>v+' minutes',effect:v=>'Free times are offered every '+v+' minutes.'},
};
/* A number without its country code gets the gym's, as on the server. */
const phoneOf=v=>fullPhone(v,S.settings.cc||'91');
const inIndia=()=>(S.settings.cc||'91')==='91';
/* Somebody who helps at the desk, signed in with their own account. */
const helper=()=>!!(ME&&ME.staff);
const showField=(k,v)=>FIELD[k].show?FIELD[k].show(v):String(v??'');
const setting=k=>k==='zone'?S.settings.zone||'Asia/Kolkata':k==='sendBy'?sendBy():k==='remindDays'?rd():k==='lowSessions'?S.settings.lowSessions??2:k==='cancelHours'?S.settings.cancelHours??12:k==='owner'?ownerName():S.settings[k]??'';
const fieldLine=k=>setLine('data-field="'+k+'"',FIELD[k].label,showField(k,setting(k))||'Add');
const inPlan=p=>isT()?(p.sessions?p.sessions+(p.sessions===1?' session':' sessions'):'Not counted')+', ':'';
const planLine=p=>inPlan(p)+daysMonths(p.months)+' · '+cur()+money(p.price);
const daysMonths=n=>n+(Number(n)===1?' month':' months');
const onPlan=name=>S.clients.filter(c=>c.plan===name).length;
const people=n=>n===1?'1 '+one():money(n)+' '+one()+'s';

const group=(title,rows,foot='')=>'<section class="sec"><h2>'+title+'</h2><div class="sets">'+rows.join('')+'</div>'+(foot?'<p>'+foot+'</p>':'')+'</section>';
/* The switch for this phone's morning alert, or why it cannot be turned on here. */
function alertLine(){
  const why=alertBlocked();
  if(MODE!=='api'||why)return['',why];
  return['<button class="set sw" type="button" role="switch" data-act="alerts" aria-checked="'+alertsOn+'"><span>Alert on this phone</span><em class="tog"></em></button>',''];
}
function settingsList(){
  const [sw,why]=alertLine(),link=(href,label,value='',sub='')=>setLine('href="'+esc(href)+'" target="_blank" rel="noopener"',label,value,sub,'a');
  const help=group('Help',[link('/contact','Contact us'),link('/privacy','Privacy policy'),link('/terms','Terms')])+
    '<div class="sets"><'+(ME?'button type="button" data-go="logout"':'a href="/auth/google"')+' class="set leave">'+(ME?'Sign out</button>':'Continue with Google</a>')+'</div>';
  if(helper())return group('Account',['<div class="set plain"><span>Signed in as</span><b>'+esc(ME.email)+'</b></div>'],'You help at '+esc(G())+'. Plans, prices and settings are changed by the owner.')+CL.settings()+help;
  return group(isT()?'You':'Gym',['gym','owner','ownerPhone',...(inIndia()?[]:['zone']),...(isT()?['unit']:[])].map(fieldLine))+
    group('Plans and prices',[...S.plans.map((p,i)=>setLine('data-editplan="'+i+'"',p.name,cur()+money(p.price),inPlan(p)+daysMonths(p.months)+', '+people(onPlan(p.name)))),
      ...(S.plans.length<12?['<button class="set add-plan" type="button" data-editplan="new"><span>Add a plan</span></button>']:[])])+
    group('Reminders',[...['sendBy','payLink','remindDays',...(isT()?['lowSessions','cancelHours']:[]),'reportHour'].map(fieldLine),sw],why)+
    CL.settings()+
    (noMachines()?'':group('Biometric machine',[setLine('href="#attendance"',AT.has()?'Attendance and machines':'Connect a machine','','Fingerprint or face check-ins','a')]))+
    (ME?group('Account',['<div class="set plain"><span>Google account</span><b>'+esc(ME.email)+'</b></div>',
      setLine('data-go="plans"','GymOS plan',myPlan(),(FREE[ME.access.status]?'Ends ':'Paid until ')+planUntil()),link(ME.sheetUrl,'Google Sheet')]):'')+help;
}
/* Fingerprints have strict laws of their own in the UK and in several US states, so GymOS leaves those machines out there. */
const noMachines=()=>['GB','US'].includes(S.settings.country);
V.settings=()=>'<h1>Settings</h1><div class="settings">'+settingsList()+'</div>';
const T=trainerApp({sendLink,otherWays,sendBy,WAYS,payLine,para,owing,helper,homeCards:()=>CL.homeCards(),remindCards:()=>CL.remindCards(),memberExtras:c=>CL.memberButtons(c),clubLines:c=>CL.memberLines(c),callBtn,quick,state:()=>S,on:isT,view,esc,nice,short,first,initials,money,cur,tdy,rd,when,all,openSheet,closeSheet,run,tryRun,toast,render,refresh,$,WA_ICON,waUrl,waBtn,row,remRow,paged,plateOf,popTop:t=>popTop(t),
  refuse:(...a)=>refuse(...a),DAY,pd,fmtPhone,startQueue:l=>startQueue(l),queueNext:()=>queueNext(),alertCard:()=>alertCard(),payPill,kindOf,daysLeftText,memberLines:c=>AT.memberLines(c),homeCard:()=>AT.homeCard(),more:k=>{shown[k]=(shown[k]||PAGE)+PAGE}});
const AT=attendanceApp({esc,$,all,one,openSheet,closeSheet,toast,render,view,initials,short,addDays,stPill,payPill,waBtn,paged,isT,left,tdy,api,SK,state:()=>S,demo:MODE==='demo',gates:GATES,gate:c=>gate(c),noMachines:()=>noMachines(),helper,popTop:t=>popTop(t),refuse:(...a)=>refuse(...a),WA_ICON});
const CL=clubApp({esc,$,all,info,one,One,openSheet,closeSheet,toast,render,refresh,view,initials,short,nice,first,money,cur,tdy,addDays,isT,api,call,run,tryRun,saveSure,take:d=>take(d),localPhone,sendLink,howFor,inIndia,noMachines:()=>noMachines(),helper,G,setLine,fieldLine,group,people,gates:GATES,gate:c=>gate(c),popTop:t=>popTop(t),refuse:(...a)=>refuse(...a),fmtPhone,phoneOf,
  state:()=>S,me:()=>ME,demo:MODE==='demo',member:id=>member(id),openForm:f=>{editId='';form=f;addCard()},stPill,payPill,setting});
Object.assign(V,AT.V,{online:CL.online,classes:CL.classes});
const TV={...T.V,...AT.V,members:V.members,settings:V.settings,online:CL.online};

const popTop=t=>'<div class="mini-top"><h2>'+esc(t)+'</h2>'+CROSS+'</div>';
function refuse(m,focus){const e=$('#eerr');e.textContent=m;e.hidden=false;const b=$('#e-go');b.classList.remove('nope');void b.offsetWidth;b.classList.add('nope');if(focus)focus.focus()}
/* Step 1: type the new value. */
function editField(k,typed){
  const f=FIELD[k],from=setting(k),v=typed??(k==='ownerPhone'?fmtPhone(from):from),label=' aria-label="'+esc(f.label)+'"';
  const list=k==='reportHour'?Array.from({length:24},(_,h)=>[h,hourText(h)]):f.options&&f.options(),[open,shut]=f.hours?String(v).split(' to '):[];
  openSheet(`<form class="mini" id="efield" novalidate>${popTop(f.label)}
    ${f.days?'<div class="group"><div class="pick" role="group" aria-label="Days">'+WEEK.map(w=>'<button type="button" data-wd="'+w+'" aria-pressed="'+String(v).includes(w)+'" aria-label="'+w+'">'+w[0]+'</button>').join('')+'</div></div>'
    :f.hours?'<div class="group half"><label class="cell up" for="e-v"><span>From</span><input id="e-v" type="time" value="'+esc(open)+'"></label><label class="cell up" for="e-w"><span>To</span><input id="e-w" type="time" value="'+esc(shut)+'"></label></div>'
    :'<label class="group" for="e-v">'+(list?'<select class="one" id="e-v"'+label+'>'+list.map(([x,t])=>'<option value="'+esc(x)+'"'+(String(x)===String(v)?' selected':'')+'>'+esc(t)+'</option>').join('')+'</select>'
      :f.area?'<textarea class="long" id="e-v" rows="8" maxlength="6000"'+label+'>'+esc(v)+'</textarea>':'<input class="one" id="e-v" type="'+f.type+'" '+f.attr+' autocomplete="off"'+label+' value="'+esc(v)+'">')+'</label>'}
    ${f.note?'<p class="sub chg-note">'+esc(f.note)+'</p>':''}
    <p class="err" id="eerr" role="alert" hidden></p>
    <button class="btn hot block" id="e-go" type="submit">Next</button></form>`,'pop');
  const box=$('#e-v');
  document.querySelectorAll('#efield [data-wd]').forEach(b=>b.onclick=()=>b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true'));
  const read=()=>f.days?[...document.querySelectorAll('#efield [aria-pressed=true]')].map(b=>b.dataset.wd).join(', '):f.hours?box.value+' to '+$('#e-w').value:box.value.trim();
  $('#efield').onsubmit=e=>{e.preventDefault();
    let to=read();
    if(!to&&!f.empty)return refuse(f.days?'Please pick at least one day.':'Please fill this in.',box);
    if(f.hours&&!(box.value&&$('#e-w').value&&box.value<$('#e-w').value))return refuse('The end must be later than the start.',$('#e-w'));
    if(k==='ownerPhone'){to=phoneOf(to);if(to.length<10||to.length>15)return refuse('Please enter a valid WhatsApp number.',box)}
    if(k==='remindDays'&&!(/^\d+$/.test(to)&&+to>=1&&+to<=30))return refuse('Please enter a number from 1 to 30.',box);
    if(k==='lowSessions'&&!(/^\d+$/.test(to)&&+to>=1&&+to<=20))return refuse('Please enter a number from 1 to 20.',box);
    if(k==='cancelHours'&&!(/^\d+$/.test(to)&&+to<=72))return refuse('Please enter hours from 0 to 72. Use 0 for no rule.',box);
    if(k==='bookMins'&&!(/^\d+$/.test(to)&&+to>=15&&+to<=240))return refuse('Please enter minutes from 15 to 240.',box);
    if(k==='payLink'&&to&&!/^https:\/\/\S+\.\S+$/.test(to))return refuse('Please paste the whole address. It starts with https://',box);
    if(NUMBERS.includes(k))to=Number(to);
    if(String(to)===String(from))return refuse('That is the same as now.',box);
    // An owner without a name in the sheet is shown the one from Google, but the sheet still says otherwise.
    const typedNow=read();
    review([[f.label,showField(k,from),showField(k,to)]],f.effect(to),'saveSettings',[{[k]:{from:S.settings[k]??'',to}}],()=>editField(k,typedNow));
  };
}
function editPlan(i,typed){
  const old=S.plans[i],v=typed||old||{name:'',months:1,price:'',sessions:''},seenPlans=JSON.parse(JSON.stringify(S.plans));
  const list=()=>seenPlans.map((p,was)=>({...p,was}));
  openSheet(`<form class="mini" id="eplan" novalidate>${popTop(old?'Edit plan':'New plan')}
    <div class="group"><label class="cell" for="p-name"><span>Name</span><input id="p-name" maxlength="40" autocomplete="off" autocapitalize="words" placeholder="e.g. Student" value="${esc(v.name)}"></label></div>
    <div class="group half"><label class="cell up" for="p-months"><span>Months</span><input id="p-months" type="number" inputmode="numeric" min="1" max="60" value="${esc(v.months)}"></label>
      <label class="cell up" for="p-price"><span>Price (${esc(cur())})</span><input id="p-price" type="number" inputmode="${digits()}" step="any" min="0" value="${esc(v.price)}"></label></div>
    ${isT()?'<label class="group" for="p-sessions"><div class="cell"><span>Sessions</span><input id="p-sessions" type="number" inputmode="numeric" min="0" max="500" placeholder="12" value="'+esc(v.sessions||(old?0:''))+'"></div></label><p class="sub chg-note">Type 0 if you do not count sessions on this plan.</p>':''}
    <p class="err" id="eerr" role="alert" hidden></p>
    <button class="btn hot block" id="e-go" type="submit">Next</button>
    ${old&&S.plans.length>1?'<button class="btn block" type="button" id="p-del" style="color:var(--red)">Remove this plan</button>':''}</form>`,'pop');
  const read=()=>({name:$('#p-name').value.trim(),months:$('#p-months').value.trim(),price:$('#p-price').value.trim(),...(isT()?{sessions:$('#p-sessions').value.trim()}:{})});
  const n=old?onPlan(old.name):0;
  $('#eplan').onsubmit=e=>{e.preventDefault();
    const x=read();
    if(!x.name)return refuse('Please enter a plan name.',$('#p-name'));
    if(S.plans.some((p,j)=>j!==i&&p.name.toLowerCase()===x.name.toLowerCase()))return refuse('You already have a plan with this name.',$('#p-name'));
    if(!(/^\d+$/.test(x.months)&&+x.months>=1&&+x.months<=60))return refuse('Months must be a whole number from 1 to 60.',$('#p-months'));
    if(x.price===''||!(+x.price>=0&&+x.price<=1e7))return refuse('Please enter a price.',$('#p-price'));
    if(isT()&&!(/^\d+$/.test(x.sessions)&&+x.sessions<=500))return refuse('Please enter how many sessions, or 0.',$('#p-sessions'));
    const next={name:x.name,months:+x.months,price:+x.price,...(isT()?{sessions:+x.sessions}:{})},back=()=>editPlan(i,x);
    if(!old)return review([['New plan','',next.name],...(isT()?[['Sessions','',next.sessions||'Not counted']]:[]),['Length','',daysMonths(next.months)],['Price','',cur()+money(next.price)]],'You can pick it when you add or renew a '+one()+'.','savePlans',[[...list(),next],seenPlans],back);
    const rows=[],notes=[];
    if(next.name!==old.name){rows.push(['Name',old.name,next.name]);if(n)notes.push(people(n)+' on this plan will show the new name.')}
    if(isT()&&next.sessions!==old.sessions)rows.push(['Sessions',String(old.sessions||'Not counted'),String(next.sessions||'Not counted')]);
    if(next.months!==old.months){rows.push(['Length',daysMonths(old.months),daysMonths(next.months)])}
    if(next.price!==old.price){rows.push(['Price',cur()+money(old.price),cur()+money(next.price)])}
    if(!rows.length)return refuse('Nothing has changed yet.');
    if(next.months!==old.months||next.price!==old.price||next.sessions!==old.sessions)notes.unshift('For new '+one()+'s and renewals.'+(n?' '+(n===1?'The '+one():'The '+money(n)+' '+one()+'s')+' already on it keep'+(n===1?'s':'')+(isT()?' the same sessions, amount and end date.':' the same amount and end date.'):''));
    review(rows,notes.join(' ')||'Changes in the app and your Google Sheet.','savePlans',[list().map((p,j)=>j===i?{...next,was:i}:p),seenPlans],back);
  };
  const del=$('#p-del');if(del)del.onclick=()=>{const x=read();review([['Remove plan',old.name+', '+planLine(old),'']],n?people(n)+' on it '+(n===1?'keeps':'keep')+' the plan until it ends. At renewal you pick another one.':'Nobody is on this plan.','savePlans',[list().filter((p,j)=>j!==i),seenPlans],()=>editPlan(i,x))};
}
/* Step 2: see the old and the new side by side, then say yes. Nothing is saved before that. */
function review(rows,note,fn,args,back){
  const gone=rows.every(r=>!r[2]);
  openSheet(`<div class="mini" id="review">${popTop(gone?'Remove it?':'Is this right?')}
    <div class="group">${rows.map(([l,a,b])=>'<div class="chg"><span>'+esc(l)+'</span>'+(a?'<s><u class="vh">Now: </u>'+esc(a)+'</s>':'')+(b?'<b><u class="vh">New: </u>'+esc(b)+'</b>':'')+'</div>').join('')}</div>
    <p class="sub chg-note">${esc(note)}</p>
    <p class="err" id="eerr" role="alert" hidden></p>
    <div class="sact"><button class="btn" type="button" id="e-back">Go back</button><button class="btn hot" type="button" id="e-go">${gone?'Yes, remove':'Yes, save'}</button></div></div>`,'pop');
  const card=$('#review'),yes=$('#e-go'),no=$('#e-back'),label=yes.textContent;
  $('#sheet').focus({preventScroll:true});
  no.onclick=back;
  const open=()=>card.isConnected&&$('#scrim').classList.contains('on');
  yes.onclick=()=>{
    yes.disabled=no.disabled=true;yes.textContent='Saving…';$('#eerr').hidden=true;
    saveSure(fn,args).then(()=>{if(open())closeSheet();toast(MODE==='api'?'Saved in GymOS and your sheet':'Saved')},e=>{
      if(gated)return;
      const m='Not saved. '+((e&&e.message)||'Please try again.');
      if(!open())return toast(m);
      if(e.code==='changed'){closeSheet();toast(m);return} // the page behind now shows the newer value
      yes.disabled=no.disabled=false;yes.textContent=label;refuse(m);
    });
  };
}
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-field],[data-editplan]');if(!t)return;
  if(t.dataset.field)editField(t.dataset.field);
  else editPlan(t.dataset.editplan==='new'?-1:Number(t.dataset.editplan));
});
function plansSheet(){openSheet('<h2 style="margin-bottom:14px">Plans</h2>'+(ME.access.ok?'<p class="sub" style="margin:-8px 0 14px">'+esc(myPlan())+', '+(FREE[ME.access.status]?'ends ':'paid until ')+esc(planUntil())+'</p>':'')+planList()+payFoot()+'<button class="btn block" data-act="close">Close</button>')}

const GATE={
  setup:()=>`<h1>Set up GymOS</h1><p>We'll make a Google Sheet in your own Drive. Your members or clients are saved there and nowhere else.</p>
    <form id="setup" novalidate>
      <div class="kinds" role="group" aria-label="What do you do?"><button class="plan" type="button" data-kind="gym" aria-pressed="true"><b>I run a gym</b><span>Members, plans and renewals</span></button><button class="plan" type="button" data-kind="trainer" aria-pressed="false"><b>I'm a trainer</b><span>Clients, sessions and schedule</span></button></div>
      <label for="s-gym"><span id="s-name">Gym name</span><input class="in" id="s-gym" autocomplete="organization" maxlength="80" placeholder="e.g. Iron Pulse Fitness" value="${esc(ME.gym)}"></label>
      <label for="s-wa">Your WhatsApp number<span class="ph"><select class="in cc" id="s-cc" aria-label="Country">${COUNTRIES.map(c=>'<option value="'+c.id+'">'+'+'+c.cc+' '+esc(c.name)+'</option>').join('')}</select><input class="in" id="s-wa" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="20" placeholder="Mobile number"></span></label>
      <p class="err" id="gerr" role="alert" hidden></p>
      <button class="btn hot block" id="s-go" type="submit" style="min-height:54px;font-size:17px">Create my sheet</button>
    </form>${ME.picker?'<p class="or">Already have a GymOS sheet?</p><button class="btn block" data-go="pick">Use my existing sheet</button>':''}`,
  reconnect:()=>helper()?`<h1>Google Sheets is not connected</h1><p>Ask the owner to open GymOS and connect it again. Then come back here.</p><button class="btn hot" data-go="retry">Try again</button>`:`<h1>Allow Google Sheets</h1><p>The app needs your permission to save members in your Google Sheet. On the next screen, keep the Google Drive box ticked and tap Continue.</p>
    <a class="btn hot block" href="/auth/google?reconnect" style="min-height:54px;font-size:17px">Connect Google Sheets</a>`,
  sheet_missing:()=>`<h1>We can't find your sheet</h1><p>Your Google Sheet or its Clients tab was deleted. If the sheet is in your Google Drive bin, restore it and try again.</p>
    <p class="err" id="gerr" role="alert" hidden></p>
    <div class="actions"><button class="btn hot" data-go="retry">Try again</button><a class="btn" href="https://drive.google.com/drive/trash" target="_blank" rel="noopener">Open Drive bin</a><button class="btn" data-go="replace">Start a new sheet</button></div>`,
  plan_needed:()=>helper()?`<h1>GymOS is paused</h1><p>Ask the owner of ${esc(ME.gym||'your gym')} to open GymOS and check their plan.</p><div class="actions"><button class="btn hot" data-go="retry">Try again</button><button class="btn" data-go="logout">Sign out</button></div>`:ME.access.status==='blocked'?`<h1>Your account is paused</h1><p>Contact us to open it again. Everything you saved is still in your Google Sheet.</p>
    <div class="actions"><a class="btn hot" href="/contact" target="_blank" rel="noopener">Contact us</a>${ME.sheetUrl?'<a class="btn" href="'+esc(ME.sheetUrl)+'" target="_blank" rel="noopener">Open my Google Sheet</a>':''}<button class="btn" data-go="logout">Sign out</button></div>`:`<h1>${({plan_ended:'Your plan has ended',free_ended:'Your free access has ended'})[ME.access.status]||'Your free trial has ended'}</h1><p>You need a plan to keep adding people and sending reminders.</p>
    ${planList()}${payFoot()}
    <div class="actions">${ME.sheetUrl?'<a class="btn" href="'+esc(ME.sheetUrl)+'" target="_blank" rel="noopener">Open my Google Sheet</a>':''}<button class="btn" data-go="logout">Sign out</button></div>`,
  error:m=>`<h1>Could not load GymOS</h1><p>${esc(m)}</p><button class="btn hot" data-go="retry">Try again</button>`,
};
let replacing=false; // the owner said yes to a new sheet in place of a deleted one
function gate(name,msg){
  if(name==='signed_out'){forget();waiting=0;location.replace('/');return}
  if(name==='plan_needed'&&ME&&ME.access.ok){location.reload();return}
  gated=name;loading=false;closeSheet();document.body.classList.remove('loading');document.body.classList.add('gated');
  if(ME)$('#gym').textContent=ME.gym||'GymOS';
  $('#demo').hidden=true;$('#view').innerHTML='<section class="gate">'+GATE[name](msg)+'</section>';
  if(name==='setup'){
    $('#setup').onsubmit=e=>{e.preventDefault();createMySheet(replacing)};
    document.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>{
      document.querySelectorAll('[data-kind]').forEach(o=>o.setAttribute('aria-pressed',o===b));
      const t=b.dataset.kind==='trainer';$('#s-name').textContent=t?'Your name or business name':'Gym name';$('#s-gym').placeholder=t?'e.g. Arjun Rao Fitness':'e.g. Iron Pulse Fitness';
    });
    $('#s-cc').value=homeCountry();$('#s-wa').value=localPhone(ME.whatsapp,country($('#s-cc').value).cc);
    let from='';try{from=sessionStorage.getItem('gymos-for')}catch{} // came from "Start as a trainer" on the home page
    if(from==='trainer')$('[data-kind=trainer]').click();
  }
}
/* A sheet that was lost says it best. After that, the phone's clock, then its language: many phones in India are set to US English. */
function homeCountry(){
  const was=S.settings.cc&&countryOfSheet(S.settings);if(was)return was.id;
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone||'';
  return /Kolkata|Calcutta/.test(zone)?'IN':country(((navigator.language||'').match(/-([A-Z]{2})\b/)||[])[1]).id;
}
function gateError(m){const e=$('#gerr');if(e){e.textContent=m;e.hidden=false}else toast(m)}
function createMySheet(replace){
  const form=$('#setup');
  // A deleted sheet took the answer to "gym or trainer" with it. If this phone does not remember it either, ask again.
  if(!form&&!S.settings.type){replacing=true;gate('setup');return}
  const b=$('#s-go')||document.querySelector('[data-go=replace]'),type=form?document.querySelector('[data-kind][aria-pressed=true]').dataset.kind:S.settings.type;
  const gym=form?$('#s-gym').value.trim():ME.gym,whatsapp=form?$('#s-wa').value:ME.whatsapp,place=form?$('#s-cc').value:homeCountry();
  if(!gym){gateError(type==='trainer'?'Please enter your name.':'Please enter your gym name.');$('#s-gym').focus();return}
  if(fullPhone(whatsapp,country(place).cc).length<10){gateError(place==='IN'?'Please enter a 10-digit WhatsApp number.':'Please enter a valid WhatsApp number.');$('#s-wa')?.focus();return}
  const label=b.textContent;b.disabled=true;b.textContent='Making your sheet…';
  api('/api/setup',{gym,whatsapp,type,country:place,zone:myZone(),replace}).then(start).catch(e=>{
    if(GATES.includes(e.code)){gate(e.code);return}
    gateError(e.message);b.disabled=false;b.textContent=label});
}
/* Google's own file picker, loaded only when asked for. */
function pickSheet(){
  Promise.all([api('/api/picker-token',{}),loadScript('https://apis.google.com/js/api.js',()=>window.gapi,'Could not open Google Drive. Try again.').then(()=>new Promise(r=>gapi.load('picker',r)))]).then(([token])=>{
    const view=new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setMode(google.picker.DocsViewMode.LIST);
    new google.picker.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(ME.picker.key).setAppId(ME.picker.appId).setOrigin(location.origin)
      .setCallback(d=>{if(d.action===google.picker.Action.PICKED){toast('Checking your sheet…');api('/api/use-sheet',{id:d.docs[0].id}).then(start).catch(e=>gateError(e.message))}}).build().setVisible(true);
  }).catch(e=>GATES.includes(e.code)?gate(e.code):gateError(e.message));
}
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-go],#me,#trial');if(!t)return;
  if(t.getAttribute('href')==='#')e.preventDefault();
  if(t.id==='me')sidePanel();
  else if(t.id==='trial'||t.dataset.go==='plans')plansSheet();
  else if(t.dataset.go==='pick')pickSheet();
  else if(t.dataset.go==='retry')start()
  else if(t.dataset.go==='replace'){if(t.dataset.sure)createMySheet(true);else{t.dataset.sure='1';t.textContent='Tap again to start empty'}}
  else if(t.dataset.go==='logout')(canAlert?alertsOff().catch(()=>{}):Promise.resolve()).then(()=>api('/api/logout',{})).then(()=>{forget();location.replace('/')}).catch(x=>toast(x.message));
});

/* The loading shapes of the page that is asked for, shown only when there is nothing saved on this device yet. Changing tabs meanwhile changes the shapes. */
let loading=false;
function skeleton(){loading=true;document.body.classList.add('loading');tabs(SK.draw())}
/* Data that takes the place of the loading shapes fades in where they stood. Only a quick start gets the moving entrance. */
function show(){
  const soft=SK.seen();if(!ready&&!soft)document.body.classList.add('roll');
  if(soft){const v=$('#view');v.classList.add('arrive');setTimeout(()=>v.classList.remove('arrive'),400)}
  ready=true;gated='';loading=false;document.body.classList.remove('gated','loading');return soft}
function start(){
  if(MODE==='demo')return call('getData').then(d=>{const soft=show();S=saved=d;render();if(!soft)enter(0);shortcut();AT.load()});
  const last=recall();
  if(last&&last.ME&&last.data&&!ready){ME=last.ME;S=saved={...last.data,today:gymToday(last.data.settings)};const soft=show();render();if(!soft)enter(0);shortcut()}
  else if(!ready||gated)skeleton();
  // Both at once; the account answer decides whether the members may be shown.
  const members=api('/api',{action:'getData',args:[]});members.catch(()=>{});
  const order=openOrder();
  return (order?checkOrder(order).catch(()=>{}):Promise.resolve()).then(()=>api('/api/me')).then(me=>{
    ME=me;
    if(loading&&me.kind){SK.kind(me.kind);skeleton()} // the account knows gym or trainer before the sheet has answered
    if(!me.access.ok)return gate('plan_needed');
    if(!me.googleOk)return gate('reconnect');
    if(!me.sheetUrl&&!me.hasSheet)return gate('setup');
    return members.then(d=>{const first=!ready||gated;show();take(d);if(first){render();shortcut()}trialNotice();AT.load()});
  }).catch(e=>{
    if(GATES.includes(e.code))gate(e.code);
    else if(ready&&!gated){toast(e.message+' Showing your last saved view.');AT.gaveUp(e.message)}
    else gate('error',e.message)});
}
if(MODE==='api'&&'serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
/* An app on the home screen can stay open for days. When it comes back to the front, take a new version if there is one and nothing is being typed or saved. */
if(MODE==='api'){
  const stamp=()=>Promise.all(['/app.js','/skeleton.js','/attendance.js','/trainer.js','/trainer-rules.js','/member-rules.js','/demo.js','/club.js','/countries.js'].map(f=>fetch(f,{method:'HEAD',cache:'no-store'}).then(r=>r.ok?r.headers.get('etag'):null))).then(t=>t.every(Boolean)?t.join():null).catch(()=>null);
  const mine=stamp();
  document.addEventListener('visibilitychange',async()=>{
    if(document.hidden)return;
    const [a,b]=await Promise.all([mine,stamp()]);
    if(a&&b&&a!==b&&!waiting&&!paying&&!document.hidden&&!$('#scrim').classList.contains('on'))location.reload();
  });
}
/* Back from the payment page abroad. Our server asks Dodo; what the address says does not count. */
const back=new URLSearchParams(location.search);
if(MODE==='api'&&back.has('paid')){
  const id=back.get('payment_id')||'',failed=back.get('status')==='failed';history.replaceState(null,'','/app'+location.hash);
  start().then(()=>{if(failed)toast('The payment did not go through. Please try again.');else if(/^pay_\w+$/.test(id)){keepOrder(id);afterPay(id,true)}});
}else start();
