/* Loading shapes: every page drawn with the classes and the fixed words of the real one, and shimmering bars where the owner's data goes, so nothing moves when it arrives.
   A plain script that runs before app.js, so a slow phone never shows an empty page. app.js and attendance.js use it through window.gymSkeleton. */
(() => {
  const t=(w,cls='')=>'<i class="sk t '+cls+'" style="width:'+w+'"></i>';
  const narrow=w=>'<span class="nar"><br>'+t(w)+'</span>'; // a line that a wide screen does not need
  const pill=w=>'<span class="pill sk" style="width:'+w+'px">&nbsp;</span>',btn=(w,cls='sm')=>'<span class="btn sk '+cls+'" style="width:'+w+'">&nbsp;</span>';
  const times=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
  const names=['58%','72%','46%','64%','52%'],who=(i,sub='44%')=>'<span class="who"><b>'+t(names[i%5])+'</b><span>'+t(sub)+'</span></span>';
  const av='<i class="av sk"></i>';
  const row=(i,cls='')=>'<div class="row '+cls+'">'+av+who(i,'62%')+'<span class="tags">'+pill(78)+pill(44)+'</span></div>';
  const remind=(i,w=101)=>'<div class="row">'+av+who(i)+btn(w+'px')+'</div>';
  const came=i=>'<div class="row">'+av+who(i)+'<span class="tags">'+pill(84)+'</span></div>';
  const slot=(i,w=75)=>'<div class="row slot"><span class="tm sk"></span>'+who(i)+btn(w+'px')+'</div>';
  const kpis=(list,top=' style="margin-top:0"')=>'<div class="kpis"'+top+'>'+list.map((l,i)=>'<div class="kpi"><b>'+t(i%2?'54%':'68%')+'</b><span>'+l+'</span></div>').join('')+'</div>';
  const card=(title,body,small='',more='')=>'<section class="card shine"'+more+'><h2><span>'+title+'</span> <small>'+(small===''?t('28px'):small)+'</small></h2>'+body+'</section>';
  const list=(n,f)=>'<div class="list">'+times(n,f)+'</div>';
  const sub=(text,css='margin:8px 0 16px')=>'<p class="sub" style="'+css+'">'+text+'</p>';
  const gap=' style="margin-top:16px"';
  const hero=stats=>'<section class="hero shine"><div class="stage"><div class="stand"><i class="sk-plate"></i></div><div class="facts"><b>'+t('96px')+'<br>'+t('62px')+'</b><span>'+t('116px')+'</span></div></div>'+
    '<div class="hstats">'+stats.map(s=>'<div class="hstat" style="--c:#ffffff24"><b>'+t('34px')+'</b><span>'+s+'</span></div>').join('')+'</div></section>';
  const bars=l=>'<div class="bars">'+l.map(n=>'<div class="bar"><span>'+n+'</span><div></div><b>'+t('60%')+'</b></div>').join('')+'</div>';
  const all='<span class="btn sk block" style="margin-bottom:12px;min-height:54px">&nbsp;</span>';
  const alerts='<div class="card alerts shine"><div style="flex:1;width:100%"><b>Morning alert</b><span>'+t('92%')+'</span></div><div class="actions">'+btn('86px')+'</div></div>';

  /* What this phone saw last time. Only the layout: gym or trainer, and how many people the attendance card held. */
  const get=k=>{try{return localStorage.getItem(k)||''}catch{return ''}},put=(k,v)=>{try{localStorage.setItem(k,v)}catch{}};
  const q=new URLSearchParams(location.search),demo=q.has('demo');
  const trainer=()=>demo?q.has('trainer'):get('gymos-kind')==='trainer';
  const machine=()=>/^\d$/.test(get('gymos-came'));

  /* The attendance card on Home. An owner who will not get one sees no shape for it either. */
  function homeCard(t_){
    if(machine())return '<section class="card at-top shine"><h2>Came today <small>'+t('46px')+'</small></h2><p class="sub">'+t('40%')+'</p>'+list(Number(get('gymos-came')),came)+'</section>';
    return t_||get('gymos-machine-later')?'':'<section class="card at-top shine"><h2>Biometric attendance</h2><p class="sub">Connect your fingerprint or face machine, and see here who came today.</p><div class="actions">'+btn('158px','')+btn('93px','')+'</div></section>';
  }
  const attendance=()=>'<h1>Attendance</h1>'+(machine()?'<section class="card daybar shine"><span class="x"></span><div><b>'+t('64px')+'</b><span>'+t('76px')+'</span></div><span class="x"></span></section><div class="grid">'+card('Today',list(4,came))+card('Machines',list(1,i=>'<div class="row"><span class="dotty"></span>'+who(i)+pill(66)+'</div>'),' ')+'</div>':
    sub('See who came today, straight from your fingerprint or face machine.')+'<section class="card shine"><h2>'+t('62%')+'</h2><ol class="how">'+times(3,i=>'<li>'+t(['88%','76%','94%'][i])+(i>1?narrow('38%'):'')+'</li>')+'</ol>'+btn('100%','block')+'</section>'+
    '<section class="card shine"'+gap+'><h2>Will mine work?</h2><p class="sub" style="margin:0">'+t('96%')+'<br>'+t('88%')+narrow('92%')+narrow('84%')+narrow('46%')+'</p></section>');

  const week='<section class="card week shine"><div class="week-top"><span class="x"></span><b>'+t('132px')+'</b><span class="x"></span></div><div class="days">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>'<div><span>'+d+'</span><b>'+t('20px')+'</b><em>'+t('10px')+'</em></div>').join('')+'</div></section>';
  const members=word=>()=>'<h1>'+word+'s</h1><div class="search" style="margin-top:14px"><i class="sk sk-q"></i></div><div class="chips">'+[62,86,118,92,86].map(w=>'<i class="sk sk-chip" style="width:'+w+'px"></i>').join('')+'</div><div class="mgrid" id="mlist">'+times(8,i=>row(i,'shine'))+'</div>';
  const connect=()=>'<div class="wiz"><h1>Connect machine</h1><div class="steps">'+times(4,()=>'<i></i>')+'</div><section class="card shine"><p class="sub nr">'+t('76px')+'</p><h2>'+t('64%')+'</h2><p>'+t('96%')+'<br>'+t('70%')+'</p><p>'+t('88%')+'</p><p>'+t('94%')+'<br>'+t('52%')+'</p><div class="actions two-b">'+btn('100%','')+btn('100%','')+'</div></section><div class="wiz-end">'+btn('120px','')+'</div></div>';

  const line=(label,w='84px',small='')=>'<div class="set"><span>'+label+(small?'<small>'+t(small)+'</small>':'')+'</span><b>'+(w?t(w):'')+'</b></div>';
  const rings=()=>!demo&&'PushManager' in window&&'Notification' in window&&Notification.permission!=='denied';
  const group=(title,rows)=>'<section class="sec"><h2>'+title+'</h2><div class="sets shine">'+rows.join('')+'</div></section>';
  const settings=tr=>()=>'<h1>Settings</h1><div class="settings">'+group(tr?'You':'Gym',[line(tr?'Business name':'Gym name','128px'),line('Your name','92px'),line('WhatsApp','124px'),...(tr?[line('Weight in','24px')]:[])])+
    group('Plans and prices',[times(4,i=>line(t(['70px','84px','92px','58px'][i]),'52px','132px')),'<div class="set add-plan"><span>Add a plan</span></div>'])+
    group('Reminders',[line('Send messages by','72px'),line('Payment link','56px'),line('Remind before plan ends','48px'),...(tr?[line('Remind when sessions left','74px'),line('Cancel notice','62px')]:[]),line('Morning alert time','44px'),...(rings()?['<div class="set sw"><span>Alert on this phone</span><em class="tog"></em></div>']:[])])+
    group('For your '+(tr?'clients':'members'),[line((tr?'Client':'Member')+'s online','','190px'),...(tr?[]:[line('Classes','')]),line('Bring in '+(tr?'clients':'members')+' from a file','')])+group('Staff',[line('People who help','','150px')])+
    group('Biometric machine',[line(t('150px'),'','180px')])+
    group('Account',['<div class="set plain"><span>Google account</span><b>'+t('132px')+'</b></div>',line('GymOS plan','72px','110px'),line('Google Sheet','')])+
    group('Help',[line('Contact us',''),line('Privacy policy',''),line('Terms','')])+'</div>';

  const online=word=>()=>'<h1>'+word+'s online</h1><div class="settings"><p class="sub" style="margin:0 0 20px">'+t('94%')+'<br>'+t('60%')+'</p>'+group('Joining form',[line(t('190px'),'')])+group('A page for each '+word.toLowerCase(),[line(t('210px'),'')])+group(word==='Member'?'Booking classes':'Booking sessions',[line(t('200px'),'')])+group('Check-in by phone',[line(t('170px'),''),line('Who came','')])+'</div>';
  const classes=()=>'<h1>Classes</h1>'+week+card(t('82px'),list(3,i=>'<div class="row slot"><span class="tm sk"></span>'+who(i)+pill(62)+'</div>'),t('64px'),gap);
  const gym={
    home:()=>hero(['Ending in '+t('1ch')+' days','Expired','Unpaid'])+
      '<div class="grid two">'+card('Renew reminders','<p class="sub">Members whose plan ends in the next '+t('1ch')+' days. Tap to send a ready message.</p>'+list(3,i=>remind(i)),t('44px'))+
      card('Today\'s report',kpis(['Payment pending','Collected this month'])+'<div class="actions" style="margin-top:12px">'+btn('172px','')+btn('108px','')+'</div>','for the owner')+'</div><div id="came">'+homeCard(false)+'</div>'+
      card('Recently added','<div class="mgrid">'+times(4,i=>row(i))+'</div>',t('46px'),gap),
    members:members('Member'),
    reminders:()=>'<h1>Reminders</h1>'+sub('Each button opens WhatsApp with a clear message already typed. You just press send.')+all+(demo?'':alerts)+
      '<div class="grid" style="margin-top:0">'+card('Ending in '+t('1ch')+' days',list(3,i=>remind(i)))+card('Payment pending',list(3,i=>remind(i,77)),t('60px'))+card('Expired, last 30 days',list(2,i=>remind(i,110)))+'</div>',
    report:()=>'<h1>Daily report</h1>'+sub(t('84px')+' · send it to your WhatsApp in one tap')+'<div class="grid two" style="margin-top:0">'+
      card('Members',bars(['Active','Ending soon','Expired','Unpaid'])+kpis(['Payment pending','Collected this month','New this month','Reminders due'],''),t('48px'))+
      card('Message to owner','<pre class="rep">'+times(12,i=>t(['62%','34%','0','54%','48%','36%','70%','0','58%','84%','78%','88%'][i]))+'</pre><div class="actions">'+btn('190px','')+btn('74px','')+'</div>',' ')+'</div>',
    settings:settings(false),attendance,connect,online:online('Member'),classes,
  };
  const coach={
    home:()=>hero(['Ending soon','To renew','Unpaid'])+'<div class="grid two">'+card('Today',list(3,i=>slot(i))+'<div class="actions" style="margin-top:10px">'+btn('130px')+'</div>',t('64px'))+
      card('This month',kpis(['Collected','Payment pending','Sessions taken','Paid, still to give'])+'<div class="actions" style="margin-top:12px">'+btn('172px','')+'</div>',t('72px'))+'</div><div id="came">'+homeCard(true)+'</div>',
    members:members('Client'),
    schedule:()=>'<h1>Schedule</h1>'+week+
      card(t('82px'),list(4,i=>slot(i))+'<div class="actions" style="margin-top:10px">'+btn('130px')+'</div>',t('72px'),gap),
    reminders:()=>'<h1>Reminders</h1>'+sub('Each button opens WhatsApp with the message already typed. You just press send.')+all+(demo?'':alerts)+
      '<div class="grid" style="margin-top:0">'+card('Tomorrow\'s sessions',list(2,i=>slot(i,101)))+card('Ending soon',list(2,i=>remind(i)))+card('Time to renew',list(2,i=>remind(i,98)))+card('Payment pending',list(2,i=>remind(i,77)),t('60px'))+'</div>',
    report:()=>'<h1>Report</h1>'+sub(t('110px'))+'<div class="grid two" style="margin-top:0">'+card('Money',kpis(['Collected','Payment pending'])+'<p class="sub" style="margin:14px 0 0">'+t('94%')+'<br>'+t('48%')+'</p>',' ')+
      card('Sessions',kpis(['Taken','Missed, counted','Cancelled','Paid, still to give']),t('96px'))+card('Clients',bars(['Active','Ending soon','To renew','Unpaid']),t('48px'))+card('By client',list(3,came),' ')+'</div>',
    settings:settings(true),attendance,connect,online:online('Client'),
  };

  let now='',since=0;
  const box=()=>document.getElementById('view'),on=()=>!!box().querySelector('.skel');
  const page=()=>{const pages=trainer()?coach:gym,v=location.hash.slice(1);return Object.hasOwn(pages,v)?v:'home'};
  function draw(){
    const v=page(),key=v+trainer(),was=on();
    if(was&&now===key)return v;
    now=key;if(!was)since=performance.now();
    box().innerHTML='<div class="skel'+(was?'':' first')+'" role="status"><span class="vh">Loading…</span><div aria-hidden="true">'+(trainer()?coach:gym)[v]()+'</div></div>';
    return v;
  }
  /* `seen` is true once the shapes have really been on screen: they wait a moment first, so a quick start never flashes them. */
  window.gymSkeleton={draw,homeCard,attendance,seen:()=>on()&&performance.now()-since>200,kind:k=>put('gymos-kind',k),came:n=>put('gymos-came',n)};
  draw();
})();
