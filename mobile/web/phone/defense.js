// «Захист»: Skynet Defense in the hand. What goes on in the account, the lock of the computer, the devices, who came in,
// the code that changes every 30 seconds, and the lock of the app itself. It answers «це ти?» with a number and a slider.
import { $, $$, esc, icon, on, emit, toast, sheet, plural } from '../core/lib.js';
import { btn, mascot, ask } from '../core/page.js';
import { session, refresh, entered, watch, asking, decide, v1 } from '../core/session.js';
import { again, addDevice, EVENT } from '../tabs/cloud.js';
import { native } from './native.js';
import { secret, saveSecret } from './keep.js';
import { sha } from './seal.js';
import { readCode, join, joined, back } from './account.js';

const KIND = { pc: 'monitor', laptop: 'laptop', phone: 'smartphone', web: 'globe' };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let open = false; // unlocked with a finger since the tab was opened
let seen = { events: null, pcs: [] }; // what the account said last: who came in, which computers hear the phone
let held = null; // the phone waits for a yes: {id, secret, number}

/** The finger or the face of the owner, when they asked for it. */
export async function itsMe(why) {
  if (!secret.lock) return true;
  try { await native('bio', { title: why }); return true; } catch (e) { if (e.code !== 'cancel') toast(e.message); return false; }
}

/* ---------- the whole app behind the finger ---------- */
const AWAY = 60e3; // a look at another app is not leaving
let curtain = null, prompting = false, leftAt = 0;
function shutApp() {
  if (curtain || !secret.whole) return;
  curtain = document.createElement('dialog'); curtain.className = 'df-shut';
  curtain.innerHTML = `${mascot(110)}<h2>Скайнет замкнено</h2><button type="button" class="btn main">${icon('lock', 19)}Відкрити</button>`;
  curtain.addEventListener('cancel', (e) => e.preventDefault());
  $('button', curtain).onclick = openApp;
  document.body.append(curtain); curtain.showModal(); openApp();
}
async function openApp() {
  if (prompting) return; prompting = true;
  try { await native('bio', { title: 'Відкрити Скайнет' }); }
  catch (e) { prompting = false; if (e.code !== 'none') return; secret.whole = secret.lock = false; saveSecret(); toast('На телефоні більше немає блокування екрана, тому замок вимкнено'); }
  prompting = false; leftAt = 0; curtain?.close(); curtain?.remove(); curtain = null;
}
export function guardApp() {
  shutApp();
  document.addEventListener('visibilitychange', () => {
    if (prompting) return; // the phone's own question covers the app too
    if (document.hidden) leftAt = Date.now(); else if (leftAt && Date.now() - leftAt > AWAY) shutApp();
  });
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
    b.innerHTML = `<div class="df-who">${icon(KIND[r.kind] || 'monitor', 34, 1.6)}<b>${esc(r.device)}</b></div>${r.why === 'invite' ? '' : `<p>Яке число видно на його екрані?</p>
      <div class="df-nums">${r.choices.map((n) => `<button type="button" data-n="${n}" aria-pressed="false">${n}</button>`).join('')}</div>`}
      <div class="df-slide${r.why === 'invite' ? '' : ' off'}"><i></i><span>Потягни, щоб впустити</span><button type="button" aria-label="Впустити">${icon('arrow-right', 22, 2.2)}</button></div>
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

  const outside = () => `<header class="ph"><div><h1>Телефон стане ключем</h1><p>Хто б не входив у твій акаунт, спершу спитаю тут.</p></div></header>
    <div class="df-hero"><i></i><i></i>${mascot(100)}<span>${icon('shield', 28, 1.8)}</span></div>
    <p class="err" role="alert">${esc(error)}</p>
    <button type="button" class="btn main df-go" data-go="account">${icon('user-round', 20)}Створити акаунт або увійти</button>
    <span class="or">або акаунт уже є на комп’ютері</span>
    <button type="button" class="btn" data-df="scan">${icon('camera', 20)}Сканувати QR з комп’ютера</button><button type="button" class="btn" data-df="type">${icon('keyboard', 18)}Ввести код</button>
    <p class="muted df-note">QR показує Скайнет на комп’ютері: Акаунт, Додати пристрій.</p>`;
  const waitingFor = () => `<div class="df-wait"><p>Натисни «Впустити» на комп’ютері</p><p class="muted">Там, де ти взяв код, уже з’явилось запитання.</p><span class="typing"><i></i><i></i><i></i>Чекаю на «так»</span><button type="button" class="btn" data-df="cancel">Скасувати</button></div>`;
  const lost = () => `<div class="box df-lost"><b>${icon('triangle-alert', 19)}Акаунт не відповідає</b><p class="muted">${esc(session.problem)}. Якщо Скайнет на комп’ютері запускали заново, його адреса змінилась: натисни там «Додати пристрій» і наведи камеру на новий QR.</p>${btn('Сканувати новий QR', 'camera', 'data-df="scan"')}</div>`;
  const when = (at) => { const d = new Date(at * 1000), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5), t = d.toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' }); return days < 1 ? `сьогодні о ${t}` : days < 2 ? `учора о ${t}` : d.toLocaleDateString('uk', { day: 'numeric', month: 'long' }); };
  const BAD = ['denied', 'bad_code'];
  /** One sentence about the account, made only of what it really says. */
  function state() {
    const me = session.me || {}, n = me.devices?.length || 1, bad = seen.events?.find((e) => BAD.includes(e.kind) && Date.now() / 1000 - e.at < 7 * 86400), many = `${n} ${plural(n, 'пристрій', 'пристрої', 'пристроїв')} в акаунті`;
    if (session.problem) return ['warn', 'Немає зв’язку з акаунтом', session.problem];
    if (bad) return ['warn', 'Когось не впущено', `Було ${when(bad.at)}. Якщо це був чужий, зміни пароль`];
    if (me.recovery_left === 0) return ['warn', 'Немає запасних кодів', 'Створи їх в Акаунті, щоб не втратити доступ'];
    return ['', 'Усе спокійно', many];
  }
  const inside = () => {
    const me = session.me || {}, devices = me.devices || [], shut = secret.lock && !open, [tone, head, note] = state(), rows = (seen.events || []).filter((e) => EVENT[e.kind]).slice(0, 3);
    return `<header class="ph"><div><h1>Захист</h1><p>${esc(me.email || '')}</p></div></header>
      <div class="df-state ${tone}"><i>${icon(tone ? 'triangle-alert' : 'shield', 30, 1.8)}</i><span><b>${head}</b><small>${esc(note)}</small></span></div>${session.problem && !session.info.firebase ? lost() : ''}
      <div class="df-do"><button type="button" data-df="pc">${icon('lock', 24)}<b>Заблокувати ПК</b><small>${esc(pcLine())}</small></button><button type="button" data-df="add">${icon('qr-code', 24)}<b>Додати пристрій</b><small>${devices.length} з ${me.max_devices || 3}</small></button></div>
      <button type="button" class="df-ring ${shut ? 'shut' : ''}" data-df="${shut ? 'unlock' : 'copy'}" aria-label="${shut ? 'Показати код' : 'Скопіювати код'}"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44"/><circle class="t" cx="50" cy="50" r="44" pathLength="100"/></svg>${shut ? `<span><b>Код для входу</b><small>Торкнись, щоб побачити</small></span>${icon('lock', 22)}` : `<span><small>Код для входу</small><b class="code">·····</b></span>${icon('copy', 20)}`}</button>
      <div class="box df-list"><h3>Пристрої</h3>${devices.map((d) => `<div class="df-row">${icon(KIND[d.kind] || 'monitor', 21)}<span>${esc(d.name)}<small>${d.current ? 'цей телефон' : on_(d) ? 'на зв’язку' : when(d.seen)}</small></span>${d.current ? '' : `<button type="button" class="round" data-off="${esc(d.id)}" aria-label="Прибрати ${esc(d.name)}">${icon('x', 18)}</button>`}</div>`).join('')}</div>
      ${rows.length ? `<div class="box df-list"><h3>Останні події</h3>${shut ? `<button type="button" class="df-row" data-df="unlock">${icon('lock', 21)}<span>Торкнись, щоб побачити</span></button>` : rows.map((e) => `<div class="df-row ${BAD.includes(e.kind) ? 'bad' : ''}">${icon(BAD.includes(e.kind) ? 'triangle-alert' : 'check', 21)}<span>${EVENT[e.kind]}<small>${e.note ? `<span>${esc(e.note)}</span> · <span>${when(e.at)}</span>` : when(e.at)}</small></span></div>`).join('')}</div>` : ''}
      <div class="box df-list"><h3>Замок</h3><div class="df-row">${icon('key-round', 21)}<span>Палець для важливого<small>Код, новий пристрій, керування ПК</small></span><label class="sw"><input type="checkbox" data-lock aria-label="Палець або обличчя для важливого" ${secret.lock ? 'checked' : ''}><i></i></label></div>
        <div class="df-row">${icon('lock', 21)}<span>Палець для всього Скайнета<small>Чати й нотатки бачиш лише ти</small></span><label class="sw"><input type="checkbox" data-whole aria-label="Палець або обличчя, щоб відкрити Скайнет" ${secret.whole ? 'checked' : ''}><i></i></label></div></div>
      <button type="button" class="btn" data-go="account">${icon('key-round', 19)}Змінити пароль</button>
      <p class="muted df-note">Коли хтось входитиме, запит з’явиться тут, поки Скайнет відкритий.</p>`;
  };
  const on_ = (d) => seen.pcs.some((p) => p.online && p.short === d.id);
  const pcLine = () => { const p = seen.pcs.find((x) => x.online && x.allowed) || seen.pcs[0]; return !p ? 'ПК ще не додано' : !p.allowed ? 'не дозволено на ПК' : p.online ? p.name : 'не на зв’язку'; };
  /** Who came in and which computers are there. Old servers know neither: then the tab does without. */
  async function look() {
    if (!alive || !session.signed || document.hidden) return;
    const [events, pcs] = await Promise.all([v1('events').catch(() => seen.events), v1('far').catch(() => [])]);
    seen = { events: Array.isArray(events) ? events : null, pcs: await Promise.all((Array.isArray(pcs) ? pcs : []).map(async (p) => ({ ...p, short: (await sha(p.id)).slice(0, 16) }))) };
    draw();
  }
  function lockPc() {
    const ready = seen.pcs.filter((p) => p.online && p.allowed);
    if (!ready.length) return toast(!seen.pcs.length ? 'Спершу додай комп’ютер до акаунта' : seen.pcs.some((p) => p.allowed) ? 'ПК не на зв’язку: вимкнений або Скайнет на ньому закрито' : 'Увімкни на ПК: Акаунт, «Керування з телефона»');
    sheet('Заблокувати ПК?', (b, close) => {
      b.innerHTML = `<p>Екран закриється, а відкрити його можна буде лише за самим ПК, з паролем Windows.</p><p class="err" role="alert"></p><div class="chips-row">${ready.map((p) => btn(ready.length > 1 ? p.name : `Заблокувати «${p.name}»`, 'lock', `data-pc="${esc(p.id)}"`, true)).join('')}</div>`;
      b.onclick = async (e) => {
        const x = e.target.closest('[data-pc]'); if (!x || x.disabled) return;
        if (!await itsMe('Заблокувати ПК')) return;
        x.disabled = true;
        try { await v1('far/tell', { pc: x.dataset.pc, do: 'hand', acts: [{ k: 'lock' }] }); close(); native('buzz', { short: true }).catch(() => {}); toast('Команду надіслано на ПК'); }
        catch (err) { x.disabled = false; $('.err', b).textContent = err.message; }
      };
    });
  }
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
    const state = held ? `w${held.number}` : !session.ready ? 'q' : session.signed ? `i${open}${secret.lock}${secret.whole}${session.problem}${JSON.stringify([session.me?.devices, session.me?.recovery_left, seen])}` : `o${error}`;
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
    const off = e.target.closest('[data-off]')?.dataset.off, dev = off && session.me.devices.find((x) => x.id === off);
    if (dev) return again(`Прибрати «${dev.name}»?`, 'Він одразу вийде з акаунта.', 'Прибрати', async (v) => { await v1(`devices/${off}/remove`, v); await refresh(); look(); });
    const d = e.target.closest('[data-df]')?.dataset.df; if (!d) return;
    if (d === 'scan') { try { const text = await native('scan'); if (text) enter(text); } catch (x) { error = x.message; draw(); } }
    else if (d === 'pc') lockPc();
    else if (d === 'add') addDevice();
    else if (d === 'type') { const t = await ask('Код із комп’ютера', '', 'XXXX-XXXX', 'Увійти'); if (t) enter(t); }
    else if (d === 'cancel') { held = null; await back(); draw(); }
    else if (d === 'unlock') { if (await itsMe('Показати код Skynet Defense')) { open = true; draw(); } }
    else if (d === 'copy' && session.defense) navigator.clipboard.writeText(session.defense.code).then(() => toast('Код скопійовано'), () => {});
  };
  main.onchange = async (e) => {
    const whole = 'whole' in e.target.dataset; if (!whole && !('lock' in e.target.dataset)) return;
    const want = e.target.checked;
    try { await native('bio', { title: want ? 'Увімкнути замок' : 'Вимкнути замок' }); secret[whole ? 'whole' : 'lock'] = want; open = true; await saveSecret(); } catch (x) { if (x.code !== 'cancel') toast(x.message); }
    shown = ''; draw();
  };
  const hide = () => { if (document.hidden && secret.lock) { open = false; draw(); } };
  document.addEventListener('visibilitychange', hide);
  const offs = [on('session', draw), on('defense', draw), on('approved', () => setTimeout(look, 2600))], again_ = setInterval(look, 30000);
  watch(true); draw(); look();
  return () => { alive = false; open = false; clearInterval(again_); watch(false); offs.forEach((f) => f()); document.removeEventListener('visibilitychange', hide); main.onclick = main.onchange = null; };
} };
