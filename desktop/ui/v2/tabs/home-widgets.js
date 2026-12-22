// Widgets for Home. Each entry: name, icon, starting height in px and mount(body, w, api) -> cleanup.
// `w.data` is the widget's own saved data; call api.save() after changing it.
import { $, $$, icon, esc, on, dayKey, pad, plural, toast, sheet, shrinkImage, clamp } from '../core/lib.js';
import { host, api as core } from '../core/host.js';
import { tasks } from '../core/tasks.js';
import { timer } from '../core/timer.js';
import { music } from '../core/music.js';
import { weather, CITIES } from '../core/weather.js';
import { when } from './home-commands.js';

const ZONES = { 'Київ': 'Europe/Kyiv', 'Лондон': 'Europe/London', 'Нью-Йорк': 'America/New_York', 'Токіо': 'Asia/Tokyo', 'Варшава': 'Europe/Warsaw', 'Берлін': 'Europe/Berlin', 'Париж': 'Europe/Paris', 'Стамбул': 'Europe/Istanbul', 'Дубай': 'Asia/Dubai', 'Сеул': 'Asia/Seoul', 'Пекін': 'Asia/Shanghai', 'Сідней': 'Australia/Sydney', 'Лос-Анджелес': 'America/Los_Angeles', 'Торонто': 'America/Toronto' };
const every = (ms, fn) => { fn(); const t = setInterval(fn, ms); return () => clearInterval(t); };
const all = (...fns) => () => fns.forEach((f) => f?.());
let shownDay = dayKey(); // the calendar picks a day, the plan shows it
const pickDay = (d) => { shownDay = d; dayWatch.forEach((f) => f()); };
const dayWatch = new Set();
const dayName = (k) => k === dayKey() ? 'План дня' : new Date(`${k}T12:00`).toLocaleDateString('uk', { day: 'numeric', month: 'long' });

export const WIDGETS = {
  zones: { name: 'Світовий час', icon: 'clock', h: 228, edit: 'Вибрати міста',
    mount(b, w, api) {
      w.data.list ||= ['Київ', 'Лондон', 'Нью-Йорк', 'Токіо'];
      const draw = () => { b.innerHTML = `<div class="rows">${w.data.list.map((c, i) => `<p><span>${c}</span><b class="${i ? '' : 'hot'}">${new Date().toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit', timeZone: ZONES[c] })}</b></p>`).join('')}</div>`; };
      api.onEdit(() => sheet('Які міста показувати', (s) => {
        s.innerHTML = Object.keys(ZONES).map((c) => `<button type="button" class="pick" data-c="${c}" aria-pressed="${w.data.list.includes(c)}">${icon('clock', 18)}<span>${c}</span></button>`).join('');
        s.onclick = (e) => {
          const c = e.target.closest('[data-c]'); if (!c) return;
          const has = w.data.list.includes(c.dataset.c);
          if (has && w.data.list.length === 1) return toast('Лиши хоч одне місто');
          if (!has && w.data.list.length >= 6) return toast('Шість міст вистачить. Прибери котресь');
          w.data.list = has ? w.data.list.filter((x) => x !== c.dataset.c) : [...w.data.list, c.dataset.c];
          c.setAttribute('aria-pressed', !has); api.save(); draw();
        };
      }));
      return every(5000, draw);
    } },

  plan: { name: 'План дня', icon: 'list-checks', h: 258,
    mount(b, w, api) {
      b.innerHTML = '<div class="todo"></div><form><input class="field" aria-label="Нова справа" placeholder="18:30 Нова справа" autocomplete="off" enterkeyhint="done"></form>';
      const list = $('.todo', b), f = $('form', b);
      const draw = () => {
        const items = tasks.of(shownDay);
        api.title(dayName(shownDay));
        list.innerHTML = items.length ? items.map((t) => `<div class="task ${t.done ? 'done' : ''}" data-id="${esc(t.id)}"><button type="button" role="checkbox" aria-checked="${t.done}" aria-label="${esc(t.title)}"><i>${icon('check', 14, 3)}</i><span>${esc(t.title)}</span><time>${t.time}</time></button><button type="button" class="del" aria-label="Видалити: ${esc(t.title)}">${icon('x', 16, 2)}</button></div>`).join('') : '<p class="empty">Вільно. Допиши справу нижче.</p>';
      };
      list.onclick = (e) => {
        const row = e.target.closest('.task'); if (!row) return;
        if (e.target.closest('.del')) { const t = tasks.remove(row.dataset.id); if (t) toast('Справу видалено', { label: 'Повернути', run: () => tasks.add(t.title, t.time, t.day) }); } else tasks.done(row.dataset.id, !row.classList.contains('done'));
      };
      f.onsubmit = (e) => {
        e.preventDefault();
        const v = f.firstElementChild.value.trim(); if (!v) return;
        const t = when(v); if (!t.rest) return toast('Допиши, що за справа');
        tasks.add(t.rest, t.time, /завтра/i.test(v) ? t.day : shownDay); f.reset();
      };
      dayWatch.add(draw); draw();
      return all(on('tasks', draw), () => dayWatch.delete(draw));
    } },

  weather: { name: 'Прогноз', icon: 'cloud-sun', h: 228, edit: 'Вибрати місто',
    mount(b, w, api) {
      const draw = () => {
        const n = weather.now;
        b.innerHTML = `<div class="days">${n.days.map((d) => `<div><span>${d.d}</span>${icon(d.i, 19)}<b>${d.t}°</b></div>`).join('')}</div><p class="sub2">${n.sample ? 'Це приклад. Справжній прогноз буде в додатку' : `${weather.city}: вітер ${n.wind} км/год, вологість ${n.hum}%`}</p>`;
      };
      api.onEdit(() => sheet('Прогноз для міста', (s, close) => {
        s.innerHTML = Object.keys(CITIES).map((c) => `<button type="button" class="pick" data-c="${c}" aria-pressed="${c === weather.city}">${icon('cloud-sun', 18)}<span>${c}</span></button>`).join('');
        s.onclick = (e) => { const c = e.target.closest('[data-c]'); if (c) { weather.setCity(c.dataset.c); close(); } };
      }));
      draw(); return on('weather', draw);
    } },

  music: { name: 'Зараз грає', icon: 'disc-3', h: 258,
    mount(b) {
      let was = '';
      const draw = () => {
        const n = music.now, k = JSON.stringify([n?.title, n?.playing, n?.cover]);
        if (k !== was) {
          was = k;
          b.innerHTML = n ? `<div class="song"><div class="cov ${n.playing ? 'spin' : ''}">${n.cover ? `<img src="${n.cover}" alt="">` : icon('music', 30)}</div><div><b>${esc(n.title)}</b><span>${esc(n.artist || '')}</span></div></div>
            <input type="range" min="0" max="1000" value="0" aria-label="Місце в пісні" ${music.canSeek ? '' : 'disabled'}><div class="ctl"><button type="button" class="round" data-m="prev" aria-label="Попередня">${icon('skip-back', 21)}</button><button type="button" class="round play" data-m="toggle" aria-label="${n.playing ? 'Пауза' : 'Грати'}">${icon(n.playing ? 'pause' : 'play', 24, 2.2)}</button><button type="button" class="round" data-m="next" aria-label="Наступна">${icon('skip-forward', 21)}</button></div>`
            : `<div class="song"><div class="cov">${icon('music', 30)}</div><div><b>Тихо</b><span>Увімкни щось у Spotify чи браузері, і воно з’явиться тут</span></div></div>`;
        }
        const r = $('input', b);
        if (r && !r.matches(':active') && n?.duration) { const v = music.position / n.duration; r.value = v * 1000; r.style.setProperty('--v', `${v * 100}%`); }
      };
      b.onclick = (e) => { const m = e.target.closest('[data-m]'); if (m) music[m.dataset.m](); };
      b.oninput = (e) => e.target.style.setProperty('--v', `${e.target.value / 10}%`);
      b.onchange = (e) => music.seek(e.target.value / 1000 * music.now.duration);
      return all(on('music', draw), every(500, draw));
    } },

  timer: { name: 'Таймер', icon: 'timer', h: 228,
    mount(b) {
      const R = 52, len = 2 * Math.PI * R;
      const draw = () => {
        const on_ = timer.on, k = `${on_}${timer.paused}`;
        if (b.dataset.k !== k) {
          b.dataset.k = k;
          b.innerHTML = on_ ? `<div class="ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="${R}"/><circle cx="60" cy="60" r="${R}" class="v" stroke-dasharray="${len}"/></svg><b></b></div><div class="ctl"><button type="button" class="btn" data-t="pause">${timer.paused ? 'Далі' : 'Пауза'}</button><button type="button" class="btn" data-t="stop">Стоп</button></div>`
            : `<div class="mins">${[5, 10, 15, 25, 45, 60].map((m) => `<button type="button" data-min="${m}"><b>${m}</b>хв</button>`).join('')}</div>`;
        }
        if (on_) { $('.ring b', b).textContent = timer.text(); $('.v', b).style.strokeDashoffset = len * (1 - timer.left / timer.total); }
      };
      b.onclick = (e) => { const m = e.target.closest('[data-min]'), t = e.target.closest('[data-t]'); if (m) timer.start(m.dataset.min * 60); else if (t) timer[t.dataset.t](); };
      return all(on('timer', draw), every(500, draw));
    } },

  note: { many: true, name: 'Нотатка', icon: 'sticky-note', h: 200,
    mount(b, w, api) {
      b.innerHTML = '<textarea class="paper" aria-label="Нотатка" placeholder="Пиши сюди, збережеться само"></textarea>';
      const t = b.firstElementChild; t.value = w.data.text || '';
      t.oninput = () => { w.data.text = t.value; api.save(); };
      return on('note', (id) => { if (id === w.id) t.value = w.data.text; });
    } },

  photo: { many: true, name: 'Фото', icon: 'image', h: 228, edit: 'Вибрати фото',
    mount(b, w, api) {
      const pick = document.createElement('input'); pick.type = 'file'; pick.accept = 'image/*';
      const draw = () => { b.innerHTML = w.data.src ? `<img class="pic" src="${w.data.src}" alt="Твоє фото">` : `<button type="button" class="drop">${icon('image-plus', 28)}<span>Вибрати фото</span></button>`; };
      pick.onchange = async () => {
        if (!pick.files[0]) return;
        try { w.data.src = await shrinkImage(pick.files[0], 720); draw(); if (!api.save()) toast('Фото завелике: видно зараз, але не збережеться'); } catch { toast('Це фото не відкрилося'); }
      };
      b.onclick = (e) => { if (e.target.closest('.drop')) pick.click(); };
      api.onEdit(() => pick.click()); draw();
    } },

  pc: { name: 'Стан ПК', icon: 'cpu', h: 228,
    mount(b) {
      const bar = (n, v, t) => `<p><span>${n}</span><b>${t}</b><i style="--v:${clamp(v, 0, 100)}%"></i></p>`;
      const draw = async () => {
        if (!host.real) { b.innerHTML = '<p class="empty">Процесор, пам’ять і диск видно лише на ноутбуці</p>'; return; }
        try { const s = await core('/system/stats'); b.innerHTML = `<div class="bars">${bar('Процесор', s.cpu_percent, `${Math.round(s.cpu_percent)}%`)}${bar('Пам’ять', s.ram.percent, `${s.ram.used_gb.toFixed(1)} з ${Math.round(s.ram.total_gb)} ГБ`)}${bar('Диск C', s.disk.percent, `вільно ${Math.round(s.disk.total_gb - s.disk.used_gb)} ГБ`)}${s.gpu ? bar('Відеокарта', s.gpu.percent, `${Math.round(s.gpu.temp_c)}°`) : ''}</div>`; } catch (e) { b.innerHTML = `<p class="empty">${esc(e.message)}</p>`; }
      };
      return all(on('host', draw), every(4000, () => { if (!document.hidden) draw(); }));
    } },

  until: { many: true, name: 'Відлік до дати', icon: 'hourglass', h: 180, edit: 'Змінити дату',
    mount(b, w, api) {
      w.data.name ||= 'до Нового року'; w.data.date ||= `${new Date().getFullYear() + 1}-01-01`;
      const draw = () => { const n = Math.round((new Date(`${w.data.date}T00:00`) - new Date(`${dayKey()}T00:00`)) / 864e5); b.innerHTML = `<div class="until"><b>${Math.abs(n)}</b><span>${plural(n, 'день', 'дні', 'днів')}${n < 0 ? ' тому' : ''}</span></div><p class="sub2">${esc(n === 0 ? `${w.data.name}: сьогодні!` : w.data.name)}</p>`; };
      api.onEdit(() => sheet('До чого рахувати', (s, close) => {
        s.innerHTML = `<form><input class="field" name="n" maxlength="40" aria-label="Назва" value="${esc(w.data.name)}"><input class="field" name="d" type="date" aria-label="Дата" required value="${w.data.date}"><button class="btn main">Зберегти</button></form>`;
        $('form', s).onsubmit = (e) => { e.preventDefault(); w.data.name = e.target.n.value.trim() || 'до дати'; w.data.date = e.target.d.value; api.save(); draw(); close(); };
      }));
      return every(60e3, draw);
    } },

  calendar: { name: 'Календар', icon: 'calendar-days', h: 340,
    mount(b, w, api) {
      const at = new Date(); at.setDate(1);
      const draw = () => {
        const y = at.getFullYear(), m = at.getMonth(), n = new Date(y, m + 1, 0).getDate(), lead = (new Date(y, m, 1).getDay() + 6) % 7, busy = tasks.days();
        api.title(at.toLocaleDateString('uk', { month: 'long', year: 'numeric' }).replace(' р.', '').replace(/^./, (c) => c.toUpperCase()));
        b.innerHTML = `<div class="cal"><div class="nav"><button type="button" class="round" data-d="-1" aria-label="Попередній місяць">${icon('chevron-left', 18)}</button><button type="button" class="round" data-d="1" aria-label="Наступний місяць">${icon('chevron-right', 18)}</button></div>${['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'].map((d) => `<span>${d}</span>`).join('')}${'<i></i>'.repeat(lead)}${Array.from({ length: n }, (_, i) => { const k = `${y}-${pad(m + 1)}-${pad(i + 1)}`; return `<button type="button" data-k="${k}" class="${k === dayKey() ? 'now' : ''} ${busy.has(k) ? 'busy' : ''}" aria-pressed="${k === shownDay}">${i + 1}</button>`; }).join('')}</div>`;
      };
      b.onclick = (e) => {
        const d = e.target.closest('[data-d]'), k = e.target.closest('[data-k]');
        if (d) { at.setMonth(at.getMonth() + +d.dataset.d); draw(); } else if (k) { pickDay(k.dataset.k); if (!$('[data-type=plan]')) toast('Додай «План дня», і справи цього дня буде видно'); }
      };
      dayWatch.add(draw); draw();
      return all(on('tasks', draw), () => dayWatch.delete(draw));
    } },
};
