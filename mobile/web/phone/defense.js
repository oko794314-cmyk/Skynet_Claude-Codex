// «Захист»: Skynet Defense in the hand. The phone joins the account by the QR on the computer, shows the code that changes
// every 30 seconds, and answers «це ти?» with a number and a slider.
import { $, $$, esc, icon, on, emit, toast, sheet, plural } from '../core/lib.js';
import { btn, mascot, ask } from '../core/page.js';
import { session, refresh, entered, watch, asking, decide } from '../core/session.js';
import { native } from './native.js';
import { secret, saveSecret } from './keep.js';
import { readCode, join, joined, back } from './account.js';

const KIND = { pc: 'monitor', laptop: 'laptop', phone: 'smartphone', web: 'globe' };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let open = false; // unlocked with a finger since the tab was opened
let held = null; // the phone waits for a yes: {id, secret, number}

/** The finger or the face of the owner, when they asked for it. */
async function itsMe(why) {
  if (!secret.lock) return true;
  try { await native('bio', { title: why }); return true; } catch (e) { if (e.code !== 'cancel') toast(e.message); return false; }
}

/* ---------- somebody signs in: a number and a slider ---------- */
function slider(root, done) {
  const s = $('.df-slide', root), b = $('button', s), fill = $('i', s); let from = null, x = 0, max = 1;
  const put = (v) => { x = v; b.style.transform = `translateX(${v}px)`; fill.style.width = `${v + 60}px`; s.style.setProperty('--gone', v / max); };
  const home = () => { s.classList.add('ease'); put(0); setTimeout(() => s.classList.remove('ease'), 320); };
  b.onpointerdown = (e) => { if (s.classList.contains('off')) return; from = e.clientX - x; max = s.clientWidth - 62; b.setPointerCapture(e.pointerId); };
  b.onpointermove = (e) => { if (from !== null) put(Math.max(0, Math.min(max, e.clientX - from))); };
  b.onpointerup = () => { if (from === null) return; from = null; if (x > max * .9) { put(max); done(); } else home(); };
  b.onpointercancel = () => { from = null; home(); };
  b.onkeydown = (e) => { if (e.key === 'Enter' && !s.classList.contains('off')) done(); };
  return home;
}
asking.with = (r) => {
  let number = null, busy = false;
  native('buzz').catch(() => {});
  return sheet(r.why === 'invite' ? 'Під’єднати пристрій?' : 'Хтось входить у твій акаунт', (b, close) => {
    b.closest('dialog').classList.add('df-ask');
    b.innerHTML = `<div class="df-who">${icon(KIND[r.kind] || 'monitor', 34, 1.6)}<b>${esc(r.device)}</b></div><p>Яке число видно на його екрані?</p>
      <div class="df-nums">${r.choices.map((n) => `<button type="button" data-n="${n}" aria-pressed="false">${n}</button>`).join('')}</div>
      <div class="df-slide off"><i></i><span>Потягни, щоб впустити</span><button type="button" aria-label="Впустити">${icon('arrow-right', 22, 2.2)}</button></div>
      <p class="err" role="alert"></p><button type="button" class="df-no" data-no>Це не я</button>`;
    const send = async (ok) => {
      if (busy) return; busy = true;
      try {
        if (ok && !await itsMe(`Впустити «${r.device}»`)) return home();
        const a = await decide(r.id, ok, number);
        close(); native('buzz', { short: true }).catch(() => {});
        toast(a.status === 'approved' ? 'Пристрій впущено' : a.wrong_number ? 'Число не те, вхід відхилено' : 'Не впустив. Якщо це був чужий, зміни пароль в Акаунті');
      } catch (e) { $('.err', b).textContent = e.message; home(); } finally { busy = false; }
    };
    const home = slider(b, () => send(true));
    b.onclick = (e) => {
      const n = e.target.closest('[data-n]');
      if (n) { number = +n.dataset.n; $('.df-slide', b).classList.remove('off'); $$('[data-n]', b).forEach((x) => x.setAttribute('aria-pressed', x === n)); }
      else if (e.target.closest('[data-no]')) send(false);
    };
  });
};

/* ---------- the tab ---------- */
export const defense = { mount(main) {
  let alive = true, shown = '', error = '';
  main.innerHTML = '<div class="page df"></div>';
  const page = $('.df', main);

  const outside = () => `<header class="ph"><div><h1>Зроби телефон ключем</h1><p>Хто б не входив у твій акаунт, спершу спитаю тут.</p></div></header>
    <div class="df-hero"><i></i><i></i>${mascot(150)}<span>${icon('shield', 40, 1.7)}</span></div>
    <ol class="df-steps"><li>На комп’ютері відкрий <b>Акаунт, Пристрої</b></li><li>Натисни <b>Додати пристрій</b>, з’явиться QR</li><li>Наведи на нього цю камеру</li></ol>
    <p class="err" role="alert">${esc(error)}</p>
    <button type="button" class="btn main df-go" data-df="scan">${icon('camera', 20)}Сканувати QR</button><button type="button" class="btn" data-df="type">${icon('keyboard', 18)}Ввести код</button>`;
  const waitingFor = () => `<div class="df-wait"><p>Вибери це число на комп’ютері</p><b class="df-big">${+held.number}</b><p class="muted">Так видно, що це справді твій телефон.</p><span class="typing"><i></i><i></i><i></i>Чекаю на «так»</span><button type="button" class="btn" data-df="cancel">Скасувати</button></div>`;
  const lost = () => `<div class="box df-lost"><b>${icon('triangle-alert', 19)}Акаунт не відповідає</b><p class="muted">${esc(session.problem)}. Якщо Скайнет на комп’ютері запускали заново, його адреса змінилась: натисни там «Додати пристрій» і наведи камеру на новий QR.</p>${btn('Сканувати новий QR', 'camera', 'data-df="scan"')}</div>`;
  const inside = () => {
    const devices = session.me?.devices || [], shut = secret.lock && !open;
    return `<header class="ph"><div><h1>Skynet Defense</h1><p>${esc(session.me?.email || '')}</p></div></header>${session.problem ? lost() : ''}
      <button type="button" class="df-ring ${shut ? 'shut' : ''}" data-df="${shut ? 'unlock' : 'copy'}" aria-label="${shut ? 'Показати код' : 'Скопіювати код'}"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46"/><circle class="t" cx="50" cy="50" r="46" pathLength="100"/></svg>${shut ? `<span>${icon('lock', 40, 1.6)}<small>Торкнись, щоб побачити код</small></span>` : '<span><b class="code">·····</b><small>код для входу, діє один раз</small></span>'}</button>
      <div class="box"><h3>${devices.length} з ${session.me?.max_devices || 3} ${plural(session.me?.max_devices || 3, 'пристрою', 'пристроїв', 'пристроїв')}</h3>${devices.map((d) => `<div class="row">${icon(KIND[d.kind] || 'monitor', 22)}<span>${esc(d.name)}<small>${d.current ? 'цей телефон' : `був ${new Date(d.seen * 1000).toLocaleDateString('uk', { day: 'numeric', month: 'long' })}`}</small></span></div>`).join('')}<div class="chips-row">${btn('Акаунт і пристрої', 'user-round', 'data-go="account"')}</div></div>
      <div class="box"><div class="set"><span><b>Замок на палець або обличчя</b><small>Щоб побачити код і впустити когось</small></span><div class="ctl"><label class="sw"><input type="checkbox" data-lock ${secret.lock ? 'checked' : ''}><i></i></label></div></div></div>
      <p class="muted df-note">Запит на вхід приходить, поки Скайнет відкритий. Коли входиш на новому пристрої, тримай його на екрані.</p>`;
  };
  function ring() {
    const d = session.defense, c = $('.code', page), t = $('.df-ring .t', page); if (!d || !t) return;
    if (t.dataset.code !== d.code) {
      t.dataset.code = d.code; t.style.animation = 'none'; void t.getBoundingClientRect(); // starts where the code really is
      t.style.animation = `df-drain ${d.step}s linear ${-(d.step - d.left + (performance.now() - d.at) / 1000)}s forwards`;
    }
    if (c && c.textContent !== d.code) { c.textContent = d.code; c.classList.remove('new'); void c.offsetWidth; c.classList.add('new'); }
  }
  function draw() {
    if (!alive) return;
    const state = held ? `w${held.number}` : !session.ready ? 'q' : session.signed ? `i${open}${secret.lock}${session.problem}${JSON.stringify(session.me?.devices || '')}` : `o${error}`;
    if (state !== shown) { shown = state; page.innerHTML = held ? waitingFor() : !session.ready ? '<p class="muted">Перевіряю акаунт…</p>' : session.signed ? inside() : outside(); }
    ring();
  }
  async function enter(text) {
    error = '';
    try {
      const mine = held = await join(readCode(text)); draw();
      while (held === mine) {
        await pause(1500); if (held !== mine) return;
        let s; try { s = await joined(mine); } catch (e) { if (e.code === 'offline' || !e.status) continue; throw e; }
        if (s.status === 'pending') continue;
        held = null;
        if (s.status !== 'approved') throw new Error(s.status === 'denied' ? 'На комп’ютері відповіли «ні»' : 'Час вийшов. Візьми новий QR');
        open = true; entered(s); refresh(); native('buzz', { short: true }).catch(() => {});
        toast('Готово. Тепер цей телефон твій ключ'); emit('approved');
      }
    } catch (e) { held = null; error = e.message; if (session.signed) toast(error); }
    draw();
  }
  main.onclick = async (e) => {
    const d = e.target.closest('[data-df]')?.dataset.df; if (!d) return;
    if (d === 'scan') { try { const text = await native('scan'); if (text) enter(text); } catch (x) { error = x.message; draw(); } }
    else if (d === 'type') { const t = await ask('Код або посилання з комп’ютера', '', 'https://…/d#XXXX-XXXX', 'Під’єднати'); if (t) enter(t); }
    else if (d === 'cancel') { held = null; await back(); draw(); }
    else if (d === 'unlock') { if (await itsMe('Показати код Skynet Defense')) { open = true; draw(); } }
    else if (d === 'copy' && session.defense) navigator.clipboard.writeText(session.defense.code).then(() => toast('Код скопійовано'), () => {});
  };
  main.onchange = async (e) => {
    if (!('lock' in e.target.dataset)) return;
    const want = e.target.checked;
    try { await native('bio', { title: want ? 'Увімкнути замок' : 'Вимкнути замок' }); secret.lock = want; open = true; await saveSecret(); } catch (x) { if (x.code !== 'cancel') toast(x.message); }
    shown = ''; draw();
  };
  const hide = () => { if (document.hidden && secret.lock) { open = false; draw(); } };
  document.addEventListener('visibilitychange', hide);
  const offs = [on('session', draw), on('defense', draw)];
  watch(true); draw();
  return () => { alive = false; open = false; watch(false); offs.forEach((f) => f()); document.removeEventListener('visibilitychange', hide); main.onclick = main.onchange = null; };
} };
