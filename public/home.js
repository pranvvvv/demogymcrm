const why={cancelled:'Sign-in was cancelled. Tap Continue with Google to try again.',expired:'That sign-in took too long. Please try again.',failed:'We could not sign you in. Please try again.',busy:'Too many tries. Wait a minute and try again.',setup:'Sign-in is not switched on yet. You can try the demo.'}[new URLSearchParams(location.search).get('error')];
if(why){const a=document.getElementById('alert');a.textContent=why;a.hidden=false;history.replaceState(null,'','/')}

// "Start as a trainer" picks trainer on the set-up screen after sign-in. Any other sign-in button clears that.
document.addEventListener('click',e=>{const a=e.target.closest('a[href^="/auth/google"]');if(!a)return;try{a.dataset.for?sessionStorage.setItem('gymos-for',a.dataset.for):sessionStorage.removeItem('gymos-for')}catch{}});
