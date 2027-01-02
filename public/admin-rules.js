/* How the admin dashboard counts. Only numbers here, no screens, so the tests can check them. Days are India days. */
const DAY=864e5,IST=5.5*36e5;
export const MONTHS={monthly:1,quarterly:3,yearly:12};
export const dayOf=t=>new Date(new Date(t).getTime()+IST).toISOString().slice(0,10);

/* Four groups, always in this order and colour. */
export const GROUPS=[['paid','Paying'],['trial','Free trial'],['free','Free days'],['locked','Locked']];
export const groupOf=u=>['paid','trial','free'].includes(u.access.status)?u.access.status:'locked';

/* Monthly revenue at one moment: every payment that covers it, spread over its months. Trials and free days add nothing. */
export const mrrAt=(payments,t)=>payments.reduce((sum,p)=>p.status==='paid'&&Date.parse(p.from)<=t&&Date.parse(p.to)>t?sum+p.paise/100/(MONTHS[p.plan]||1):sum,0);

/* The last `n` months as { key:'2026-12', end } with `end` just before the next month starts, or now for this month. */
export function lastMonths(n,now){
  const [y,m]=dayOf(now).split('-').map(Number);
  return Array.from({length:n},(_,i)=>{const s=Date.UTC(y,m-1-(n-1-i),1);return{key:new Date(s).toISOString().slice(0,7),end:Math.min(now,Date.UTC(y,m-(n-1-i),1)-IST-1)}});
}
export function lastDays(n,now){return Array.from({length:n},(_,i)=>dayOf(now-(n-1-i)*DAY))}

/* Rupees only. Pounds and dollars are never added to them; they get a line of their own. */
const inr=p=>!p.currency||p.currency==='INR';
export function stats(d,now=Date.now()){
  const every=d.payments.filter(p=>p.status==='paid'),paid=every.filter(inr),users=d.users,month=dayOf(now).slice(0,7);
  const sum=list=>list.reduce((s,p)=>s+p.paise/100,0);
  const count=Object.fromEntries(GROUPS.map(([k])=>[k,users.filter(u=>groupOf(u)===k).length]));
  const payers=new Set(every.map(p=>p.user).filter(Boolean));
  const tried=users.filter(u=>payers.has(u.id)||Date.parse(u.trial_ends_at)<=now); // the trial is over, one way or the other
  const joined=new Map(),used=new Map(d.usage.map(x=>[x.day,x]));
  for(const u of users){const k=dayOf(u.joined);joined.set(k,(joined.get(k)||0)+1)}
  const days=lastDays(30,now),mrr=mrrAt(paid,now);
  return{
    count,mrr,arr:mrr*12,
    abroad:[...new Set(every.filter(p=>!inr(p)).map(p=>p.currency))].sort().map(currency=>{const list=every.filter(p=>p.currency===currency);return{currency,mrr:mrrAt(list,now),collected:sum(list)}}),
    average:count.paid?mrr/Math.max(1,new Set(paid.filter(p=>Date.parse(p.from)<=now&&Date.parse(p.to)>now).map(p=>p.user)).size):0,
    collected:sum(paid),collectedMonth:sum(paid.filter(p=>dayOf(p.at).startsWith(month))),
    months:lastMonths(12,now).map(m=>({key:m.key,mrr:mrrAt(paid,m.end),collected:sum(paid.filter(p=>dayOf(p.at).startsWith(m.key)))})),
    converted:tried.length?{paid:payers.size&&tried.filter(u=>payers.has(u.id)).length,of:tried.length}:null,
    lost:users.filter(u=>{const e=Date.parse(u.paid_until);return e<=now&&e>now-30*DAY}).length,
    signups:days.map(k=>({day:k,n:joined.get(k)||0})),
    active:days.map(k=>({day:k,n:(used.get(k)||{}).active||0,saves:(used.get(k)||{}).saves||0})),
    steps:[['Signed up',users.length],['Connected a Google Sheet',users.filter(u=>u.sheet).length],
      ['Used it in the last 7 days',users.filter(u=>u.seen&&Date.parse(u.seen)>now-7*DAY).length],['Paid at least once',users.filter(u=>payers.has(u.id)).length]],
  };
}

/* Who to write to, most urgent first. One reason for each account. */
export function attention(users,now=Date.now()){
  const out=[];
  for(const u of users){
    const a=u.access,left=a.until?(Date.parse(a.until)-now)/DAY:0;
    if(a.status==='blocked')continue;
    if(a.ok&&left<=3)out.push([left,u,'ends']);
    else if(!a.ok&&now-Math.max(...['paid_until','free_until','trial_ends_at'].map(k=>Date.parse(u[k])||0))<14*DAY)out.push([4,u,'ended']);
    else if(a.ok&&!u.sheet&&now-Date.parse(u.joined)>DAY)out.push([5,u,'setup']);
    else if(a.ok&&u.sheet&&u.seen&&now-Date.parse(u.seen)>5*DAY)out.push([6,u,'quiet']);
  }
  return out.sort((x,y)=>x[0]-y[0]).map(([,user,why])=>({user,why}));
}

/* A name that starts like a formula must stay text when the file is opened in Excel or Sheets. */
export const csv=rows=>rows.map(r=>r.map(v=>{v=String(v??'');if(/^[=+\-@\t\r]/.test(v))v="'"+v;return /[",\n\r]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v}).join(',')).join('\r\n');
