// A new task on the phone: a sheet with comfortable buttons instead of small fields in a row.
import { $, $$, sheet, pad, dayKey } from '../core/lib.js';
import { tasks } from '../core/tasks.js';

export function addTask(day = dayKey()) {
  const today = day === dayKey(), soon = new Date(Date.now() + 36e5), hour = `${pad(soon.getHours())}:${pad(soon.getMinutes())}`;
  const times = [['', 'Без часу'], today && soon.getHours() ? [hour, 'За годину'] : ['09:00', 'Зранку'], ['19:00', 'Увечері']];
  const title = today ? 'Нова справа' : `Справа на ${new Date(`${day}T12:00`).toLocaleDateString('uk', { day: 'numeric', month: 'long' })}`;
  sheet(title, (b, close) => {
    b.innerHTML = `<form class="newtask"><input class="field" name="title" maxlength="120" required autocomplete="off" enterkeyhint="done" placeholder="Що зробити?" aria-label="Що зробити">
      <div class="when">${times.map(([t, n], i) => `<button type="button" class="chip" data-t="${t}" aria-pressed="${!i}">${n}</button>`).join('')}</div>
      <label class="at"><span>Точна година</span><input type="time" name="time"></label><button class="btn main">Додати</button></form>`;
    const f = $('form', b), mark = () => $$('[data-t]', f).forEach((x) => x.setAttribute('aria-pressed', x.dataset.t === f.time.value));
    f.onclick = (e) => { const t = e.target.closest('[data-t]'); if (t) { f.time.value = t.dataset.t; mark(); } };
    f.time.oninput = mark;
    f.onsubmit = (e) => {
      e.preventDefault();
      const raw = f.title.value.trim(); if (!raw) return;
      const m = !f.time.value && raw.match(/^(\d{1,2})[:.](\d{2})\s+(.+)/), typed = m && m[1] < 24 && m[2] < 60; // «18:30 Подзвонити»
      tasks.add(typed ? m[3] : raw, typed ? `${pad(m[1])}:${m[2]}` : f.time.value, day);
      close();
    };
    setTimeout(() => f.title.focus());
  });
}
