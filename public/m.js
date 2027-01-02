/* The pages a gym's own members open: /join/<gym>, /in/<gym>, /m/<gym>/<member>/<key> and /thanks. The server side is src/guest.js. */
const box=document.getElementById('page'),$=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const[kind,code,member,key]=location.pathname.split('/').slice(1).map(p=>{try{return decodeURIComponent(p)}catch(e){return ''}});
const at=s=>new Date(Date.UTC(+s.slice(0,4),s.slice(5,7)-1,+s.slice(8,10)));
const say=(s,o)=>new Intl.DateTimeFormat(navigator.language||'en-GB',{timeZone:'UTC',...o}).format(at(s));
const nice=s=>say(s,{day:'numeric',month:'long',year:'numeric'});
const plus=(s,n)=>new Date(at(s).getTime()+n*864e5).toISOString().slice(0,10);
const clock=t=>{const[h,m]=t.split(':').map(Number);return(h%12||12)+':'+String(m).padStart(2,'0')+(h>=12?' PM':' AM')};
const first=n=>String(n).trim().split(/\s+/)[0];
let P=null,gym='';
const money=n=>P.cur+Number(n).toLocaleString(P.cc==='91'?'en-IN':'en-GB',Number.isInteger(n)?{}:{minimumFractionDigits:2,maximumFractionDigits:2});
const day=d=>d===P.today?'Today':d===plus(P.today,1)?'Tomorrow':say(d,{weekday:'long',day:'numeric',month:'short'});

function call(what,more={}){
  return fetch('/api/member',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...more,code,do:what})})
    .catch(()=>{throw new Error('You are offline. Check your internet and try again.')})
    .then(r=>r.json().catch(()=>({}))).then(j=>{if(j.ok)return j.data;throw new Error(j.error||'Something went wrong. Please try again.')});
}
/* The gym's name, a title, and the rest. */
function draw(title,html){
  document.title=title+(gym?' · '+gym:'');
  box.innerHTML='<p class="gym">'+esc(gym)+'</p><h1>'+esc(title)+'</h1>'+html+'<p class="by">Made with GymOS</p>';
}
const DONE='<div class="ok"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg></div>';
const sorry=m=>draw('This page is not open','<div class="box"><p>'+esc(m)+'</p><button class="btn block" data-do="again">Try again</button></div>');
/* Which member uses this phone, so the poster at the door needs one tap. Kept on this phone only. */
const MINE='gymos-member';
const mine=()=>{try{const m=JSON.parse(localStorage.getItem(MINE));return m&&m.code===code?m:null}catch(e){return null}};
const keep=m=>{try{m?localStorage.setItem(MINE,JSON.stringify(m)):localStorage.removeItem(MINE)}catch(e){}};
/* Runs a tap once, and puts the reason under the button when it did not work. */
function busy(b,job){
  const label=b.textContent;b.disabled=true;b.textContent='One moment…';b.parentNode.querySelector('.err')?.remove();
  return job.catch(e=>{b.disabled=false;b.textContent=label;const p=document.createElement('p');p.className='err';p.setAttribute('role','alert');p.textContent=e.message;const line=b.closest('.line,.times')||b;line.after(p);throw e}).catch(()=>{});
}

/* ---------- one member's page ---------- */
function page(){
  gym=P.gym;const t=P.today,over=P.end&&P.end<t,coach=P.kind==='trainer';
  const[label,when]=P.frozen?['Paused until',P.frozen]:over?['Ended on',P.end]:P.leaving?['Your last day',P.end]:P.rolling?['Renews on',plus(P.end,1)]:['Valid until',P.end];
  const used=P.total?Math.max(0,P.total-P.left):0;
  let h='<div class="box"><p>'+esc(P.plan)+'</p><p>'+label+'</p><p class="big">'+(when?nice(when):'')+'</p>'+
    (P.total?'<p>'+(P.left>0?P.left+' of '+P.total+' sessions left':'All '+P.total+' sessions are used')+'</p>'+(P.total<=24?'<div class="dots" aria-hidden="true">'+Array.from({length:P.total},(_,i)=>'<i class="'+(i<used?'':'on')+'"></i>').join('')+'</div>':''):'')+
    (P.qr?'<button class="btn hot block" data-do="in">I am here, check me in</button>':'')+'</div>';
  h+=P.due?'<div class="box"><p>To pay</p><p class="big">'+money(P.due)+'</p>'+(P.pay?'<a class="btn hot block" target="_blank" rel="noopener noreferrer" href="'+esc(P.pay)+'">Pay now</a><p>'+esc(gym)+' marks it as paid once the money is in.</p>':'<p>'+(coach?'Please ask your trainer how to pay.':'Please pay at the front desk.')+'</p>')+'</div>':'';
  if(P.sessions&&P.sessions.length)h+='<div class="box"><h2>Your sessions</h2>'+P.sessions.map((s,i)=>'<div class="line"><span><b>'+esc(day(s.date))+'</b><small>'+(s.time?clock(s.time):'Any time')+'</small></span>'+(P.times?'<button class="btn sm" data-do="drop" data-i="'+i+'">Cancel</button>':'')+'</div>').join('')+(P.times&&P.notice?'<p>You can cancel here until '+P.notice+' hours before.</p>':'')+'</div>';
  if(P.times)h+='<div class="box"><h2>Book a session</h2>'+(P.times.length?P.times.slice(0,shown).map(d=>'<p class="day">'+esc(day(d.date))+'</p><div class="times">'+d.times.map(x=>'<button class="btn sm" data-do="take" data-date="'+d.date+'" data-time="'+x+'">'+clock(x)+'</button>').join('')+'</div>').join('')+(P.times.length>shown?'<button class="btn block" data-do="more">More days</button>':''):'<p>There are no free times in the next two weeks.</p>')+'</div>';
  if(P.classes&&P.classes.length){
    let last='';
    h+='<div class="box"><h2>Classes</h2>'+P.classes.slice(0,shown*3).map(k=>{
      const head=k.date===last?'':'<p class="day">'+esc(day(k.date))+'</p>',who='data-id="'+esc(k.id)+'" data-date="'+k.date+'"';last=k.date;
      return head+'<div class="line"><span><b>'+esc(k.name)+'</b><small>'+clock(k.time)+', '+k.minutes+' min · '+(k.mine==='Booked'||k.mine==='Came'?'You are booked':k.mine==='Waiting'?'You are on the waiting list':k.free?k.free+(k.free===1?' place':' places')+' left':'Full')+'</small></span>'+
        (k.mine==='Came'?'':k.mine?'<button class="btn sm" data-do="unbook" '+who+'>Cancel</button>':k.ok?'<button class="btn sm'+(k.free?' hot':'')+'" data-do="book" '+who+'>'+(k.free?'Book':'Join the list')+'</button>':'')+'</div>'}).join('')+(P.classes.length>shown*3?'<button class="btn block" data-do="more">More days</button>':'')+'</div>';
  }
  if(P.phone)h+='<div class="box"><h2>Ask '+esc(gym)+'</h2><a class="btn block" href="tel:+'+esc(P.phone)+'">Call</a><a class="btn block" target="_blank" rel="noopener noreferrer" href="https://wa.me/'+esc(P.phone)+'">WhatsApp</a></div>';
  if(P.leaving&&!over)h+='<div class="box"><h2>You are leaving</h2><p>'+(P.asked?'You told us on '+nice(P.asked)+'. ':'')+'Your last day is '+nice(P.end)+'. No new period starts after that.'+(P.asked&&!P.told?' '+esc(gym)+' will confirm it to you.':'')+'</p>'+(P.asked?'<button class="btn block" data-do="stay">I want to stay after all</button>':'')+'</div>';
  else if(P.rolling&&!over)h+='<button class="btn quiet block" data-do="leave">End my membership</button>';
  draw('Hi '+first(P.name),h);
}
let shown=3;
const take=d=>{P=d;page()};
const own=(what,more={})=>call(what,{member,key,...more}).then(take);

/* ---------- check-in from the poster ---------- */
function door(){
  const m=mine();
  draw('Check in',m?'<div class="box"><p>Welcome back'+(m.name?', '+esc(m.name):'')+'.</p><button class="btn hot block" data-do="in">Check in</button><button class="btn quiet block" data-do="other">That is not me</button></div>'
    :'<form class="box" id="door" novalidate><label for="n-p">Your phone number<span class="ph">+'+esc(P.cc)+'<input id="n-p" type="tel" inputmode="tel" autocomplete="tel-national" maxlength="20" required></span></label><button class="btn hot block" type="submit">Check in</button></form>');
}
const came=name=>draw(name?'Welcome, '+first(name):'Thank you',DONE+'<div class="box"><p>'+(name?'You are checked in. Have a good session!':'If this number belongs to a '+(P.kind==='trainer'?'client':'member')+', you are checked in. If you are new here, please say hello at the front desk.')+'</p></div>');

/* ---------- joining form ---------- */
function join(){
  const two='display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))';
  draw(P.kind==='trainer'?'Start training':'Join us','<form id="join" novalidate><div class="box" style="display:grid;gap:14px;margin:0"><label>Full name<input name="name" autocomplete="name" maxlength="80" required></label>'+
    '<label>Mobile number<span class="ph">+'+esc(P.cc)+'<input name="phone" type="tel" inputmode="tel" autocomplete="tel-national" maxlength="20" required></span></label><label>Email <input name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" maxlength="200"></label></div>'+
    '<div class="box" style="margin:0"><h2>Your plan</h2><div class="pick">'+P.plans.map((p,i)=>'<label><input type="radio" name="plan" value="'+esc(p.name)+'"'+(i?'':' checked')+'><span><b>'+esc(p.name)+'</b>'+money(p.price)+(p.sessions?', '+p.sessions+' sessions':'')+'</span></label>').join('')+'</div><label style="margin-top:14px">First day<input name="start" type="date" min="'+P.today+'" max="'+plus(P.today,90)+'" value="'+P.today+'" required></label></div>'+
    '<div class="box" style="margin:0"><h2>In an emergency</h2><div style="'+two+'"><label>Who should we call?<input name="contact" autocomplete="off" maxlength="80"></label><label>Their number<input name="contactPhone" type="tel" inputmode="tel" autocomplete="off" maxlength="30"></label></div>'+
    '<label style="margin-top:14px">Anything else?<small>Please do not write about your health here. Tell us in person.</small><textarea name="note" rows="2" maxlength="300"></textarea></label></div>'+
    (P.waiver?'<div class="box" style="display:grid;gap:14px;margin:0"><h2 style="margin:0">Please read and sign</h2><div class="waiver" tabindex="0">'+esc(P.waiver)+'</div><label class="tick"><input type="checkbox" name="agree">I have read this and I agree.</label><label>Type your full name to sign<input name="signed" autocomplete="off" maxlength="80"></label></div>':'')+
    '<p class="err" id="jerr" role="alert" hidden></p><button class="btn hot block" type="submit">Send</button><p class="small" style="margin:0;text-align:center">'+esc(gym)+' gets what you typed here and keeps it in its own records. <a href="/privacy">How GymOS handles it</a></p></form>');
}

document.addEventListener('submit',e=>{
  e.preventDefault();const f=e.target,b=f.querySelector('[type=submit]');
  if(f.id==='door'){busy(b,call('in',{phone:$('#n-p').value}).then(()=>came()));return}
  if(f.id!=='join')return;
  const v=Object.fromEntries(new FormData(f)),x=$('#jerr'),no=(m,n)=>{x.textContent=m;x.hidden=false;const el=f.elements[n];if(el&&el.focus)el.focus()};x.hidden=true;
  if(!v.name.trim())return no('Please enter your name.','name');
  if(v.phone.replace(/\D/g,'').length<8)return no('Please enter your mobile number.','phone');
  if(v.email&&!f.elements.email.checkValidity())return no('Please check your email address.','email');
  if(!v.start)return no('Please pick your first day.','start');
  if(P.waiver&&!v.agree)return no('Please tick the box if you agree.','agree');
  if(P.waiver&&!v.signed.trim())return no('Please type your full name to sign.','signed');
  b.disabled=true;b.textContent='Sending…';
  call('join',{...v,agree:!!v.agree}).then(()=>{draw('Thank you, '+first(v.name),DONE+'<div class="box"><p>'+esc(gym)+' has your form and will be in touch. Nothing has been charged.</p></div>');scrollTo(0,0)},e=>{b.disabled=false;b.textContent='Send';no(e.message)});
});
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-do]');if(!b)return;const{date,time,id,i}=b.dataset;
  const sure=text=>{if(b.dataset.sure)return true;b.dataset.sure='1';b.textContent=text;return false};
  ({again:start,more(){shown=20;page()},other(){keep(null);door()},
    in(){const m=kind==='m'?{member,key}:mine();busy(b,call('in',{member:m.member,key:m.key}).then(d=>{if(!d.name)keep(null);came(d.name)}))},
    book:()=>busy(b,own('book',{class:id,date})),unbook:()=>busy(b,own('cancel',{class:id,date})),
    take(){if(sure('Book '+clock(time)+'?'))busy(b,own('book',{date,time}))},
    drop(){if(sure('Sure?')){const s=P.sessions[i];busy(b,own('cancel',{date:s.date,id:s.id,usual:s.usual}))}},
    leave(){if(sure('Tap again: my last day is '+nice(P.end)))busy(b,own('leave').then(()=>scrollTo(0,0)))},stay:()=>busy(b,own('stay'))})[b.dataset.do]?.();
});
function start(){
  if(kind==='thanks')return draw('All set',DONE+'<div class="box"><p>You can close this page.</p></div>');
  if(kind==='m')return call('open',{member,key}).then(d=>{keep({code,member,key,name:first(d.name)});take(d)}).catch(e=>sorry(e.message));
  return call(kind==='in'?'door':'form').then(d=>{P=d;gym=d.gym;kind==='in'?door():join()}).catch(e=>sorry(e.message));
}
start();
