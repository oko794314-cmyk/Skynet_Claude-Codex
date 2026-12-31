// «Ранок»: the day as a mountain ridge. Every task with a time stands on its own point of the ridge.
import { host } from '../core/host.js';
import { $, icon, esc, store, toast, on, emit, dayKey, pad, plural, clamp, calm } from '../core/lib.js';
import { head, btn, mascot } from '../core/page.js';
import { tasks } from '../core/tasks.js';
import { weather } from '../core/weather.js';
import { log } from '../core/log.js';
import { speak } from '../core/actions.js';
import { openTab } from '../core/shell.js';
import { hourOf } from '../core/demo.js';

// the ridge itself: x,y in a 1440×520 picture (the same skyline as in the approved preview)
const P = [[0, 420], [60, 408], [120, 401], [180, 383], [235, 362], [290, 343], [352, 300], [414, 262], [470, 308], [540, 312], [621, 351], [668, 325], [720, 303], [775, 240], [823, 210], [875, 275], [936, 312], [985, 362], [1030, 379], [1116, 339], [1180, 321], [1233, 310], [1290, 322], [1332, 330], [1395, 368], [1440, 390]];
const ridgeY = (x) => { let i = 1; while (i < P.length - 1 && P[i][0] < x) i++; const [ax, ay] = P[i - 1], [bx, by] = P[i]; return ay + (by - ay) * clamp((x - ax) / (bx - ax), 0, 1); };
const X = (h) => clamp(290 + (h - 9) * 89, 76, 1364);
let line = `M0,${P[0][1]}`;
for (let x = 12; x <= 1440; x += 12) line += `L${x},${(ridgeY(x) + Math.sin(x * .19) * 2.4 + Math.sin(x * .071) * 3).toFixed(1)}`;
const yAt = (x) => ridgeY(x) + Math.sin(x * .19) * 2.4 + Math.sin(x * .071) * 3;

/** The phone: the day from top to bottom, with «now» between what was and what will be. */
function timeline(list, today, forDay) {
  if (!list.length) return `<div class="dl-none">${mascot(132)}<b>План ${esc(forDay)} порожній</b><p>Додай справу або скажи в чаті «склади план».</p>${btn('Додати справу', 'plus', 'data-d="new"')}</div>`;
  const d = new Date(), now = `${pad(d.getHours())}:${pad(d.getMinutes())}`, timed = list.filter((t) => t.time).sort((a, b) => a.time.localeCompare(b.time)), free = list.filter((t) => !t.time);
  const next = today && timed.find((t) => !t.done && t.time >= now), done = list.filter((t) => t.done).length;
  const card = (t) => `<button type="button" class="dl-card" data-id="${esc(t.id)}" role="checkbox" aria-checked="${t.done}"><span>${esc(t.title)}</span><i>${icon('check', 14, 3)}</i></button>`;
  const rows = timed.map((t) => `<li class="${t.done ? 'done' : today && t.time < now ? 'late' : t === next ? 'soon' : ''}"><time>${t.time}</time>${card(t)}</li>`);
  if (today && timed.length) rows.splice(timed.filter((t) => t.time < now).length, 0, `<li class="now"><time>${now}</time><span>зараз</span></li>`);
  return `<div class="dl-bar" role="img" aria-label="Зроблено ${done} із ${list.length}"><i style="width:${done / list.length * 100}%"></i></div>
    ${rows.length ? `<ol class="dl">${rows.join('')}</ol>` : ''}${free.length ? `<h3>Коли буде час</h3><div class="dl-free">${free.map((t) => `<div class="${t.done ? 'done' : ''}">${card(t)}</div>`).join('')}</div>` : ''}`;
}

let day = ''; // which day is shown; '' = today, also after midnight
/** The agent planned another day: show that one. */
export const showDay = (d) => { day = d > dayKey() ? d : ''; emit('morning-day'); };
const ahead = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const dayName = (n, d) => ['Сьогодні', 'Завтра'][n] || d.toLocaleDateString('uk', { weekday: 'short', day: 'numeric' });

export const morning = { mount(main) {
  let drawn = false;
  const draw = () => {
    const was = $('.quick-task', main), typed = was && { time: was.time.value, title: was.title.value, on: document.activeElement === was.title };
    if (day && day <= dayKey()) day = '';
    const key = day || dayKey(), today = !day, list = tasks.of(key), open = list.filter((t) => !t.done), timed = list.filter((t) => t.time), free = list.filter((t) => !t.time);
    const d = new Date(), h = d.getHours(), hello = h < 5 ? 'Доброї ночі' : h < 11 ? 'Доброго ранку' : h < 18 ? 'Доброго дня' : 'Доброго вечора';
    const w = weather.now, wx = w.sample ? '' : ` За вікном ${w.t}°.${w.t < 0 ? ' Вдягни теплу куртку.' : w.icon === 'cloud-rain' ? ' Візьми парасолю.' : ''}`;
    const next = open.find((t) => t.time && (!today || hourOf(t.time) >= h + d.getMinutes() / 60));
    const when = new Date(`${key}T12:00`), title = today ? (host.phone ? 'Сьогодні' : hello) : when.toLocaleDateString('uk', { weekday: 'long' }).replace(/^./, (c) => c.toUpperCase());
    const forDay = today ? 'на сьогодні' : `на ${when.toLocaleDateString('uk', { day: 'numeric', month: 'long' })}`;
    const week = Array.from({ length: 7 }, (_, n) => { const x = ahead(n), k = dayKey(x), c = tasks.of(k).filter((t) => !t.done).length; if (host.phone) return `<button type="button" class="cell ${c ? 'has' : ''}" data-day="${k}" aria-pressed="${k === key}" aria-label="${dayName(n, x)}${c ? `, справ: ${c}` : ''}"><small>${x.toLocaleDateString('uk', { weekday: 'short' })}</small><b>${x.getDate()}</b></button>`; return `<button type="button" class="chip" data-day="${k}" aria-pressed="${k === key}">${dayName(n, x)}${c ? ` <small>${c}</small>` : ''}</button>`; }).join('');
    const text = host.phone && !list.length ? (today ? wx.trim() || 'Вільний день' : 'Вільний день') : `${open.length ? `${open.length} ${plural(open.length, 'справа', 'справи', 'справ')} ${forDay}${next ? `, далі «${next.title}» о ${next.time}` : ''}.` : list.length ? `Усе ${forDay} зроблено.` : `План ${forDay} порожній. Скажи в чаті «склади план», і він з’явиться тут.`}${today ? wx : ''}`;
    const now = clamp(h + d.getMinutes() / 60, 6, 22);
    const marks = timed.map((t, i) => {
      const x = X(hourOf(t.time)), y = yAt(x);
      return `<button type="button" class="peak ${t.done ? 'done' : ''}" data-id="${esc(t.id)}" data-x="${x}" data-y="${y}" style="left:${x / 14.4}%;top:${y / 5.2}%;--i:${i + 1}" title="Натисни, коли зроблено"><span><small>${t.time}</small>${esc(t.title)}</span></button>`;
    }).join('');
    const done = list.length - open.length;
    main.innerHTML = `<div class="page dawn ${drawn ? '' : 'enter'}">${head(esc(title), esc(text), btn('Додати справу', 'plus', 'data-d="add"') + btn('Розкажи вголос', 'volume-2', 'data-d="tell"', true))}
      <div class="chips-row days" role="group" aria-label="День">${week}</div>
      ${host.phone ? `<button type="button" class="fab" data-d="new" aria-label="Нова справа">${icon('plus', 26, 2.2)}</button>` : ''}<form class="quick-task" ${host.phone ? 'hidden' : ''}><input type="time" name="time" aria-label="Година"><input name="title" maxlength="120" autocomplete="off" placeholder="Нова справа ${forDay}" aria-label="Нова справа"><button class="btn main">${icon('plus', 18)}<span>Додати</span></button></form>
      ${host.phone ? '<div class="al-slot"></div>' : ''}${host.phone ? timeline(list, today, forDay) : `<div class="ridge ${today ? '' : 'later'}"><div class="inner"><i class="glow" style="left:${X(now) / 14.4}%;top:${yAt(X(now)) / 5.2}%"></i>
      <svg viewBox="0 0 1440 520" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="rg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:hsl(var(--h) calc(31% * var(--sat)) 32%)"/><stop offset=".6" style="stop-color:hsl(var(--h) calc(27% * var(--sat)) 18%)" stop-opacity=".9"/><stop offset="1" style="stop-color:var(--bg)" stop-opacity="0"/></linearGradient></defs><path d="${line}L1440,520L0,520Z" fill="url(#rg)"/><path class="edge" d="${line}" pathLength="1" fill="none" stroke="var(--p)" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>
      <i class="sun" style="left:${X(now) / 14.4}%;top:${yAt(X(now)) / 5.2}%" title="Зараз"></i>${marks}</div></div>`}
      ${!host.phone && free.length ? `<div class="chips-row free">${free.map((t) => `<button type="button" class="chip" data-id="${esc(t.id)}" aria-pressed="${t.done}">${esc(t.title)}</button>`).join('')}</div>` : ''}
      <div class="cards">
        <button type="button" class="note" data-d="history">${icon('check', 22)}<span>${done ? `${done} із ${list.length} уже зроблено` : `У плані ${list.length} ${plural(list.length, 'справа', 'справи', 'справ')}, натисни на неї, коли зробиш`}</span></button>
        <button type="button" class="note" data-d="weather">${icon(w.icon || 'sun', 22)}<span>${w.sample ? 'Погода за вікном з’явиться в додатку' : `${w.t}° за вікном, вітер ${w.wind ?? 0} км/год`}</span></button>
        ${host.real ? '' : `<button type="button" class="note l" data-d="mail">${icon('mail', 22)}<span>Пошту розберу, коли під’єднаєш її в Плагінах</span></button>`}
      </div></div>`;
    drawn = true;
    if (host.phone) import('../phone/alarm.js').then(({ row }) => { const x = $('.al-slot', main); if (x) x.innerHTML = row(); });
    if (typed) { // a redraw (weather, the agent's plan) must not lose what is being typed
      const f = $('.quick-task', main); f.time.value = typed.time; f.title.value = typed.title; if (typed.on) f.title.focus();
    }
    main.dataset.tell = `${title}. ${text}`;
    lift();
    const r = $('.ridge', main); if (r) r.scrollLeft = r.scrollWidth * X(now) / 1440 - r.clientWidth / 2;
  };
  // the labels are measured on the page: none may cover another or stick out of the picture
  const lift = () => {
    const box = $('.ridge .inner', main); if (!box) return;
    const W = box.clientWidth, H = box.clientHeight, placed = [];
    for (const p of box.querySelectorAll('.peak')) {
      const s = p.firstElementChild, w = s.offsetWidth, h = s.offsetHeight, cx = p.dataset.x / 1440 * W, cy = p.dataset.y / 520 * H;
      const left = clamp(cx - w / 2, 6, Math.max(6, W - w - 6)), free = (top) => top >= 0 && top + h <= H && !placed.some((r) => left < r.x + r.w + 6 && r.x < left + w + 6 && top < r.y + r.h + 6 && r.y < top + h + 6);
      const ups = [];
      for (let k = 0; k < 8; k++) ups.push(62 + k * (h + 10)); // above the point first
      for (let k = 0; k < 3; k++) ups.push(-(h + 14) - k * (h + 10)); // no room left above: below it
      const up = ups.find((u) => free(cy + 7 - u - h)) ?? 62;
      placed.push({ x: left, y: cy + 7 - up - h, w, h });
      p.style.setProperty('--up', `${up}px`); p.style.setProperty('--side', `${left - cx}px`);
    }
  };
  const resized = new ResizeObserver(() => lift()); resized.observe(main);
  main.onsubmit = (e) => {
    e.preventDefault();
    const f = e.target, raw = f.title.value.trim(); if (!raw) return f.title.focus();
    const m = !f.time.value && raw.match(/^(\d{1,2})[:.](\d{2})\s+(.+)/); // «18:30 Подзвонити» typed in one go works too
    const time = m && m[1] < 24 && m[2] < 60 ? `${pad(m[1])}:${m[2]}` : f.time.value;
    f.title.value = ''; f.time.value = '';
    tasks.add(m && time ? m[3] : raw, time, day || dayKey());
  };
  main.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset.d;
    if (d === 'tell') speak(main.dataset.tell);
    else if (d === 'mail') openTab('plugins');
    else if (d === 'history') openTab('history');
    else if (b.dataset.day) { day = b.dataset.day === dayKey() ? '' : b.dataset.day; drawn = false; draw(); }
    else if (d === 'new') (await import('../phone/day.js')).addTask(day || dayKey());
    else if (d === 'add') $('.quick-task input[name=title]', main).focus();
    else if (b.dataset.id) {
      const t = tasks.of(day || dayKey()).find((x) => x.id === b.dataset.id); if (!t) return;
      const was = t.done; tasks.done(t.id, !was, day || dayKey()); if (!was) log.add('check', `Зроблено: ${t.title}`);
    }
  };
  draw();
  const minute = host.phone ? setInterval(() => { if (!day && !document.hidden) draw(); }, 60000) : 0; // «now» moves on
  const offs = [on('tasks', draw), on('weather', draw), on('morning-day', () => { drawn = false; draw(); })];
  return () => { clearInterval(minute); offs.forEach((f) => f()); resized.disconnect(); main.onclick = null; main.onsubmit = null; delete main.dataset.tell; };
} };
