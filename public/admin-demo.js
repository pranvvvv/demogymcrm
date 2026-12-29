/* Made-up accounts for /admin?demo. Changes stay on the page and are gone after a refresh. */
import{MONTHS,dayOf,lastDays}from'/admin-rules.js';
const DAY=864e5,now=Date.now(),iso=d=>new Date(now+d*DAY).toISOString();
const PRICES={gym:[['monthly','Monthly',670],['quarterly','3 months',1999],['yearly','Yearly',7999]],trainer:[['monthly','Monthly',370],['quarterly','3 months',999],['yearly','Yearly',3999]]};
const prices=Object.fromEntries(Object.entries(PRICES).map(([k,l])=>[k,l.map(([id,name,price])=>({id,name,price,months:MONTHS[id]}))]));
/* name, owner, gym or trainer, joined days ago, last seen days ago, [plan, first paid days ago], anything else */
const PEOPLE=[
  ['Iron Pulse Fitness','Arjun Rao','gym',212,0,['monthly',205]],['Steel House Gym','Meera Joshi','gym',188,0,['yearly',181]],
  ['Peak Form Studio','Rohan Mehta','gym',160,1,['quarterly',153]],['Neha Gupta Coaching','Neha Gupta','trainer',141,0,['monthly',134]],
  ['Barbell Union','Siddharth Rao','gym',118,0,['quarterly',89.2]],['Core and Kettle','Priya Nair','gym',96,2,['monthly',90]],
  ['Kavya Menon PT','Kavya Menon','trainer',74,0,['quarterly',67]],['Flex Arena','Imran Khan','gym',63,41,['monthly',56],{stop:1}],
  ['The Lift Room','Ananya Das','gym',45,0,['yearly',38]],['Vikram Singh Training','Vikram Singh','trainer',29,9,['monthly',22]],
  ['Fit Factory','Joseph Mathew','gym',24,0,null,{free_until:iso(41)}],['Gold Line Gym','Farah Ali','gym',13,7,null],
  ['Raw Strength Club','Dev Patel','gym',9,1,null,{free_until:iso(6.4)}],['Rahul Verma PT','Rahul Verma','trainer',6.3,0,null],
  ['Urban Muscle','Sana Shaikh','gym',5.4,0,null],['Titan Gym','Karthik Iyer','gym',4,3,null,{sheet:false}],
  ['Ladies Fitness Point','Sunita Rao','gym',2,0,null],['Harsh Jain Coaching','Harsh Jain','trainer',1,0,null],['Power Yard','Manoj Kumar','gym',.2,0,null]];
const payments=[];
const users=PEOPLE.map(([gym,name,kind,joined,seen,pay,more={}],i)=>{
  const id='demo-'+(i+1),u={id,gym,name,kind,email:name.toLowerCase().replace(/\W+/g,'.')+'@example.com',whatsapp:'9199000000'+String(i+10),joined:iso(-joined),seen:iso(-seen-.05),
    note:i===10?'Free until the new branch opens.':'',pending:null,sheet:true,google:true,trial_ends_at:iso(7-joined),free_until:null,paid_until:null,plan:null,blocked_at:null,
    days:Math.max(1,Math.min(30,Math.round(joined*.8))-seen),opens:Math.round(Math.min(30,joined+1)*3.1),saves:Math.round(Math.min(30,joined+1)*(5-i%4))};
  if(pay){
    const price=prices[kind].find(p=>p.id===pay[0]);let from=-pay[1];
    for(let n=0;from<=0&&!(more.stop&&n>=more.stop);n++){const to=from+price.months*30.4;payments.push({id:0,user:id,plan:price.id,paise:price.price*100,status:'paid',via:n%3?'UPI':'Bank transfer',note:'',at:iso(from),from:iso(from),to:iso(to)});from=to}
    u.plan=price.id;u.paid_until=iso(from);
  }
  delete more.stop;
  return Object.assign(u,more);
});
payments.sort((a,b)=>a.at<b.at?-1:1).forEach((p,i)=>{p.id=i+1});payments.reverse();
const usage=lastDays(30,now).map((day,i)=>({day,active:7+Math.round(i/5+2*Math.sin(i*1.3)),opens:30+i,saves:Math.round(34+i*1.4+11*Math.sin(i))}));
const log=[{at:iso(-.1),action:'free',user:'demo-13',detail:'15 free days'},{at:iso(-3),action:'pay',user:'demo-1',detail:'₹670 by UPI, Monthly'},{at:iso(-8),action:'note',user:'demo-11',detail:''}];
const errors=[{at:iso(-.4),place:'action',message:'Could not reach your account. Please try again.',user:'demo-6'}];

/* The same order as accessOf in src/plans.js. */
function access(u){
  const t=k=>Date.parse(u[k])||0,n=Date.now(),yes=(status,k)=>({ok:true,status,plan:status==='paid'?u.plan:null,until:u[k],daysLeft:Math.ceil((t(k)-n)/DAY)});
  if(u.blocked_at)return{ok:false,status:'blocked',until:null,daysLeft:0};
  if(t('paid_until')>n)return yes('paid','paid_until');
  if(t('free_until')>n&&t('free_until')>=t('trial_ends_at'))return yes('free','free_until');
  if(t('trial_ends_at')>n)return yes('trial','trial_ends_at');
  return{ok:false,status:u.paid_until?'plan_ended':u.free_until?'free_ended':'trial_ended',until:null,daysLeft:0};
}
const offer={active:true,spots:30,months:3,taken:12};
const answer=()=>structuredClone({offer,users:users.map(u=>({...u,access:access(u)})),payments,usage,log,errors,errorsDay:1,today:dayOf(Date.now()),prices,setup:{email:false,picker:true,whatsapp:false,payments:false}});
export function demo(b){
  if(!b)return answer();
  if(b.action==='offer'){offer.active=b.on;log.unshift({at:new Date().toISOString(),action:'offer',user:null,detail:b.on?'Turned on':'Turned off'});return answer()}
  const u=users.find(x=>x.id===b.id),later=d=>new Date(Date.now()+d*DAY).toISOString();
  if(b.action==='free')u.free_until=later(b.days);
  if(b.action==='endFree')u.free_until=null;
  if(b.action==='block')u.blocked_at=later(0);
  if(b.action==='unblock')u.blocked_at=null;
  if(b.action==='note')u.note=b.text;
  if(b.action==='edit')u.pending={gym:b.gym,owner:b.owner,ownerPhone:b.ownerPhone};
  if(b.action==='pay'){const from=Math.max(Date.now(),Date.parse(u.paid_until)||0),to=new Date(from+MONTHS[b.plan]*30.4*DAY).toISOString();
    payments.unshift({id:payments.length+1,user:u.id,plan:b.plan,paise:b.amount*100,status:'paid',via:b.via,note:b.note,at:later(0),from:new Date(from).toISOString(),to});u.plan=b.plan;u.paid_until=to}
  if(b.action==='undoPay'){payments.find(p=>p.id===b.payment).status='undone';const p=payments.find(p=>p.user===u.id&&p.status==='paid');u.plan=p?p.plan:null;u.paid_until=p?p.to:null}
  if(b.action==='remove')users.splice(users.indexOf(u),1);
  log.unshift({at:later(0),action:b.action,user:b.id,detail:b.days?b.days+' free days':b.amount?'₹'+b.amount+' by '+b.via:''});
  return answer();
}
