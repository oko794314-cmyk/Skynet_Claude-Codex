// Which screen is shown and what the buttons do. The work is done by the program (../src/app.rs):
// here → there: ask({do:'install'}); there → here: on({p:.4}). In a plain browser a small stand-in answers instead.
const NAMES = { hory: 'hory', lis: 'siayvo', more: 'more', nich: 'nich', dyuny: 'dyuny' }; // sky here → background in the app
const RELEASE = 'https://api.github.com/repos/oko794314-cmyk/skynet-releases/releases/latest';
const now = { dir: 'Програми / Skynet', autostart: true, shortcut: true, pet: true, memory: true, keys: true, ...window.START, sky: 'hory', s: '', account: null, picked: false };
now.lang = now.lang === 'en' ? 'en' : 'uk';
const host = document.getElementById('win'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ask = m => window.ipc ? window.ipc.postMessage(JSON.stringify(m)) : stand(m);
let raf = 0, goal = 0, shownP = 0, last = 0, finished = false, phone = false, disk = null;

function show(s) {
  cancelAnimationFrame(raf);
  now.s = s;
  LANG = now.lang;
  document.documentElement.lang = LANG;
  const c = SKY[now.sky];
  host.innerHTML = `<section class="fr" style="width:${W}px;height:${H}px;border-radius:34px;--p:${c.p};--p2:${c.p2};--on:${c.on};--ink:${c.ink};--bg:${c.a}">${I[s](c, now, now.sky)}</section>`;
  const f = host.firstChild;
  f.querySelectorAll('[data-do],[data-pal],[data-lang],.pick').forEach(e => {
    e.tabIndex = 0;
    e.setAttribute('role', e.classList.contains('pick') ? 'switch' : 'button');
    if (e.classList.contains('pick')) e.setAttribute('aria-checked', e.classList.contains('on'));
  });
  if (!calm) f.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
  f.querySelector('.dock .btn.m')?.focus({ preventScroll: true });
  if (s === 'run') { goal = shownP = last = 0; finished = false; raf = requestAnimationFrame(step); walk(f, 0, c, 0); }
}

/** The number follows the real progress smoothly: it runs faster when it is behind. */
function step(t) {
  const dt = Math.min(.1, last ? (t - last) / 1000 : 0), f = host.firstChild;
  last = t;
  shownP = Math.min(goal, shownP + Math.max(.04, (goal - shownP) * 2.2) * dt);
  walk(f, shownP, SKY[now.sky], calm ? 0 : Math.floor(t / 110));
  if (finished && shownP >= .999) return void setTimeout(() => {
    show(now.update ? 'done' : 'account');
    if (now.go) setTimeout(() => apply(true), 1600); // an update the app started: Skynet opens by itself
  }, 450);
  raf = requestAnimationFrame(step);
}

const install = () => ask({ do: 'install', disk, lang: now.lang });
const apply = open => ask({ do: 'apply', autostart: now.autostart, shortcut: now.shortcut, pet: now.update ? null : now.pet, sky: now.update ? null : NAMES[now.sky], lang: now.picked ? now.lang : null, account: now.account, open });
function close() { // closing the last screen by the cross keeps what is chosen on it
  if (['done', 'phone', 'account'].includes(now.s)) apply(false); else ask({ do: 'close' });
}

/** Messages from the program. */
window.on = m => {
  if ('p' in m) goal = Math.max(goal, m.p);
  if (m.go) show('run');
  if (m.done) { goal = 1; finished = true; }
  if (m.error) { now.error = m.error; show('error'); }
  if (m.space) { now.space = m.space; show('space'); }
  if (m.gone) show('gone');
  if (m.dir) { now.dir = m.dir; disk = null; if (now.s === 'hello') show('hello'); }
  if (m.note) { const d = document.getElementById('dir'); if (d) { d.textContent = said(m.note); setTimeout(() => now.s === 'hello' && (d.textContent = T(now.dir)), 3200); } }
  if (m.close) close();
};

const DO = {
  hello: () => show('hello'), look: () => show('look'), done: () => show('done'),
  pick: () => ask({ do: 'pick' }), min: () => ask({ do: 'min' }), close, install,
  open: () => apply(true),
  remove: () => { show('leaving'); ask({ do: 'remove', memory: now.memory, keys: now.keys }); },
  again: () => now.bye ? DO.remove() : install(),
};
function act(e) {
  const g = e.target.closest('[data-do],[data-pal],[data-lang],.pick');
  if (!g) return;
  if (g.dataset.lang) { now.lang = g.dataset.lang; now.picked = true; show('hello'); }
  else if (g.dataset.pal) { now.sky = g.dataset.pal; show('look'); }
  else if (g.dataset.key) { now[g.dataset.key] = g.classList.toggle('on'); g.setAttribute('aria-checked', now[g.dataset.key]); }
  else if (g.dataset.do.startsWith('acc:')) { now.account = g.dataset.do.slice(4); show(phone ? 'phone' : 'done'); }
  else if (g.dataset.do.startsWith('disk:')) { disk = g.dataset.do[5]; install(); }
  else DO[g.dataset.do]();
}
addEventListener('click', act);
addEventListener('keydown', e => { if (e.key === 'Tab') document.body.classList.add('keys'); if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('[tabindex]')) { e.preventDefault(); act(e); } });
addEventListener('mousedown', e => { if (e.button === 0 && !e.target.closest('[tabindex],.dock')) ask({ do: 'drag' }); });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('dragstart', e => e.preventDefault());
const fit = () => { host.style.transform = `scale(${Math.min(innerWidth / W, innerHeight / H)})`; };
addEventListener('resize', fit);
fit();
show(now.bye ? 'bye' : 'hello');

// the phone screen only when there is something to download
if (!now.bye && !now.update) fetch(RELEASE).then(r => r.ok ? r.json() : {}).then(r => { phone = (r.assets || []).some(a => a.name === 'Skynet.apk'); }).catch(() => {});

/** The browser's stand-in for the program: ?bye, ?update, ?space, ?error, ?phone. */
function stand(m) {
  const q = new URLSearchParams(location.search);
  if (m.do === 'install') {
    if (q.has('space') && !m.disk) return on({ space: { need: 1.4 * 2 ** 30, now: 'C', disks: [{ l: 'C', free: .6 * 2 ** 30, all: 230 * 2 ** 30 }, { l: 'D', free: 212 * 2 ** 30, all: 330 * 2 ** 30, ok: q.get('space') !== 'one' }] } });
    on({ go: true });
    if (q.has('error')) return void setTimeout(() => on({ error: 'Не вдалося замінити файли: доступ заборонено' }), 600);
    let p = 0;
    const t = setInterval(() => { p += .02; on({ p: Math.min(p, .98) }); if (p >= 1) { clearInterval(t); on({ done: true }); } }, 60);
  }
  if (m.do === 'remove') setTimeout(() => on({ gone: true }), 900);
  if (m.do === 'pick') on({ dir: 'D:\\Програми\\Дуже довга назва теки для програм і всього іншого\\Ще одна тека всередині\\Skynet' });
  (window.asked ||= []).push(m);
}
if (!window.ipc) { const q = new URLSearchParams(location.search); if (q.has('bye')) { now.bye = true; show('bye'); } if (q.has('update')) { now.update = true; now.go = q.has('go'); show('hello'); } if (q.has('phone')) phone = true; }

/** The window stays hidden until the font is here. The very first request of a fresh WebView2 may fail, so it is asked again. */
async function font(file, unicodeRange, tries = 6) {
  try { document.fonts.add(await new FontFace('Onest', `url(${file}.woff2)`, { weight: '100 900', unicodeRange }).load()); }
  catch { if (tries) { await new Promise(r => setTimeout(r, 150)); return font(file, unicodeRange, tries - 1); } }
}
Promise.all([
  font('cyrillic', 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116'), font('latin-ext', 'U+0100-02BA,U+1E00-1E9F,U+20A0-20C0'),
  font('latin', 'U+0000-00FF,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212'),
]).finally(() => { ask({ do: 'ready' }); if (now.go) install(); });
