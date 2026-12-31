// «Скайнет»: what it remembers (as stars) and «show once».
import { $, $$, icon, esc, store, uid, toast, on, emit, clamp, plural, sheet, pad } from '../core/lib.js';
import { head, btn, mascot, choose, ask } from '../core/page.js';
import { host, api } from '../core/host.js';
import { log } from '../core/log.js';
import { appIcon } from '../core/appicon.js';
import { flows, runLocal } from './flows.js';
import { openTab } from '../core/shell.js';
import { sendToChat } from './chat.js';

/* ---------- Пам’ять: a constellation of facts ---------- */
const GROUP = [['Навчання', /есе|сесі|пар[аи]|лаб|вчит|універ|школ|екзамен/i], ['Люди', /мам|тат|друг|брат|сестр|олег|подруг/i], ['Ігри', /гр[аи]|cs|steam|катк/i], ['Звички', /./]];
const SEED = ['Есе треба здати до 24 грудня', 'Любить короткі перекази', 'Друг Олег грає з тобою в CS2', 'Лягаєш о другій ночі', 'Чай, а не кава', 'У CS2 любить вечірні катки'].map((text, i) => ({ id: i + 1, text }));
const STARTERS = [['Як мене звати', 'Мене звати '], ['Чим я займаюся', 'Я займаюся '], ['Що я слухаю', 'Люблю слухати '], ['Коли лягаю спати', 'Лягаю спати о '], ['У що граю', 'Граю в ']];
export const memory = { mount(main) {
  let facts = [], sel = null, alive = true;
  const local = () => store.get('facts', null) || SEED;
  async function load() {
    if (host.real) { try { facts = await api('/agent/memory'); } catch (e) { toast(e.message); facts = []; } } else facts = local();
    if (alive) draw();
  }
  async function change(id, text) { // text null = forget
    try {
      if (host.real) await (text === null ? api(`/agent/memory/${id}`, 'DELETE') : id ? api(`/agent/memory/${id}`, 'PUT', { text }) : api('/agent/memory', 'POST', { text }));
      else { let l = local(); if (text === null) l = l.filter((f) => f.id !== id); else if (id) l = l.map((f) => f.id === id ? { id, text } : f); else l = [...l, { id: Date.now(), text }]; store.set('facts', l); }
    } catch (e) { toast(e.message); }
    emit('facts');
  }
  function draw() {
    const groups = GROUP.map(([n]) => [n, []]);
    facts.forEach((f) => groups[GROUP.findIndex(([, re]) => re.test(f.text))][1].push(f));
    const used = groups.filter(([, l]) => l.length), pts = [], lines = [];
    used.forEach(([name, l], g) => {
      const a = g / used.length * 6.283 - 2.4, gx = 50 + Math.cos(a) * 24, gy = 50 + Math.sin(a) * 24;
      pts.push({ x: gx, y: gy, name, cls: 'hub' }); lines.push([50, 50, gx, gy]);
      l.forEach((f, i) => { const b = a + (i - (l.length - 1) / 2) * clamp(1.9 / l.length, .2, .75), r = 39 + (i % 2) * 7, x = 50 + Math.cos(b) * r, y = 50 + Math.sin(b) * r; pts.push({ x: clamp(x, 6, 94), y: clamp(y, 5, 95), name: f.text, id: f.id, cls: 'leaf' }); lines.push([gx, gy, clamp(x, 6, 94), clamp(y, 5, 95), f.id]); });
    });
    const s = facts.find((f) => f.id === sel);
    main.innerHTML = `<div class="page sky">${head('Що я знаю про тебе', 'Кожна зірка це один факт. Натисни, щоб виправити чи забути.', btn('Додати факт', 'plus', 'data-f="add"', true))}
      <div class="stars"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines.map(([a, b, c, d, id]) => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" class="${id === sel && id ? 'on' : ''}"/>`).join('')}</svg><span class="star me" style="left:50%;top:50%"><i></i><b>Ти</b></span>${pts.map((p) => p.id ? `<button type="button" class="star leaf ${p.id === sel ? 'on' : ''}" data-id="${p.id}" style="left:${p.x}%;top:${p.y}%" title="${esc(p.name)}"><i></i><b>${esc(p.name)}</b></button>` : `<span class="star hub" style="left:${p.x}%;top:${p.y}%"><i></i><b>${p.name}</b></span>`).join('')}</div>
      ${s ? `<div class="box pop"><p>${esc(s.text)}</p><div class="chips-row">${btn('Виправити', 'pencil', 'data-f="edit"', true)}${btn('Забути', 'trash-2', 'data-f="forget"')}</div></div>` : facts.length ? '' : `<p class="muted">Я ще нічого не запам’ятав. Почни з одного:</p><div class="chips-row starters">${STARTERS.map(([t], i) => `<button type="button" class="chip" data-f="start" data-i="${i}">${t}</button>`).join('')}</div>`}</div>`;
  }
  main.onclick = async (e) => {
    const id = e.target.closest('[data-id]')?.dataset.id, f = e.target.closest('[data-f]')?.dataset.f;
    if (id) { sel = +id; draw(); }
    else if (f === 'start') { const [q, begin] = STARTERS[+e.target.closest('[data-i]').dataset.i], t = await ask(q, begin, begin); if (t && t.trim() !== begin.trim()) change(0, t.slice(0, 500)); }
    else if (f === 'add') { const t = await ask('Що запам’ятати', '', 'Наприклад: п’ю чай без цукру'); if (t) change(0, t.slice(0, 500)); }
    else if (f === 'edit') { const s = facts.find((x) => x.id === sel), t = await ask('Виправити факт', s.text); if (t) change(sel, t.slice(0, 500)); }
    else if (f === 'forget') { const s = facts.find((x) => x.id === sel); sel = null; await change(s.id, null); toast('Забув', { label: 'Повернути', run: () => change(0, s.text) }); }
  };
  const off = on('facts', load); // changed here or on another device
  facts = local(); if (!host.real) draw(); load();
  return () => { alive = false; off(); main.onclick = null; };
} };

/* ---------- Покажи раз: do it once, get a scenario ---------- */
const SHOW = [['Відкрив таблицю', 'grid'], ['Скопіював суми', 'table'], ['Вставив у звіт', 'doc'], ['Зберіг', 'save']];
const example = () => `<p class="muted tag">Приклад, як це виглядає</p><div class="film demo">${SHOW.map(([n, k], i) => `<div style="--i:${i}"><i class="pic ${k}">${'<em></em>'.repeat({ grid: 6, table: 20, doc: 4, save: 2 }[k])}<b></b></i><span>${n}</span></div>`).join('')}</div><div class="learned"><div><h2>Звіт за тиждень</h2><p>Я зрозумів так: беру суми з таблиці, вставляю у звіт і зберігаю.</p><div class="chips-row"><button type="button" data-r="start">Показати свій порядок</button></div></div>${mascot(150)}</div>`;
const LIMIT = 15 * 60e3; // the core stops by itself after this long
export const showonce = { mount(main) {
  let pc = { supported: false, active: false, since: 0, steps: [] }, poll = 0, alive = true, busy = false, shown = 0;
  const since = () => store.get('rec', 0), done = () => store.get('rec-done', null);
  // what was done inside SkyNet, plus what the core saw on the computer: programs and shortcuts
  const steps = () => (since() ? [...log.all().filter((e) => e.at >= since() && e.act), ...pc.steps.map((x) => ({ at: x.at * 1000, end: x.end ? x.end * 1000 : undefined, icon: { type: 'text', secret: 'lock', keys: 'keyboard', click: 'mouse-pointer-click', drag: 'mouse-pointer-click' }[x.kind] || 'app-window', text: x.text, act: { kind: x.kind, value: x.value, ...(x.kind === 'type' || x.kind === 'keys' ? { app: x.app, hold: x.hold, times: x.times } : {}) }, app: x.kind === 'app' ? x.value : '' }))].sort((a, b) => a.at - b.at) : []);
  const passed = () => { const s = Math.max(0, Math.floor((Date.now() - since()) / 1000)); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
  const card = (e, i, more = '') => `<li style="--i:${i}" class="${i >= shown ? 'fresh' : ''}"><i>${e.app ? appIcon(e.app, 'app-window', 30) : icon(e.icon || 'check', 24)}</i><span><small>Крок ${i + 1}</small>${esc(e.text)}</span>${more}</li>`;
  const privacy = () => `<p class="muted">${!host.real ? 'У браузері записуються лише дії всередині SkyNet. Програми й клавіші записує додаток на Windows.' : 'Записую програми, кліки, паузи, набраний текст і клавіші. Поля паролів пропускаю. Якщо пароль десь видно літерами, прибери цей крок перед збереженням.'}</p>`;
  function draw() {
    const rec = since(), review = done(), l = rec ? steps() : review || [];
    let body;
    if (rec) body = `<div class="rec-live box"><i class="rec-dot"></i><b class="rec-time">${passed()}</b><p>Іде запис. Роби все як зазвичай, потім повернись і натисни «Стоп».</p><button type="button" class="btn rec-stop" data-r="stop">${icon('square', 20)}<span>Стоп</span></button><button type="button" class="btn" data-r="cancel">${icon('x', 18)}<span>Скасувати</span></button></div>
      <ol class="rec-steps">${l.map((e, i) => card(e, i)).join('') || '<li class="wait"><i></i><span>Чекаю на перший крок: відкрий будь-яку програму</span></li>'}</ol>`;
    else if (review) body = review.length ? `<h2>Ось що я побачив</h2><ol class="rec-steps">${review.map((e, i) => card(e, i, `<button type="button" class="round" data-del="${i}" aria-label="Прибрати крок">${icon('x', 16)}</button>`)).join('')}</ol><div class="chips-row">${btn('Зберегти сценарій', 'check', 'data-r="save"', true)}${btn('Записати ще раз', 'circle-dot', 'data-r="start"')}${btn('Викинути', 'trash-2', 'data-r="cancel"')}</div>`
      : `<div class="box"><h3>Нічого не записалося</h3><p class="muted">Запис бачить нові програми, кліки, текст, клавіші й дії в SkyNet. Спробуй ще раз і, наприклад, відкрий браузер.</p><div class="chips-row">${btn('Записати ще раз', 'circle-dot', 'data-r="start"', true)}${btn('Закрити', 'x', 'data-r="cancel"')}</div></div>`;
    else body = `<div class="rec-idle"><button type="button" class="rec-go" data-r="start">${icon('circle-dot', 40)}<span>Почати запис</span></button></div>${example()}`;
    main.innerHTML = `<div class="page sky once">${head('Покажи раз, далі я сам', 'Натисни запис, зроби все як зазвичай, натисни «Стоп», і це стане сценарієм.')}${body}${privacy()}</div>`;
    shown = l.length;
  }
  async function finish() {
    clearTimeout(poll);
    if (host.real) await api('/system/record/stop', 'POST').then((x) => { if (x.steps.length) pc.steps = x.steps; }).catch(() => {});
    store.set('rec-done', steps().map(({ at, end, icon: i, text, act, app }) => ({ at, end, icon: i, text, act, app })));
    store.set('rec', 0); pc.steps = []; shown = 0;
    emit('shape', { icon: 'check', label: 'Запис зупинено' });
    if (alive) draw();
  }
  async function tick() {
    clearTimeout(poll);
    if (!alive || !since()) return;
    if (Date.now() - since() > LIMIT) return finish();
    let grew = false;
    if (host.real) {
      try {
        const next = await api('/system/record');
        if (next.steps.length !== pc.steps.length || next.steps.at(-1)?.text !== pc.steps.at(-1)?.text) grew = true; // also when the text being typed got longer
        if (next.active || next.steps.length) pc = next;
        else if (Date.now() - since() > 4000) return finish(); // the core restarted or stopped: don't count forever
      } catch { /* the next tick asks again */ }
    }
    if (!alive || !since()) return;
    if (grew && !document.querySelector('dialog[open]')) draw(); else { const t = $('.rec-time', main); if (t) t.textContent = passed(); }
    poll = setTimeout(tick, 1000);
  }
  async function save() {
    const l = done() || []; if (!l.length) return;
    const name = await ask('Як назвати сценарій', 'Мій порядок'); if (!name) return;
    const acts = l.flatMap((x, i) => { // the pauses are repeated too, and a program needs a moment before keys reach it
      const { kind, value, app, hold, times } = x.act;
      const one = kind === 'secret' ? { type: 'confirm', params: { question: 'Введи пароль сам і натисни «Так»' } }
        : { type: `act:${kind}`, name: hold || times ? x.text.slice(0, 40) : '', params: { ...(value === undefined ? {} : { value }), ...(app ? { app } : {}), ...(hold ? { hold } : {}), ...(times ? { times } : {}) } };
      const gap = i ? Math.round(Math.min(60, Math.max(0, x.at - (l[i - 1].end || l[i - 1].at)) / 1000) * 10) / 10 : 0;
      const wait = l[i - 1]?.act.kind === 'app' ? Math.max(3, gap) : gap >= 0.6 ? gap : 0;
      return wait ? [{ type: 'wait', params: { seconds: wait } }, one] : [one];
    });
    const nodes = [{ id: 'n0', type: 'start', name: '', x: 40, y: 120, params: {} }, ...acts.map((x, i) => ({ id: `n${i + 1}`, name: '', x: 40 + 250 * (i + 1), y: 120 + (i % 2) * 90, ...x }))];
    const made = { id: `new${uid()}`, name, nodes, edges: nodes.slice(1).map((n, i) => ({ id: uid(), from: nodes[i].id, port: nodes[i].type === 'confirm' ? 'yes' : 'out', to: n.id })), triggers: { phrases: [name.toLowerCase()] } };
    if (host.real) { // the recording is kept until the core has really taken it
      try { await api('/scenarios', 'POST', made); } catch (e) { toast(e.message); return; }
      emit('scenarios');
    } else flows.save([made, ...flows.all()]);
    store.set('rec-done', null); log.add('clapperboard', `Навчив сценарію «${name}»`); openTab('flows'); toast('Готово. Ось твій сценарій');
  }
  main.onclick = async (e) => {
    const del = e.target.closest('[data-del]');
    if (del) { store.set('rec-done', done().filter((_, i) => i !== +del.dataset.del)); shown = 99; return draw(); }
    const r = e.target.closest('[data-r]')?.dataset.r; if (!r || busy) return;
    busy = true;
    try {
      if (r === 'start') {
        pc = { ...pc, steps: [] };
        if (host.real) { try { pc = await api('/system/record/start', 'POST'); } catch (err) { toast(err.message); return; } }
        store.set('rec-done', null); store.set('rec', Date.now()); shown = 0;
        emit('shape', { icon: 'circle-dot', label: 'Іде запис' });
        draw(); tick();
      } else if (r === 'stop') await finish();
      else if (r === 'save') await save();
      else if (r === 'cancel') {
        clearTimeout(poll); store.set('rec', 0); store.set('rec-done', null); pc.steps = [];
        if (host.real) await api('/system/record/stop', 'POST').catch(() => {});
        draw();
      }
    } finally { busy = false; }
  };
  draw(); tick();
  const off = on('log', () => since() && draw());
  return () => { alive = false; clearTimeout(poll); off(); main.onclick = null; };
} };
