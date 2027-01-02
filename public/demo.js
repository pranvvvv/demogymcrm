/* The gym actions worked out on this device: for the demo at /app?demo, and to show a save before the sheet has answered. The same rules as src/gym.js and src/club.js; a test compares the two. */
import{fullPhone}from'./countries.js';
import{EXTRAS,dayName,lastDay,memberChange,rolled,samePeriod}from'./member-rules.js';

const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const addDays=(s,n)=>new Date(Date.UTC(+s.slice(0,4),s.slice(5,7)-1,+s.slice(8,10)+n)).toISOString().slice(0,10);
const NUMBERS=['remindDays','reportHour','lowSessions','cancelHours','bookMins'];
const SWITCHES=['pages','joinForm','qrIn','selfBook','autoEmail'];
const ABROAD={GB:{cc:'44',cur:'£',country:'GB',zone:'Europe/London',sendBy:'WhatsApp',unit:'kg',cut:25,phone:'447700900'},US:{cc:'1',cur:'$',country:'US',zone:'America/New_York',sendBy:'Text',unit:'lb',cut:20,phone:'1202555'}};
const NAMES=['Olivia Smith','James Wilson','Amelia Brown','Jack Taylor','Grace Evans','Harry Walker','Emma Clarke','Noah Green','Sophie Hall','Liam Wright','Chloe Baker','Oscar Turner','Ruby Scott','Leo Cooper'];

export function gymDemo(place=''){
const there=ABROAD[place];
return{
  db:null,key:'gymcrm-demo-v1'+(there?'-'+place:''),
  load(){
    if(this.db)return this.db;
    try{this.db=JSON.parse(localStorage.getItem(this.key)||'null')}catch(e){}
    if(!this.db)this.db=this.seed();
    return this.db;
  },
  save(){try{localStorage.setItem(this.key,JSON.stringify(this.db))}catch(e){}},
  /* The gym's day once its sheet has been read; this phone's day before that. */
  day(){return this.load().today||ymd(new Date())},
  seed(){
    const t=ymd(new Date());
    const plans=[{name:'Monthly',months:1,price:1000},{name:'Quarterly',months:3,price:2700},{name:'Half-yearly',months:6,price:5000},{name:'Yearly',months:12,price:9000}];
    const P=Object.fromEntries(plans.map(p=>[p.name,p]));
    const rows=[['Aarav Sharma','Monthly',2,'Paid'],['Priya Nair','Quarterly',1,'Pending'],['Rohan Mehta','Monthly',3,'Paid'],['Sneha Kulkarni','Monthly',0,'Paid'],
      ['Vikram Singh','Yearly',210,'Paid'],['Ananya Iyer','Half-yearly',95,'Paid'],['Karan Patel','Monthly',-2,'Paid'],['Meera Joshi','Quarterly',-5,'Pending'],
      ['Arjun Reddy','Monthly',18,'Pending'],['Ishita Das','Quarterly',44,'Paid'],['Rahul Verma','Monthly',-21,'Paid'],['Neha Gupta','Monthly',26,'Paid'],
      ['Siddharth Rao','Half-yearly',120,'Pending'],['Kavya Menon','Monthly',9,'Paid']];
    const clients=rows.map((r,i)=>{const p=P[r[1]];const exp=addDays(t,r[2]);
      const s=new Date(+exp.slice(0,4),exp.slice(5,7)-1-p.months,+exp.slice(8)+1);
      return{id:'M'+(1001+i),name:r[0],phone:'9155500'+String(10000+i*37),plan:p.name,months:p.months,amount:p.price,start:ymd(s),expiry:exp,
        payment:r[3],paidOn:r[3]==='Paid'?ymd(s):'',notes:'',created:ymd(s),reminded:''}});
    return this.abroad({settings:{gym:'Iron Pulse Fitness',owner:'Arjun Rao',ownerEmail:'',ownerPhone:'915550000000',cc:'91',cur:'₹',remindDays:3,reportHour:7,hasEmail:false,live:false},plans,clients});
  },
  /* The same sample gym as it would look in the UK or the USA: /app?demo&in=GB */
  abroad(d){
    if(!there)return d;
    const {cut,phone,...set}=there,t=ymd(new Date()),gym=d.settings.type!=='trainer',cost=n=>Math.round(n/(gym?cut:cut*8/3)/5)*5||5;
    Object.assign(d.settings,set,{gym:gym?'Iron Pulse Fitness':'Sam Carter Fitness',owner:'Sam Carter',ownerPhone:phone+(place==='GB'?'123':'0123'),payLink:'https://pay.example.com/iron-pulse?amount={amount}',pages:'Yes',joinForm:'Yes',qrIn:'Yes',selfBook:'Yes',waiver:'I am fit to train and I use the equipment at my own risk.',bookDays:'Mon, Tue, Wed, Thu, Fri',bookHours:'07:00 to 20:00',bookMins:60});
    d.plans.forEach(p=>{p.price=cost(p.price)});
    d.clients.forEach((c,i)=>{Object.assign(c,{name:NAMES[i],phone:phone+(place==='GB'?String(200+i):String(100+i).padStart(4,'0')),amount:cost(c.amount),email:NAMES[i].toLowerCase().replace(' ','.')+'@example.com'})});
    if(!gym)return d;
    for(const [i,more] of [[6,{rolling:true}],[8,{rolling:true}],[3,{rolling:true}],[11,{rolling:true,leaving:d.clients[11].expiry,leaveAsked:t}],[5,{frozenFrom:addDays(t,-3),frozenUntil:addDays(t,10)}]])Object.assign(d.clients[i],more);
    d.requests=[{id:'J1',date:t,name:'Mia Roberts',phone:phone+(place==='GB'?'300':'0190'),email:'mia.roberts@example.com',plan:'Monthly',start:addDays(t,2),contact:'Ben Roberts',contactPhone:'07700 900301',note:'',signed:'Mia Roberts',signedOn:t,status:'New',client:''}];
    d.classes=[['Spin',0,'18:00',45,12],['Yoga',0,'19:15',60,10],['HIIT',1,'07:00',30,8],['Spin',2,'18:00',45,12],['Boxing',3,'18:30',60,6]].map(([name,n,time,minutes,places],i)=>({id:'C261201-10000'+i,name,day:dayName(addDays(t,n)),time,minutes,places,from:addDays(t,-30),until:''}));
    d.bookings=[0,2,4,5,8].map((n,i)=>({id:'B261201-20000'+i,class:d.classes[0].id,date:t,client:d.clients[n].id,name:d.clients[n].name,status:i?'Booked':'Came'}));
    return d;
  },
  /* Rolling plans move on by themselves, and nobody carries an empty field. Answers a copy. */
  out(){
    const d=this.load(),t=this.day();
    d.clients.forEach((c,i)=>{
      for(const k of EXTRAS)if(k in c&&!c[k])delete c[k];
      if(c.rolling)d.clients[i]=rolled(c,t);else delete c.owed;
    });
    if(d.requests&&!d.requests.length)delete d.requests;
    if(d.classes){
      const from=addDays(t,-7);d.classes=d.classes.filter(k=>!k.until||k.until>=from);d.bookings=(d.bookings||[]).filter(b=>b.date>=from&&b.status!=='Cancelled');
      if(!d.classes.length){delete d.classes;delete d.bookings}
    }
    return JSON.parse(JSON.stringify({...d,today:t}));
  },
  find(id){const c=this.load().clients.find(c=>c.id===id);if(!c)throw new Error('Client not found');return c},
  plan(n){const ps=this.load().plans;return ps.find(p=>p.name===n)||ps[0]},
  getData(){return this.out()},
  saveClient(f){
    const d=this.load(),t=this.day(),name=String(f.name||'').trim(),ph=fullPhone(f.phone,d.settings.cc);
    if(!name)throw new Error('Please enter the client name.');
    if(ph.length<10)throw new Error('Please enter a valid phone number.');
    let p=this.plan(f.plan);const was=f.id?this.find(f.id):null;if(was&&was.months&&was.plan===f.plan)p={...p,name:was.plan,months:was.months};
    const start=f.start||t,amount=f.amount===''||f.amount==null?p.price:Number(f.amount)||0,paid=f.payment==='Paid',same=samePeriod(was,start,p.months);
    const rolling=f.rolling===undefined?!!(was&&was.rolling):f.rolling===true;
    if(rolling&&p.sessions)throw new Error('A plan that counts sessions cannot renew by itself.');
    const ask=f.join?(d.requests||[]).find(r=>r.id===f.join):null;
    const c={name,phone:ph,plan:p.name,months:p.months,amount,start,expiry:same?was.expiry:lastDay(start,p.months),payment:paid?'Paid':'Pending',paidOn:paid?was&&was.start===start&&was.paidOn||t:'',notes:f.notes||'',
      email:f.email===undefined?was&&was.email||'':String(f.email).trim(),rolling,anchor:rolling&&same&&was.anchor||'',owed:paid?0:same&&was.payment!=='Paid'&&was.owed||1,...(same?{}:{frozenFrom:'',frozenUntil:''}),...(ask&&ask.signedOn?{waiver:ask.signedOn}:{})};
    if(was)Object.assign(was,c);else d.clients.push({id:f.newId||'M'+Date.now().toString().slice(-6),...c,created:t,reminded:''});
    if(ask)d.requests=d.requests.filter(r=>r!==ask);
    this.save();return this.out();
  },
  markPaid(id){Object.assign(this.find(id),{payment:'Paid',paidOn:this.day(),owed:0});this.save();return this.out()},
  renewClient(id,plan,start,pay){const c=this.find(id),p=this.plan(plan||c.plan),t=this.day(),nx=addDays(c.expiry,1),s=start||(nx>t?nx:t),paid=pay==='Paid';
    Object.assign(c,{plan:p.name,months:p.months,amount:p.price,start:s,expiry:lastDay(s,p.months),payment:paid?'Paid':'Pending',paidOn:paid?t:'',notes:(c.notes?c.notes+' | ':'')+'Renewed '+t+' ('+p.name+')',
      owed:paid?0:1,anchor:'',frozenFrom:'',frozenUntil:'',leaving:'',leaveAsked:'',leaveTold:''});if(p.sessions)c.rolling=false;this.save();return this.out()},
  changeMember(id,what,args){const c=this.find(id),{expiry,more}=memberChange(c,what,args||{},this.day());Object.assign(c,more,expiry?{expiry}:{});this.save();return this.out()},
  deleteClient(id){const d=this.load();d.clients=d.clients.filter(c=>c.id!==id);this.save();return this.out()},
  markReminded(id){this.find(id).reminded=this.day();this.save();return this.out()},
  saveSettings(ch){const s=this.load().settings;for(const k in ch)s[k]=NUMBERS.includes(k)?Number(ch[k].to):SWITCHES.includes(k)?ch[k].to==='Yes'?'Yes':'':String(ch[k].to).trim();this.save();return this.out()},
  savePlans(list){const d=this.load();
    d.clients.forEach(c=>{const i=d.plans.findIndex(p=>p.name===c.plan),p=i<0?null:list.find(x=>x.was===i);if(p)c.plan=p.name});
    d.plans=list.map(({name,months,price})=>({name,months:Number(months),price:Number(price)}));this.save();return this.out()},

  /* ---------- joining, members from a file, classes ---------- */
  declineRequest(id){const d=this.load();d.requests=(d.requests||[]).filter(r=>r.id!==id);this.save();return this.out()},
  /* Only for the demo: the app itself waits for the sheet here. */
  importClients(list){
    const d=this.load(),t=this.day(),key=(n,p)=>n.toLowerCase()+'|'+p,there=new Set(d.clients.map(c=>key(c.name,c.phone))),brought={added:0,twins:0,odd:0};
    for(const f of list){
      const name=String(f.name||'').trim(),phone=fullPhone(f.phone,d.settings.cc);
      if(!name||phone.length<10){brought.odd++;continue}
      if(there.has(key(name,phone))){brought.twins++;continue}
      there.add(key(name,phone));
      const p=d.plans.find(x=>x.name.toLowerCase()===String(f.plan||'').trim().toLowerCase())||{...d.plans[0],name:String(f.plan||'').trim()||d.plans[0].name,months:Number(f.months)||1};
      const start=f.start||(f.expiry?addDays(f.expiry,1-Math.round(p.months*30.44)):t),paid=f.payment!=='Pending';
      d.clients.push({id:'M'+t.slice(2).replace(/-/g,'')+'-'+(100000+d.clients.length),name,phone,plan:p.name,months:p.months,amount:String(f.amount??'')===''?p.price:Number(f.amount)||0,start,expiry:f.expiry>=start?f.expiry:lastDay(start,p.months),payment:paid?'Paid':'Pending',paidOn:paid?start:'',notes:f.notes||'',created:t,reminded:'',email:f.email||'',
        ...(d.settings.type==='trainer'?{sessions:0,usedBefore:0,pack:1,days:[],time:'',daysFrom:start}:{})});
      brought.added++;
    }
    this.save();return{...this.out(),brought};
  },
  saveClass(f){
    const d=this.load(),t=this.day(),old=f.id&&(d.classes||[]).find(k=>k.id===f.id),k={name:String(f.name).trim(),day:f.day,time:f.time,minutes:Number(f.minutes),places:Number(f.places)};
    if(old&&(old.day!==k.day||old.time!==k.time)&&(d.bookings||[]).some(b=>b.class===old.id&&b.date>=t&&b.status==='Booked'))throw new Error('People have booked this class. Stop it and make a new one, so nobody comes at the wrong time.');
    if(old)Object.assign(old,k,{until:''});else{d.classes=[...(d.classes||[]),{id:f.newId,...k,from:t,until:''}];d.bookings=d.bookings||[]}
    this.save();return this.out();
  },
  stopClass(id){const d=this.load(),t=this.day();(d.classes||[]).forEach(k=>{if(k.id===id)k.until=addDays(t,-1)});(d.bookings||[]).forEach(b=>{if(b.class===id&&b.date>=t)b.status='Cancelled'});this.save();return this.out()},
  bookClass(cls,date,client){
    const d=this.load(),k=d.classes.find(x=>x.id===cls),c=this.find(client),same=d.bookings.filter(b=>b.class===cls&&b.date===date);
    if(!same.some(b=>b.client===client))d.bookings.push({id:'B'+Date.now(),class:cls,date,client,name:c.name,status:same.filter(b=>b.status!=='Waiting').length<k.places?'Booked':'Waiting'});
    this.save();return this.out();
  },
  markBooking(id,status){
    const d=this.load(),b=(d.bookings||[]).find(x=>x.id===id);if(!b)throw new Error('Booking not found. Refresh and try again.');
    const was=b.status,same=d.bookings.filter(x=>x.class===b.class&&x.date===b.date&&x!==b),k=(d.classes||[]).find(x=>x.id===b.class),next=same.find(x=>x.status==='Waiting');
    b.status=status;
    if(status==='Cancelled'&&was==='Booked'&&b.date>=this.day()&&k&&next&&same.filter(x=>x.status==='Booked'||x.status==='Came').length<k.places)next.status='Booked';
    this.save();return this.out();
  },
};
}
