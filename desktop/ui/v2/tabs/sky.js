// «Скайнет»: what it remembers (as stars), «show once», and a lens over any text.
import { $, $$, icon, esc, store, uid, toast, on, clamp, plural, sheet } from '../core/lib.js';
import { head, btn, mascot, choose, ask, fmtTime } from '../core/page.js';
import { host, api } from '../core/host.js';
import { log } from '../core/log.js';
import { flows, runLocal } from './flows.js';
import { openTab } from '../core/shell.js';
import { sendToChat } from './chat.js';

/* ---------- Пам’ять: a constellation of facts ---------- */
const GROUP = [['Навчання', /есе|сесі|пар[аи]|лаб|вчит|універ|школ|екзамен/i], ['Люди', /мам|тат|друг|брат|сестр|олег|подруг/i], ['Ігри', /гр[аи]|cs|steam|катк/i], ['Звички', /./]];
const SEED = ['Есе треба здати до 24 грудня', 'Любить короткі перекази', 'Друг Олег грає з тобою в CS2', 'Лягаєш о другій ночі', 'Чай, а не кава', 'У CS2 любить вечірні катки'].map((text, i) => ({ id: i + 1, text }));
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
    load();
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
      ${s ? `<div class="box pop"><p>${esc(s.text)}</p><div class="chips-row">${btn('Виправити', 'pencil', 'data-f="edit"', true)}${btn('Забути', 'trash-2', 'data-f="forget"')}</div></div>` : facts.length ? '' : '<p class="muted">Я ще нічого не запам’ятав.</p>'}</div>`;
  }
  main.onclick = async (e) => {
    const id = e.target.closest('[data-id]')?.dataset.id, f = e.target.closest('[data-f]')?.dataset.f;
    if (id) { sel = +id; draw(); }
    else if (f === 'add') { const t = await ask('Що запам’ятати', '', 'Наприклад: п’ю чай без цукру'); if (t) change(0, t.slice(0, 500)); }
    else if (f === 'edit') { const s = facts.find((x) => x.id === sel), t = await ask('Виправити факт', s.text); if (t) change(sel, t.slice(0, 500)); }
    else if (f === 'forget') { const s = facts.find((x) => x.id === sel); sel = null; await change(s.id, null); toast('Забув', { label: 'Повернути', run: () => change(0, s.text) }); }
  };
  facts = local(); if (!host.real) draw(); load();
  return () => { alive = false; main.onclick = null; };
} };

/* ---------- Покажи раз: do it once, get a scenario ---------- */
export const showonce = { mount(main) {
  const since = () => store.get('rec', 0);
  const steps = () => log.all().filter((e) => since() && e.at >= since() && e.act);
  function draw() {
    const rec = since(), l = rec ? steps() : [];
    main.innerHTML = `<div class="page sky once">${head('Покажи раз, далі я сам', 'Натисни «Почати запис», зроби все як зазвичай у SkyNet (музика, гучність, програми, таймер, фон), і я зроблю з цього сценарій.', rec ? btn('Готово, збережи', 'check', 'data-r="save"', true) + btn('Скасувати', 'x', 'data-r="cancel"') : btn('Почати запис', 'circle-dot', 'data-r="start"', true))}
      ${rec ? `<p class="recording"><i></i>Записую з ${fmtTime(rec)}</p>` : ''}
      <div class="film">${l.map((e, i) => `<div><i>${icon(e.icon, 30)}</i><span>${i + 1}. ${esc(e.text)}</span></div>`).join('') || `<div class="ghost"><i>${icon('play', 28)}</i><span>${rec ? 'Поки нічого. Піди на Головну й зроби перший крок' : 'Тут з’являться кадри твоїх дій'}</span></div>`}</div>
      ${rec ? `<div class="chips-row">${btn('На Головну', 'house', 'data-go="home"')}${btn('До програм', 'app-window', 'data-go="apps"')}</div>` : mascot(150)}
      <p class="muted">Паролі й коди я не записую. Запис дій в інших програмах поки не працює.</p></div>`;
  }
  main.onclick = async (e) => {
    const r = e.target.closest('[data-r]')?.dataset.r; if (!r) return;
    if (r === 'start') store.set('rec', Date.now());
    else if (r === 'cancel') store.set('rec', 0);
    else {
      const l = steps(); if (!l.length) return toast('Ще нічого записувати');
      const name = await ask('Як назвати сценарій', 'Мій порядок'); if (!name) return;
      const nodes = [{ id: 'n0', type: 'start', name: '', x: 40, y: 120, params: {} }, ...l.map((x, i) => ({ id: `n${i + 1}`, type: `act:${x.act.kind}`, name: '', x: 40 + 250 * (i + 1), y: 120 + (i % 2) * 90, params: x.act.value === undefined ? {} : { value: x.act.value } }))];
      flows.save([{ id: `new${uid()}`, name, nodes, edges: nodes.slice(1).map((n, i) => ({ id: uid(), from: nodes[i].id, port: 'out', to: n.id })), triggers: { phrases: [name.toLowerCase()] } }, ...flows.all()]);
      store.set('rec', 0); log.add('clapperboard', `Навчив сценарію «${name}»`); openTab('flows'); toast('Готово. Ось твій сценарій'); return;
    }
    draw();
  };
  draw();
  const off = on('log', draw);
  return () => { off(); main.onclick = null; };
} };

/* ---------- Лінза: hold it over text ---------- */
const ARTICLE = [['Why quiet keyboards became a trend', 'Чому тихі клавіатури стали трендом'], ['The secret is not in the keys themselves.', 'Секрет не в самих клавішах.'], ['It sits under them, in the foam that absorbs the sound.', 'Він під ними, в піні, яка гасить звук.'], ['People type at night and nobody wakes up.', 'Люди друкують уночі, і ніхто не прокидається.'], ['Good switches cost less than a pair of sneakers.', 'Хороші перемикачі коштують менше за кросівки.']];
export const lens = { mount(main) {
  let at = 0;
  main.innerHTML = `<div class="page sky lenspage">${head('Лінза', 'Наведи лінзу на рядок і дивись переклад. Тягни пальцем або мишкою.')}<div class="paper-doc">${ARTICLE.map(([en], i) => `<p data-l="${i}" tabindex="0">${en}</p>`).join('')}<div class="glass" aria-live="polite"><span></span></div></div>
    <div class="chips-row center">${btn('Пояснити', 'sparkles', 'data-z="explain"')}${btn('Запам’ятати', 'star', 'data-z="keep"')}${btn('Свій текст', 'pencil', 'data-z="own"')}</div><p class="muted">Це приклад сторінки. Читати будь-яке вікно на екрані вміє додаток через «Зону агента», вона є в старому інтерфейсі.</p></div>`;
  const doc = $('.paper-doc', main), glass = $('.glass', main);
  const put = (i) => { at = i; const p = $(`[data-l="${i}"]`, doc); glass.style.top = `${p.offsetTop + p.offsetHeight / 2}px`; $('span', glass).textContent = ARTICLE[i]?.[1] || ''; $$('p', doc).forEach((x) => x.classList.toggle('on', x === p)); };
  const move = (e) => { const r = doc.getBoundingClientRect(); glass.style.left = `${clamp(e.clientX - r.left, 40, r.width - 40)}px`; const p = $$('p', doc).find((x) => { const b = x.getBoundingClientRect(); return e.clientY >= b.top && e.clientY <= b.bottom; }); if (p) put(+p.dataset.l); };
  doc.onpointerdown = (e) => { doc.setPointerCapture(e.pointerId); move(e); doc.onpointermove = move; };
  doc.onpointerup = doc.onpointercancel = () => { doc.onpointermove = null; };
  doc.onkeydown = (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = clamp(at + (e.key === 'ArrowDown' ? 1 : -1), 0, $$('p', doc).length - 1); put(n); $(`[data-l="${n}"]`, doc).focus(); } };
  doc.addEventListener('focusin', (e) => { if (e.target.dataset.l) put(+e.target.dataset.l); });
  main.onclick = async (e) => {
    const z = e.target.closest('[data-z]')?.dataset.z; if (!z) return;
    const line = $(`[data-l="${at}"]`, doc).textContent;
    if (z === 'explain') sendToChat(`Поясни простими словами: «${line}»`);
    else if (z === 'keep') { if (host.real) await api('/agent/memory', 'POST', { text: line }).catch((err) => toast(err.message)); else store.set('facts', [...(store.get('facts', null) || SEED), { id: Date.now(), text: line }]); toast('Запам’ятав'); }
    else { const t = await ask('Встав свій текст', '', 'Текст англійською', 'Показати'); if (t) sendToChat(`Переклади українською: ${t}`); }
  };
  setTimeout(() => put(0), 50);
  return () => { main.onclick = null; };
} };
