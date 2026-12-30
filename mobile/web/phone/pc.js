// «ПК»: the computer from afar. The person writes what to do, Skynet on the computer does it and answers here with its steps,
// a picture of the screen and questions. The computer's half is skynet_core/accounts/far.py, the line between them is in fire.js.
import { $, esc, icon, on, emit, toast, sheet } from '../core/lib.js';
import { btn, mascot } from '../core/page.js';
import { session, v1 } from '../core/session.js';
import { openTab } from '../core/shell.js';
import { listen } from '../core/voice.js';
import { one, write } from './keep.js';
import { itsMe } from './defense.js';
import { watchPc } from './account.js';
import { notice, busy } from './notice.js';
import { pref, setPref } from '../core/prefs.js';

const PICS = 12, SAYS = 40, IDEAS = [['Підготуй ПК до роботи', 'zap'], ['Що зараз відкрито?', 'search'], ['Увімкни музику', 'music']];
let far = null; // {pc, tip, says: [...], pics: {task: jpeg}}
let list = null, trouble = '', live = false, timer = 0, busyUntil = 0, pulsed = 0, mounted = 0;

const working = () => far?.says.some((s) => s.status === 'work');
const pc = () => list?.find((x) => x.id === far?.pc);
const keep = () => write('files', { far: structuredClone(far) }).catch(() => {});
async function choose(id) {
  const old = (await one('files', 'far').catch(() => null)) || null;
  far = old?.pc === id ? old : { pc: id, tip: 0, says: [], pics: {} };
}
/** Which computers the account has, and whether they listen. */
async function find() {
  try {
    list = await v1('far'); trouble = '';
    const was = far?.pc, pick = list.find((x) => x.id === was) || list.find((x) => x.online) || list.find((x) => x.allowed) || list[0];
    if (pick && pick.id !== was) await choose(pick.id);
  } catch (e) { trouble = e.code === 'route' ? 'server' : e.message; list ||= []; }
}
async function hear() {
  const mine = far, was = mine.tip, pulse = Date.now() - pulsed > 12000, d = await v1('far/hear', { pc: mine.pc, tip: was, pulse });
  if (far !== mine) return;
  if (pulse) pulsed = Date.now();
  if (pulse && pc()) Object.assign(pc(), { online: d.online, allowed: d.allowed });
  for (const s of d.says) {
    const i = mine.says.findIndex((x) => x.id === s.id), before = mine.says[i];
    if (i < 0) mine.says.push(s); else mine.says[i] = s;
    if (before?.status === 'work' && (s.status !== 'work' || (s.approval && s.approval.id !== before.approval?.id)))
      notice(s.approval ? { id: 'pc', kind: 'ask', title: 'ПК питає дозволу', text: s.approval.label, tab: 'pc' }
        : { id: 'pc', kind: s.status === 'done' ? 'pc' : 'bad', title: s.status === 'done' ? 'ПК усе зробив' : 'ПК зупинився', text: s.error || s.text || s.ask, tab: 'pc' });
  }
  mine.tip = d.tip;
  if (mounted === 0 || document.hidden) { const w = mine.says.findLast((s) => s.status === 'work'); busy(w ? `ПК: ${w.doing || w.steps.at(-1)?.label || w.ask}` : ''); }
  if (d.says.length) {
    busyUntil = Date.now() + 60000;
    mine.says = mine.says.sort((a, b) => a.at - b.at).slice(-SAYS);
    const last = [...mine.says].reverse().find((s) => s.pic);
    if (last && mine.pics[last.id]?.id !== last.pic) {
      const p = await v1('far/screen', { pc: mine.pc });
      if (p && far === mine) { mine.pics[p.task] = { id: p.id, jpeg: p.jpeg, at: Date.now() }; for (const [k] of Object.entries(mine.pics).sort((a, b) => b[1].at - a[1].at).slice(PICS)) delete mine.pics[k]; }
    }
    keep(); emit('far');
  } else if (pulse) emit('far');
}
/** Asks often while something is going on and the person is looking; keeps an ear on a task when they went to another tab. */
async function beat() {
  clearTimeout(timer);
  if (live) return;
  if (!session.signed || !(working() || (mounted && !document.hidden))) return;
  live = true;
  try {
    if (!list || !pc()?.allowed) { await find(); emit('far'); }
    if (pc()?.allowed) await hear();
    trouble = trouble === 'server' ? trouble : '';
  } catch (e) { trouble = e.message; emit('far'); }
  live = false;
  timer = setTimeout(beat, trouble || !pc()?.allowed ? 6000 : working() || Date.now() < busyUntil ? 1300 : 4000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { pulsed = 0; beat(); } });

async function order(what) {
  busyUntil = Date.now() + 60000;
  const { id } = await v1('far/tell', { pc: far.pc, ...what });
  if (what.do === 'task' || what.do === 'screen') {
    far.says.push({ id, at: Date.now() / 1000, do: what.do, ask: what.text || '', steps: [], text: '', status: 'work', sent: Date.now() });
    keep(); emit('far');
  }
  beat();
}

/** A task said in the chat with Skynet. Answers in words for the model. */
export async function give(text) {
  if (!session.signed) return 'ПОМИЛКА: телефон не в акаунті, тому комп’ютера не видно';
  if (!pc()?.online) await find();
  const c = pc();
  if (!c) return 'ПОМИЛКА: у цьому акаунті ще немає комп’ютера';
  if (!c.allowed) return 'ПОМИЛКА: на комп’ютері не ввімкнено «Керування з телефона» (Скайнет на ПК, Акаунт)';
  if (!c.online) return 'ПОМИЛКА: комп’ютер вимкнений або спить';
  if (working()) return 'ПОМИЛКА: комп’ютер ще робить попереднє завдання';
  await order({ do: 'task', text: text.slice(0, 2000) });
  return `Передав на «${c.name}». Хід і екран видно в розділі «ПК», коли закінчить, прийде сповіщення`;
}

/* ---------- the live picture: the computer sends its screen again and again while this tab is open ---------- */
const eye = { ctl: null, pc: '', pic: null, began: 0, note: '' };
const seeing = () => mounted && !document.hidden && session.signed && pc()?.online && pc()?.allowed && pref('pcLive');
async function gaze() {
  if (eye.ctl || !seeing()) return;
  const ctl = (eye.ctl = new AbortController()), id = (eye.pc = far.pc); eye.began = Date.now(); eye.note = '';
  const look = (fresh) => v1('far/tell', { pc: id, do: 'live', fresh }).catch((e) => { eye.note = e.message; emit('eye'); });
  look(true);
  const again = setInterval(() => (seeing() && far?.pc === id ? look(false) : blink()), 20000);
  ctl.signal.addEventListener('abort', () => clearInterval(again), { once: true });
  emit('eye');
  for (let rest = 1000; !ctl.signal.aborted; rest = Math.min(rest * 2, 15000)) {
    const from = Date.now();
    try { await watchPc(id, ctl.signal, (p) => { eye.pic = { ...p, pc: id, got: Date.now() }; eye.note = ''; emit('eye'); }); } catch { /* the line broke, once more below */ }
    if (Date.now() - from > 30000) rest = 1000;
    if (!ctl.signal.aborted) await new Promise((r) => setTimeout(r, rest));
  }
}
function blink() { if (!eye.ctl) return; eye.ctl.abort(); eye.ctl = null; if (session.signed) v1('far/tell', { pc: eye.pc, do: 'live', on: false }).catch(() => {}); emit('eye'); }
document.addEventListener('visibilitychange', () => (document.hidden ? blink() : gaze()));

/* ---------- how one answer looks ---------- */
const rich = (t) => esc(t).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
const jpeg = (p) => `data:image/jpeg;base64,${p.jpeg}`;
const clock = (at) => new Date(at * 1000).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' });
const mark = (s, busy) => (s.ok ? ['ok', 'check'] : s.ok === false ? ['bad', 'x'] : busy ? ['run', 'loader'] : ['off', 'square']);
function question(a) {
  if (a.tool === 'pay') return `<div class="allow box"><b>Оплата чекає на ПК</b><p>${esc(a.label)}</p><small class="what">${esc(a.args)}</small><p class="muted">Гроші підтверджуються лише за самим комп’ютером.</p><div class="chips-row">${btn('Відмінити', 'x', 'data-f="no"')}</div></div>`;
  return `<div class="allow box"><b>Дозволити?</b><p>${esc(a.label)}</p>${a.args ? `<small class="what">${esc(a.args)}</small>` : ''}<div class="chips-row">${btn('Дозволити', 'check', 'data-f="yes"', true)}${btn('Ні', 'x', 'data-f="no"')}</div></div>`;
}
function answer(s, last) {
  const busy = s.status === 'work', p = far.pics[s.id], late = s.sent && Date.now() - s.sent > 25000;
  return `${s.steps.length ? `<ul class="steps">${s.steps.slice(-8).map((x) => { const [c, i] = mark(x, busy); return `<li class="${c}">${icon(i, 15, 2.4)}<span>${esc(x.label)}</span></li>`; }).join('')}</ul>` : ''}
    ${p && !(last && busy && pref('pcLive')) ? `<button type="button" class="pc-pic" data-f="zoom" aria-label="Збільшити екран"><img alt="Екран комп’ютера" src="${jpeg(p)}"><small>${busy ? '<i></i>зараз' : clock(p.at / 1000)}</small></button>` : ''}
    ${s.choice ? `<p class="said">${rich(s.choice.question)}</p>${last && !busy ? `<div class="options">${s.choice.options.map((o, i) => `<button type="button" data-f="pick" data-i="${i}"><i>${i + 1}</i><span>${esc(o)}</span></button>`).join('')}</div>` : ''}` : s.text ? `<p class="said">${rich(s.text)}</p>` : ''}
    ${busy && s.approval ? question(s.approval) : ''}${busy && !s.approval ? `<span class="typing"><i></i><i></i><i></i>${esc(late ? 'ПК ще не відповів' : s.sent ? 'Передаю на ПК' : s.doing || 'Роблю')}</span>` : ''}
    ${s.status === 'stopped' ? `<span class="stopped">${icon('square', 13)}Зупинено</span>` : ''}${s.error ? `<p class="err">${esc(s.error)}</p>` : ''}`;
}
/** The whole screen: opens large, a double tap brings it closer, a finger moves it. */
function zoom(id) { // without an id: the live picture, which goes on moving
  const p = id ? far.pics[id] : eye.pic; if (!p) return;
  const d = document.createElement('dialog'); d.className = `pc-big${innerHeight > innerWidth ? ' side' : ''}`;
  d.innerHTML = `<div><img alt="Екран комп’ютера" src="${jpeg(p)}"></div><button type="button" class="round" aria-label="Закрити">${icon('x', 22)}</button>`;
  document.body.append(d); d.showModal();
  const box = $('div', d); let near = false, tap = 0;
  $('button', d).onclick = () => d.close();
  const off = id ? null : on('eye', () => { if (eye.pic) $('img', d).src = jpeg(eye.pic); });
  d.onclose = () => { off?.(); d.remove(); };
  box.onclick = (e) => {
    if (e.timeStamp - tap > 320) { tap = e.timeStamp; return; }
    tap = 0; near = !near;
    const r = $('img', d).getBoundingClientRect(), side = d.classList.contains('side'), x = side ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width, y = side ? (r.right - e.clientX) / r.width : (e.clientY - r.top) / r.height;
    d.classList.toggle('near', near);
    if (near) box.scrollTo(x * box.scrollWidth - box.clientWidth / 2, y * box.scrollHeight - box.clientHeight / 2);
  };
}

const how = () => sheet('Увімкни на комп’ютері', (b) => {
  b.innerHTML = '<ol class="df-steps"><li>Відкрий Скайнет на ПК і зайди в <b>Акаунт</b></li><li>Увімкни <b>Керування з телефона</b></li><li>Готово, екран з’явиться тут</li></ol><p class="muted">Без цього перемикача телефон нічого не може зробити з ПК.</p>';
});

/* ---------- the tab ---------- */
export const pcTab = { mount(main) {
  mounted += 1; pulsed = 0;
  main.innerHTML = `<div class="pcs"><header><h1>Мій ПК</h1><button type="button" class="pc-who" data-f="which" hidden></button><button type="button" class="round" data-f="screen" aria-label="Показати екран наживо" hidden>${icon('monitor', 21)}</button></header>
    <section class="pc-live" hidden><button type="button" class="pc-pic" data-f="big" aria-label="Екран на весь телефон"><img alt="Екран комп’ютера зараз" hidden><span></span><small><i></i>наживо</small>${icon('maximize-2', 20)}</button><button type="button" class="round" data-f="live"></button></section>
    <div class="feed" aria-live="polite"></div>
    <form class="line" hidden><input aria-label="Що зробити на ПК" placeholder="Що зробити на ПК?" autocomplete="off" enterkeyhint="send" maxlength="2000"><button type="button" class="round" data-f="mic" aria-label="Сказати голосом">${icon('mic', 20)}</button><button class="go" aria-label="Надіслати"></button></form></div>`;
  const feed = $('.feed', main), form = $('form', main), input = $('input', form), go = $('.go', form), who = $('.pc-who', main);
  let stick = true, alive = true, rec = null, ready = false;
  const drawn = new WeakMap(), scene = $('.pc-live', main), img = $('img', scene);
  /** The live picture above the talk. */
  function see() {
    const c = pc(), show = !!(c?.online && c.allowed && pref('pcLive') && !main.querySelector('.pc-wall')), p = eye.pic?.pc === far?.pc ? eye.pic : null, late = eye.ctl && Date.now() - eye.began > 12000;
    if (show) gaze(); else blink();
    scene.hidden = !show; if (!show) return;
    img.hidden = !p; if (p && img.dataset.id !== p.id) { img.dataset.id = p.id; img.src = jpeg(p); }
    const fresh = !!p && p.got > eye.began && !eye.note; scene.classList.toggle('on', fresh);
    $('span', scene).textContent = fresh ? '' : eye.note || (late ? 'Екран не приходить. Онови Скайнет на ПК' : 'Під’єднуюсь до екрана');
    const b = $('[data-f=live]', scene); if (!b.firstChild) { b.innerHTML = icon('eye-off', 18); b.setAttribute('aria-label', 'Сховати екран'); }
  }
  feed.onscroll = () => { stick = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60; };
  const down = () => { stick = true; feed.scrollTop = feed.scrollHeight; };

  const wall = (key, title, text, buttons = '', art = 'monitor') => { ready = false; form.hidden = true; if (feed.dataset.k !== key) { feed.dataset.k = key; feed.innerHTML = `<div class="pc-wall"><div class="df-hero"><i></i><i></i>${mascot(100)}<span>${icon(art, 26, 1.8)}</span></div><h2>${title}</h2><p>${text}</p>${buttons}</div>`; } };
  function draw() {
    if (!alive) return;
    const c = pc(), off = c && !c.online;
    who.hidden = !c; $('[data-f=screen]', main).hidden = !c?.online || !c.allowed || pref('pcLive'); see();
    if (c) who.innerHTML = `<i class="${c.online ? 'on' : ''}"></i><span>${esc(c.name)}</span>${list.length > 1 ? icon('chevron-down', 15) : ''}`;
    if (!session.ready) return wall('q', 'Хвилинку', 'Перевіряю акаунт');
    if (!session.signed) return wall('out', 'Керуй ПК звідси', 'Телефон і комп’ютер знаходять одне одного через твій акаунт. Створи його або увійди.', btn('Створити акаунт або увійти', 'user-round', 'data-go="account"', true));
    if (trouble === 'server') return wall('srv', 'Потрібен акаунт у хмарі', 'Цей акаунт живе на самому комп’ютері, тож здалеку він не допоможе.', btn('Відкрити акаунт', 'user-round', 'data-go="account"', true));
    if (!list) return wall('q', 'Хвилинку', trouble ? esc(trouble) : 'Шукаю твій комп’ютер');
    if (!c) return wall(`no${trouble}`, 'ПК ще не в акаунті', trouble ? esc(trouble) : 'Увійди на комп’ютері в цей самий акаунт. Телефон спитає, чи це ти.', '');
    if (!c.allowed) return wall(`how${c.id}`, `«${esc(c.name)}» ще не дозволив`, 'Один раз увімкни керування на самому комп’ютері, коли він буде увімкнений.', btn('Як увімкнути', 'chevron-right', 'data-f="how"', true));
    if (feed.dataset.k !== 'chat') { feed.dataset.k = 'chat'; feed.innerHTML = ''; }
    ready = !off; form.hidden = false; form.classList.toggle('off', off);
    input.disabled = off; input.placeholder = off ? 'ПК вимкнений або спить' : 'Що зробити на ПК?';
    const busy = working(); go.dataset.act = busy ? 'stop' : 'send'; go.innerHTML = icon(busy ? 'square' : 'arrow-up', busy ? 17 : 20, 2.4); go.setAttribute('aria-label', busy ? 'Зупинити' : 'Надіслати'); go.disabled = off;
    const rows = far.says.length ? far.says.flatMap((s, i) => [...(s.ask ? [[`q${s.id}`, 'me-msg', `<p>${esc(s.ask)}</p>`]] : []), [`a${s.id}`, 'ai', answer(s, i === far.says.length - 1)]])
      : [['hello', 'pc-hello', `${mascot(132)}<h2>${off ? 'ПК зараз спить' : 'ПК на зв’язку'}</h2><p>${off ? 'Щойно він увімкнеться, напишеш йому звідси.' : 'Скажи, що зробити. Я покажу кожен крок.'}</p>${off ? '' : `<div>${IDEAS.map(([t, i], n) => `<button type="button" class="chip" data-f="idea" data-n="${n}">${icon(i, 16)}${t}</button>`).join('')}</div>`}`]];
    if (off && far.says.length) rows.push(['off', 'pc-off', `${icon('moon', 17)}<span>ПК не на зв’язку${c.seen ? ` з ${clock(c.seen)}` : ''}. Перевір світло, інтернет і чи відкритий Скайнет.</span>`]);
    const have = new Map([...feed.children].map((el) => [el.dataset.id, el])), first = !have.size;
    rows.forEach(([id, cls, html], i) => {
      let el = have.get(id); have.delete(id);
      if (!el) { el = document.createElement('div'); el.className = `${cls}${first ? ' old' : ''}`; el.dataset.id = id; }
      if (drawn.get(el) !== html) {
        const was = $('.pc-pic img', el); drawn.set(el, html); el.innerHTML = html;
        const img = $('.pc-pic img', el); if (was && img?.src === was.src) img.replaceWith(was); // the same picture does not blink
      }
      if (feed.children[i] !== el) feed.insertBefore(el, feed.children[i] || null);
    });
    have.forEach((el) => el.remove());
    if (first) down(); else if (stick) feed.scrollTop = feed.scrollHeight;
  }
  async function send(text) {
    if (!ready) return;
    try { await order({ do: 'task', text }); down(); return true; } catch (e) { toast(e.message); return false; }
  }
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (working()) { try { await order({ do: 'stop' }); } catch (x) { toast(x.message); } return; }
    const text = input.value.trim(); if (!text) return;
    input.value = ''; if (!await send(text)) input.value = text;
  };
  main.onclick = async (e) => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    const f = b.dataset.f, id = b.closest('[data-id]')?.dataset.id.slice(1), s = far?.says.find((x) => x.id === id);
    if (f === 'how') how();
    else if (f === 'screen' || f === 'live') { setPref('pcLive', f === 'screen'); draw(); }
    else if (f === 'big') zoom();
    else if (f === 'idea') { const n = +b.dataset.n; send(IDEAS[n][0]); }
    else if (f === 'zoom') zoom(id);
    else if (f === 'pick') { if (!working()) send(s.choice.options[+b.dataset.i]); }
    else if (f === 'yes' || f === 'no') {
      const a = s?.approval; if (!a) return;
      if (f === 'yes' && !await itsMe('Дозволити дію на ПК')) return;
      try { await order({ do: 'answer', task: s.id, call: a.id, yes: f === 'yes' }); delete s.approval; s.doing = f === 'yes' ? 'Продовжую' : 'Скасовую'; draw(); } catch (x) { toast(x.message); }
    } else if (f === 'mic') {
      if (rec) { rec.stop(); return; }
      b.classList.add('rec');
      const end = () => { rec = null; b.classList.remove('rec'); };
      rec = listen({ state() {}, done: (t) => { end(); if (t) { input.value = t; input.focus(); } }, fail: (m) => { end(); toast(m); } });
    } else if (f === 'which' && list.length > 1) sheet('Який комп’ютер?', (box, close) => {
      box.innerHTML = list.map((x) => `<button type="button" class="row pick" data-id="${esc(x.id)}">${icon(x.kind === 'laptop' ? 'laptop' : 'monitor', 20)}<span>${esc(x.name)}<small>${x.online ? 'на зв’язку' : x.allowed ? 'не на зв’язку' : 'керування вимкнене'}</small></span></button>`).join('');
      box.onclick = async (ev) => { const x = ev.target.closest('[data-id]')?.dataset.id; if (!x) return; close(); if (x !== far.pc) { blink(); eye.pic = null; await choose(x); feed.innerHTML = ''; } pulsed = 0; draw(); beat(); };
    });
  };
  const offs = [on('eye', see), on('far', draw), on('session', () => { draw(); beat(); })], slow = setInterval(() => (working() ? draw() : see()), 5000);
  if (!session.signed) { list = null; far = null; }
  draw(); beat();
  return () => { alive = false; mounted -= 1; blink(); rec?.cancel(); clearInterval(slow); offs.forEach((x) => x()); main.onclick = null; };
} };
on('session', () => { if (session.ready && !session.signed) { list = null; far = null; } });
