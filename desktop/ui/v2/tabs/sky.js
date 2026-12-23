// «Скайнет»: what it remembers (as stars) and «show once».
import { $, $$, icon, esc, store, uid, toast, on, emit, clamp, plural, sheet } from '../core/lib.js';
import { head, btn, mascot, choose, ask, fmtTime } from '../core/page.js';
import { host, api } from '../core/host.js';
import { log } from '../core/log.js';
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
export const showonce = { mount(main) {
  let pc = { supported: false, active: false, since: 0, steps: [] }, poll = 0, alive = true, busy = false;
  const since = () => store.get('rec', 0);
  // what was done inside SkyNet, plus what the core saw on the computer: programs and shortcuts
  const steps = () => (since() ? [...log.all().filter((e) => e.at >= since() && e.act), ...pc.steps.map((x) => ({ at: x.at * 1000, icon: x.kind === 'keys' ? 'keyboard' : 'app-window', text: x.text, act: { kind: x.kind, value: x.value }, app: x.kind === 'app' ? x.value : '' }))].sort((a, b) => a.at - b.at) : []);
  function draw() {
    const rec = since(), l = steps();
    main.innerHTML = `<div class="page sky once">${head('Покажи раз, далі я сам', 'Натисни «Почати запис», зроби все як зазвичай, повернись сюди, і я зроблю з цього сценарій.', rec ? btn('Готово, збережи', 'check', 'data-r="save"', true) + btn('Скасувати', 'x', 'data-r="cancel"') : btn('Почати запис', 'circle-dot', 'data-r="start"', true))}
      ${rec ? `<p class="recording"><i></i>Записую з ${fmtTime(rec)}. Кроків: ${l.length}</p>` : ''}
      ${rec ? `<div class="film">${l.map((e, i) => `<div style="--i:${i}"><i>${e.app ? appIcon(e.app, 'app-window', 34) : icon(e.icon, 30)}</i><span>${i + 1}. ${esc(e.text)}</span></div>`).join('') || `<div class="ghost"><i>${icon('play', 28)}</i><span>Поки нічого. Відкрий програму або натисни Ctrl+щось</span></div>`}</div>` : example()}
      <p class="muted">${!host.real ? 'У браузері записуються лише дії всередині SkyNet. Програми й клавіші записує додаток на Windows.' : pc.supported ? 'Записую, які програми ти відкриваєш, поєднання з Ctrl, Alt, Win і дії в SkyNet. Звичайний набір тексту і кліки не читаю, тому паролі сюди не потраплять.' : 'На цьому комп’ютері записуються лише дії всередині SkyNet.'}</p></div>`;
  }
  async function tick() {
    if (!host.real || !alive) return;
    try {
      const next = await api('/system/record'), changed = next.steps.length !== pc.steps.length || next.supported !== pc.supported;
      // the core stopped by itself (15 minutes) or restarted: keep what was already seen
      pc = next.active || next.steps.length ? next : { ...next, steps: pc.steps };
      if (changed && !document.querySelector('dialog[open]')) draw();
    } catch { /* the next tick asks again */ }
    if (alive && since()) poll = setTimeout(tick, 1000);
  }
  main.onclick = async (e) => {
    const r = e.target.closest('[data-r]')?.dataset.r; if (!r || busy) return;
    busy = true;
    try {
      if (r === 'start') {
        pc = { ...pc, steps: [] };
        if (host.real) await api('/system/record/start', 'POST').then((x) => { pc = x; }).catch((err) => toast(err.message));
        store.set('rec', Date.now()); toast('Записую. Роби все як зазвичай'); clearTimeout(poll); tick();
      } else if (r === 'cancel') { store.set('rec', 0); if (host.real) await api('/system/record/stop', 'POST').catch(() => {}); pc.steps = []; }
      else {
        if (host.real) await api('/system/record').then((x) => { if (x.steps.length) pc = x; }).catch(() => {});
        const l = steps(); if (!l.length) return toast('Ще нічого записувати');
        const name = await ask('Як назвати сценарій', 'Мій порядок'); if (!name) return;
        const acts = l.flatMap((x, i) => { // a program needs a moment before keys reach it
          const one = { type: `act:${x.act.kind}`, params: x.act.value === undefined ? {} : { value: x.act.value } };
          return x.act.kind === 'keys' && l[i - 1]?.act.kind === 'app' ? [{ type: 'wait', params: { seconds: 3 } }, one] : [one];
        });
        const nodes = [{ id: 'n0', type: 'start', name: '', x: 40, y: 120, params: {} }, ...acts.map((x, i) => ({ id: `n${i + 1}`, name: '', x: 40 + 250 * (i + 1), y: 120 + (i % 2) * 90, ...x }))];
        flows.save([{ id: `new${uid()}`, name, nodes, edges: nodes.slice(1).map((n, i) => ({ id: uid(), from: nodes[i].id, port: 'out', to: n.id })), triggers: { phrases: [name.toLowerCase()] } }, ...flows.all()]);
        if (host.real) await api('/system/record/stop', 'POST').catch(() => {});
        store.set('rec', 0); pc.steps = []; log.add('clapperboard', `Навчив сценарію «${name}»`); openTab('flows'); toast('Готово. Ось твій сценарій'); return;
      }
      draw();
    } finally { busy = false; }
  };
  draw(); tick();
  const off = on('log', draw);
  return () => { alive = false; clearTimeout(poll); off(); main.onclick = null; };
} };
