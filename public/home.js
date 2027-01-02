const why={cancelled:'Sign-in was cancelled. Tap Continue with Google to try again.',expired:'That sign-in took too long. Please try again.',failed:'We could not sign you in. Please try again.',staff:'That Google account is not on a gym\'s staff list yet. Ask the owner to add your address under Settings, Staff.',busy:'Too many tries. Wait a minute and try again.',setup:'Sign-in is not switched on yet. You can try the demo.'}[new URLSearchParams(location.search).get('error')];
if(why){const a=document.getElementById('alert');a.textContent=why;a.hidden=false;history.replaceState(null,'','/')}

// "Start as a trainer" picks trainer on the set-up screen after sign-in. Any other sign-in button clears that.
document.addEventListener('click',e=>{const a=e.target.closest('a[href^="/auth/google"]');if(!a)return;try{a.dataset.for?sessionStorage.setItem('gymos-for',a.dataset.for):sessionStorage.removeItem('gymos-for')}catch{}});

// While the launch offer has places left, the page shows it in place of the 7-day trial.
fetch('/api/offer').then(r=>r.json()).then(({data:o})=>{
  if(!o)return;
  const months=o.months+(o.months===1?' month':' months'),b=document.createElement('b'),box=document.getElementById('offer');
  b.textContent='Free for '+months;
  box.replaceChildren(b,'For the first '+o.spots+' accounts. '+(o.left===1?'1 place':o.left+' places')+' left.');box.hidden=false;
  document.querySelectorAll('[data-offer]').forEach(e=>{e.textContent=e.dataset.offer.replace('{months}',months).replace('{spots}',o.spots)});
}).catch(()=>{});
