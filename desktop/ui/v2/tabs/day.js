// «Мій день»: morning as a mountain ridge, the day's history, the week as story cards, «Я вдома» sets.
import { $, $$, icon, esc, store, uid, toast, on, dayKey, pad, plural, sheet, clamp } from '../core/lib.js';
import { head, btn, mascot, choose, ask, fmtTime } from '../core/page.js';
import { tasks } from '../core/tasks.js';
import { weather } from '../core/weather.js';
import { log } from '../core/log.js';
import { run, speak, KINDS } from '../core/actions.js';
import { apps } from '../core/apps.js';
import { SCENES } from '../core/scene.js';
import { levels } from '../core/sound.js';
import { host, api } from '../core/host.js';
import { openTab, say } from '../core/shell.js';

/* ---------- Ранок ---------- */
export const morning = { mount(main) {
  const draw = () => {
    const list = tasks.of(dayKey()), open = list.filter((t) => !t.done), timed = list.filter((t) => t.time);
    const h = new Date().getHours(), hello = h < 5 ? 'Доброї ночі' : h < 11 ? 'Доброго ранку' : h < 18 ? 'Доброго дня' : 'Доброго вечора';
    const w = weather.now, wx = w.sample ? '' : `${w.t}° за вікном. ${w.t < 0 ? 'Вдягни теплу куртку.' : w.icon === 'cloud-rain' ? 'Візьми парасолю.' : ''}`;
    const text = `${open.length ? `${open.length} ${plural(open.length, 'справа', 'справи', 'справ')} на сьогодні${open.find((t) => t.time) ? `, найближча о ${open.find((t) => t.time).time}` : ''}.` : 'Справ на сьогодні немає.'} ${wx}`;
    const X = (hh) => 40 + (hh - 6) / 18 * 920, hour = (t) => clamp(+t.slice(0, 2) + t.slice(3) / 60, 6, 24);
    const Y = (hh) => 250 - (Math.sin((hh - 6) / 18 * Math.PI) * 90 + Math.sin(hh * 1.9) * 24 + Math.sin(hh * 4.3) * 7);
    let d = ''; for (let i = 6; i <= 24; i += .25) d += `${i === 6 ? 'M' : 'L'}${X(i).toFixed(1)},${Y(i).toFixed(1)}`;
    const now = clamp(h + new Date().getMinutes() / 60, 6, 24);
    main.innerHTML = `<div class="page day">${head(hello, esc(text), btn('Розкажи вголос', 'volume-2', 'data-d="tell"', true))}
      <div class="ridge"><div class="inner"><svg viewBox="0 0 1000 340" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="rg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--p)" stop-opacity=".35"/><stop offset="1" stop-color="var(--p)" stop-opacity="0"/></linearGradient></defs><path d="${d}L960,340L40,340Z" fill="url(#rg)"/><path d="${d}" fill="none" stroke="var(--p)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
      <i class="sun" style="left:${X(now) / 10}%;top:${Y(now) / 3.4}%"></i>
      ${timed.map((t, i) => `<button type="button" class="peak ${t.done ? 'done' : ''}" data-id="${esc(t.id)}" style="left:${X(hour(t.time)) / 10}%;top:${Y(hour(t.time)) / 3.4}%;--up:${[26, 82, 138][i % 3]}px"><small>${t.time}</small>${esc(t.title)}</button>`).join('')}
      ${[6, 9, 12, 15, 18, 21, 24].map((n) => `<span class="hour" style="left:${X(n) / 10}%">${pad(n)}</span>`).join('')}</div></div>
      <form class="quick"><input class="field" placeholder="18:30 Нова справа" aria-label="Нова справа"><button class="btn">${icon('plus', 17)}Додати</button></form>
      ${list.filter((t) => !t.time).length ? `<div class="chips-row">${list.filter((t) => !t.time).map((t) => `<button type="button" class="chip" data-id="${esc(t.id)}" aria-pressed="${t.done}">${esc(t.title)}</button>`).join('')}</div>` : ''}</div>`;
    main.dataset.tell = `${hello}. ${text}`;
    const r = $('.ridge', main); r.scrollLeft = r.scrollWidth * X(now) / 1000 - r.clientWidth * .6; // on a phone, open at «now»
  };
  main.onclick = (e) => {
    if (e.target.closest('[data-d=tell]')) speak(main.dataset.tell);
    const p = e.target.closest('[data-id]'); if (p) { const t = tasks.of(dayKey()).find((x) => x.id === p.dataset.id); tasks.done(t.id, !t.done); if (!t.done) log.add('check', `Зроблено: ${t.title}`); draw(); }
  };
  main.onsubmit = (e) => { e.preventDefault(); const v = $('.quick input', main).value.trim(), m = v.match(/^(\d{1,2})[:.](\d{2})\s+(.+)/); if (!v) return; if (m && m[1] < 24 && m[2] < 60) tasks.add(m[3], `${pad(m[1])}:${m[2]}`); else tasks.add(v); draw(); };
  draw();
  const offs = [on('tasks', draw), on('weather', draw)];
  return () => { offs.forEach((f) => f()); main.onclick = main.onsubmit = null; delete main.dataset.tell; };
} };

/* ---------- Історія дня ---------- */
export const history = { mount(main) {
  let picked = null, journal = [];
  const draw = () => {
    const mine = log.all().filter((e) => dayKey(new Date(e.at)) === dayKey());
    const items = [...mine, ...journal].sort((a, b) => a.at - b.at);
    const cur = items.find((e) => e.id === picked) || items.at(-1);
    main.innerHTML = `<div class="page day">${head('Історія дня', 'Усе, що ти і Скайнет зробили сьогодні. Крути стрічку внизу.', items.length ? btn('Очистити', 'trash-2', 'data-d="clear"') : '')}
      ${cur ? `<div class="moment box"><i>${icon(cur.icon, 44)}</i><h2>${esc(cur.text)}</h2><p class="muted">${fmtTime(cur.at)}</p><div class="chips-row">${cur.act ? btn('Повторити', 'repeat', 'data-d="again"', true) : ''}${cur.undo ? btn('Повернути як було', 'rotate-ccw', 'data-d="undo"', true) : ''}${cur.local !== false ? btn('Прибрати запис', 'x', 'data-d="del"') : ''}</div></div>
      <div class="reel">${items.map((e) => `<button type="button" data-id="${e.id}" aria-pressed="${e.id === cur.id}"><small>${fmtTime(e.at)}</small>${icon(e.icon, 20)}<span>${esc(e.text)}</span></button>`).join('')}</div>`
    : `<div class="empty-state">${mascot(170)}<p>Сьогодні ще нічого не було. Напиши щось на Головній, і воно з’явиться тут.</p>${btn('На Головну', 'house', 'data-go="home"', true)}</div>`}</div>`;
    main.cur = cur;
    const reel = $('.reel', main), on_ = reel && $('[aria-pressed=true]', reel);
    if (on_) reel.scrollLeft = on_.offsetLeft - reel.clientWidth / 2 + on_.offsetWidth / 2;
  };
  main.onclick = async (e) => {
    const id = e.target.closest('.reel [data-id]')?.dataset.id;
    if (id) { picked = id; return draw(); }
    const d = e.target.closest('[data-d]')?.dataset.d, c = main.cur; if (!d) return;
    if (d === 'again') { run(c.act); picked = null; draw(); }
    else if (d === 'del') { log.remove(c.id); picked = null; draw(); }
    else if (d === 'clear') { const old = [...log.all()]; log.clear(); draw(); toast('Історію очищено', { label: 'Повернути', run: () => { old.forEach((x) => log.add(x.icon, x.text, x)); draw(); } }); }
    else if (d === 'undo') { try { await api(`/agent/journal/undo/${c.undo}`, 'POST'); toast('Повернув'); c.undo = null; draw(); } catch (err) { toast(err.message); } }
  };
  draw();
  if (host.real) api('/agent/journal?limit=100').then((l) => { journal = l.map((r, i) => ({ id: `j${i}`, at: new Date(r.at.replace?.(' ', 'T') || r.at * 1000).getTime(), icon: r.outcome === 'ok' ? 'sparkles' : 'x', text: r.summary || r.tool, undo: r.undo, local: false })).filter((x) => dayKey(new Date(x.at)) === dayKey()); draw(); }).catch(() => {});
  return () => { main.onclick = null; delete main.cur; };
} };

/* ---------- Твій тиждень ---------- */
export const week = { mount(main) {
  const since = Date.now() - 7 * 864e5, all = log.all().filter((e) => e.at > since);
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(Date.now() - (6 - i) * 864e5); return { n: d.toLocaleDateString('uk', { weekday: 'short' }), c: all.filter((e) => dayKey(new Date(e.at)) === dayKey(d)).length }; });
  const late = all.reduce((m, e) => { const d = new Date(e.at), v = (d.getHours() + 18) % 24 * 60 + d.getMinutes(); return !m || v > m.v ? { v, d } : m; }, null);
  const top = Object.entries(all.filter((e) => e.act?.kind === 'app').reduce((m, e) => { m[e.text.replace(/^.*Відкрив /, '')] = (m[e.text.replace(/^.*Відкрив /, '')] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1])[0];
  const max = Math.max(1, ...days.map((d) => d.c));
  const cards = [
    { k: 'late', small: 'Найпізніше', big: late ? fmtTime(late.d) : '—', text: late ? 'Тоді ти ще щось робив зі мною.' : 'Ще нічого не назбиралося.' },
    { k: 'main', small: 'Скайнет і ти за сім днів', big: String(all.length), text: plural(all.length, 'справа', 'справи', 'справ'), bars: true },
    { k: 'top', small: top ? `${top[1]} ${plural(top[1], 'раз', 'рази', 'разів')}` : 'Програма тижня', big: top ? top[0] : '—', text: top ? 'Твоя програма тижня.' : 'Відкрий щось із Головної, і вона з’явиться.' },
  ];
  main.innerHTML = `<div class="page day week">${head('Твій тиждень', 'Три картки про те, як минув тиждень. Натисни на картку, щоб підняти її вперед.', btn('Зробити картинку', 'image', 'data-d="png"', true))}<div class="stories">${cards.map((c) => `<button type="button" class="story ${c.k}" data-k="${c.k}"><small>${c.small}</small><b class="${c.big.length > 6 ? 'long' : ''}">${esc(c.big)}</b><span>${c.text}</span>${c.bars ? `<div class="bars">${days.map((d) => `<i style="--h:${d.c / max * 100}%" title="${d.c}"><em>${d.n}</em></i>`).join('')}</div>` : ''}${c.k === 'main' ? mascot(96) : ''}</button>`).join('')}</div></div>`;
  let front = 'main';
  main.onclick = (e) => {
    const s = e.target.closest('.story'); if (s) { front = s.dataset.k; $$('.story', main).forEach((x) => x.classList.toggle('front', x === s)); }
    if (e.target.closest('[data-d=png]')) {
      const c = cards.find((x) => x.k === front), cv = document.createElement('canvas'); cv.width = 720; cv.height = 1280;
      const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 1280), css = getComputedStyle(document.documentElement);
      gr.addColorStop(0, css.getPropertyValue('--p1')); gr.addColorStop(1, css.getPropertyValue('--p2')); g.fillStyle = gr; g.fillRect(0, 0, 720, 1280);
      g.fillStyle = '#1c1510'; g.font = '600 40px Onest'; g.fillText(c.small, 60, 170, 600); g.font = `800 ${c.big.length > 6 ? 120 : 250}px Onest`; g.fillText(c.big, 60, 470, 600); g.font = '600 40px Onest'; g.fillText(c.text, 60, 560, 600);
      days.forEach((d, i) => { const h = d.c / max * 320 + 12; g.fillRect(64 + i * 88, 1000 - h, 56, h); g.font = '500 28px Onest'; g.fillText(d.n, 76 + i * 88, 1045); });
      g.font = '700 36px Onest'; g.fillText('SkyNet', 60, 1200);
      sheet('Твоя картка', (b) => { const url = cv.toDataURL('image/png'); b.innerHTML = `<img class="png" src="${url}" alt="Картка тижня">${host.real ? `<a class="btn main" download="skynet-tyzhden.png" href="${url}">Зберегти</a>` : '<p class="muted">Притисни картинку пальцем або правою кнопкою, щоб зберегти</p>'}`; });
    }
  };
  $('.story.main', main).classList.add('front');
  return () => { main.onclick = null; };
} };

/* ---------- Я вдома ---------- */
const act = (kind, value) => ({ id: uid(), kind, value, on: true });
const defaults = () => [
  { id: 'home', name: 'Прийшов додому', icon: 'house', acts: [act('music'), act('volume', 35), act('warmth', 30), act('plan')], when: { phrase: true, boot: false, at: '' } },
  { id: 'study', name: 'Сідаю вчитися', icon: 'book-open', acts: [act('quiet', 45), act('timer', 45), act('volume', 15), act('scene', 'lis')], when: { at: '' } },
  { id: 'game', name: 'Граю', icon: 'gamepad-2', acts: [act('volume', 70), act('warmth', 0), act('quiet', 90)], when: { at: '' } },
  { id: 'sleep', name: 'Іду спати', icon: 'moon', acts: [act('music', 'pause'), act('warmth', 70), act('volume', 10), act('scene', 'nich')], when: { at: '' } },
];
export const sets = {
  all: () => store.get('sets', null) || defaults(),
  save: (l) => store.set('sets', l),
  run(s) { const on_ = s.acts.filter((a) => a.on); on_.forEach((a, i) => setTimeout(() => run(a, s.name), i * 450)); say({ icon: s.icon, text: `${s.name}: роблю ${on_.length} ${plural(on_.length, 'дію', 'дії', 'дій')}` }); },
};
setInterval(() => { // «за часом»: once a day at the chosen minute
  const d = new Date(), hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  for (const s of sets.all()) if (s.when?.at === hm && store.get(`ran.${s.id}`, '') !== dayKey()) { store.set(`ran.${s.id}`, dayKey()); sets.run(s); }
}, 15e3);

export const athome = { mount(main) {
  let list = sets.all(), at = list[0]?.id, dragged = false;
  const cur = () => list.find((s) => s.id === at) || list[0];
  const save = () => sets.save(list);
  const value = (a) => {
    const k = KINDS[a.kind], q = k.ask;
    if (a.kind === 'music') return `<select class="field" data-v="${a.id}" aria-label="Що з музикою"><option value="play">увімкнути</option><option value="pause" ${a.value === 'pause' ? 'selected' : ''}>пауза</option></select>`;
    if (!q) return '';
    if (q.type === 'range') return `<input type="range" min="0" max="100" value="${a.value}" data-v="${a.id}" style="--v:${a.value}%" aria-label="${k.name}"><output>${a.value}</output>`;
    if (q.type === 'app') return `<select class="field" data-v="${a.id}" aria-label="Програма">${apps.all().map((x) => `<option value="${x.id}" ${x.id === a.value ? 'selected' : ''}>${esc(x.n)}</option>`).join('')}</select>`;
    if (q.type === 'scene') return `<select class="field" data-v="${a.id}" aria-label="Фон">${Object.entries(SCENES).map(([i, s]) => `<option value="${i}" ${i === a.value ? 'selected' : ''}>${s[0]}</option>`).join('')}</select>`;
    return `<input class="field" data-v="${a.id}" value="${esc(a.value)}" ${q.type === 'number' ? 'type="number" min="0" max="600"' : ''} aria-label="${q.hint}" title="${q.hint}">`;
  };
  function draw() {
    const s = cur();
    main.innerHTML = `<div class="page day athome">${head('Я вдома', 'Прийшов, натиснув одну кнопку, і комп’ютер зробив усе сам.', btn('Зробити зараз', 'play', 'data-d="run"', true))}
      <div class="chips-row">${list.map((x) => `<button type="button" class="chip" data-set="${x.id}" aria-pressed="${x.id === s.id}">${icon(x.icon, 17)}${esc(x.name)}</button>`).join('')}<button type="button" class="chip" data-d="newset">${icon('plus', 17)}Свій набір</button></div>
      <div class="cols"><div class="side"><button type="button" class="big" data-d="run">${icon(s.icon, 46)}<span>${esc(s.name)}</span></button>
      <div class="box"><h3>Коли запускати</h3><div class="row"><span>Кнопкою<small>тут, вона є завжди</small></span>${icon('check', 18)}</div><label class="row"><span>Фразою<small>напиши «${esc(s.name.toLowerCase())}» на Головній</small></span><input type="checkbox" class="tog" data-w="phrase" ${s.when.phrase !== false ? 'checked' : ''}></label><label class="row"><span>За часом<small>щодня, поки додаток відкритий</small></span><input type="time" class="field" data-w="at" value="${s.when.at || ''}"></label></div></div>
      <div class="box list"><h3>Що зробити</h3>${s.acts.map((a) => `<div class="act ${a.on ? '' : 'off'}" data-a="${a.id}"><button type="button" class="handle" aria-label="Перемістити ${KINDS[a.kind].name}">${icon('grip-vertical', 18)}</button>${icon(KINDS[a.kind].icon, 20)}<span>${KINDS[a.kind].name}</span><div class="val">${value(a)}</div><input type="checkbox" class="tog" data-on="${a.id}" ${a.on ? 'checked' : ''} aria-label="Увімкнено"><button type="button" class="round" data-rm="${a.id}" aria-label="Прибрати дію">${icon('x', 16)}</button></div>`).join('') || '<p class="muted">Ще немає дій</p>'}<button type="button" class="chip" data-d="add">${icon('plus', 17)}Додати дію</button> ${list.length > 1 ? `<button type="button" class="chip" data-d="delset">${icon('trash-2', 16)}Прибрати набір</button>` : ''}</div></div></div>`;
  }
  main.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const s = cur(), d = b.dataset.d;
    if (b.dataset.set) { at = b.dataset.set; draw(); }
    else if (b.dataset.rm) { const i = s.acts.findIndex((a) => a.id === b.dataset.rm), [a] = s.acts.splice(i, 1); save(); draw(); toast('Дію прибрано', { label: 'Повернути', run: () => { s.acts.splice(i, 0, a); save(); draw(); } }); }
    else if (d === 'run') sets.run(s);
    else if (d === 'add') choose('Додати дію', Object.entries(KINDS).map(([id, k]) => ({ id, name: k.name, icon: k.icon })), (kind) => { const q = KINDS[kind].ask; s.acts.push(act(kind, q?.type === 'app' ? apps.all()[0]?.id : q?.def)); save(); draw(); });
    else if (d === 'newset') { const n = await ask('Назва набору', '', 'Наприклад: Чекаю друзів'); if (n) { const x = { id: uid(), name: n.slice(0, 30), icon: 'star', acts: [], when: { at: '' } }; list.push(x); at = x.id; save(); draw(); } }
    else if (d === 'delset') { const i = list.indexOf(s); list.splice(i, 1); at = list[0].id; save(); draw(); toast('Набір прибрано', { label: 'Повернути', run: () => { list.splice(i, 0, s); at = s.id; save(); draw(); } }); }
  };
  main.oninput = (e) => {
    const s = cur(), v = e.target.dataset.v;
    if (v) { const a = s.acts.find((x) => x.id === v); a.value = e.target.type === 'range' || e.target.type === 'number' ? +e.target.value : e.target.value; if (e.target.type === 'range') { e.target.style.setProperty('--v', `${a.value}%`); e.target.nextElementSibling.textContent = a.value; } save(); }
  };
  main.onchange = (e) => {
    const s = cur(), d = e.target.dataset;
    if (d.on) { s.acts.find((a) => a.id === d.on).on = e.target.checked; e.target.closest('.act').classList.toggle('off', !e.target.checked); save(); }
    else if (d.w) { s.when[d.w] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; if (d.w === 'at') store.set(`ran.${s.id}`, ''); save(); }
  };
  main.onpointerdown = (e) => {
    const h = e.target.closest('.handle'); if (!h) return;
    const row = h.closest('.act'), box = row.parentElement; e.preventDefault(); h.setPointerCapture(e.pointerId); row.classList.add('drag');
    h.onpointermove = (ev) => { const other = $$('.act', box).find((x) => x !== row && ev.clientY > x.getBoundingClientRect().top && ev.clientY < x.getBoundingClientRect().bottom); if (other) other[ev.clientY < other.getBoundingClientRect().top + other.offsetHeight / 2 ? 'before' : 'after'](row); };
    h.onpointerup = h.onpointercancel = () => { h.onpointermove = null; row.classList.remove('drag'); const s = cur(); s.acts = $$('.act', box).map((x) => s.acts.find((a) => a.id === x.dataset.a)); save(); };
  };
  draw();
  return () => { main.onclick = main.oninput = main.onchange = main.onpointerdown = null; };
} };
