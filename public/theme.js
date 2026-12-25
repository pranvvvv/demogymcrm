// Light or dark. Follows the phone until the owner picks one; the pick is kept on this device. Loaded before the page is drawn, so the wrong colours never flash.
(() => {
  const KEY = 'gymos-theme', root = document.documentElement, phone = matchMedia('(prefers-color-scheme:dark)');
  const picked = () => { try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : ''; } catch { return ''; } };
  const show = t => {
    root.dataset.theme = t;
    document.querySelectorAll('meta[name=theme-color]').forEach(m => { m.content = t === 'dark' ? '#0b0b0d' : '#f1f0ed'; }); // the bar around the phone's clock
  };
  const follow = () => show(picked() || (phone.matches ? 'dark' : 'light'));
  follow();
  phone.addEventListener('change', follow);
  window.addEventListener('storage', e => { if (e.key === KEY || e.key === null) follow(); }); // another open tab
  document.addEventListener('click', e => {
    if (!e.target.closest('.lamp')) return;
    const t = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, t); } catch { /* private browsing: lasts until the page closes */ }
    show(t);
  });
})();
