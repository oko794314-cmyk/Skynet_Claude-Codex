// Home on the phone: one thing at a time. What is next, the mascot, and the line to write or say, right under the thumb.
// The whole plan, notes and Defense have their own sections; the clock is already at the top of every phone.
import { $, esc, icon, on, emit, store, uid, toast, plural, dayKey, calm } from '../core/lib.js';
import { openTab } from '../core/shell.js';
import { tasks } from '../core/tasks.js';
import { weather } from '../core/weather.js';
import { log } from '../core/log.js';
import { mascot } from '../core/page.js';
import { mountLine } from '../tabs/home-line.js';
import { notes } from '../tabs/notes.js';
import { addTask } from './day.js';
import { sign } from './alarm.js';
import { badge } from './update.js';
import { toys } from './winter.js';

const minutes = (hm) => { const [h, m] = hm.split(':').map(Number), d = new Date(); return h * 60 + m - d.getHours() * 60 - d.getMinutes(); };
const inTime = (n) => (n < 1 ? 'зараз' : n < 60 ? `через ${n} хв` : `через ${Math.floor(n / 60)} год${n % 60 ? ` ${n % 60} хв` : ''}`);

export const home = { mount(main) {
  main.innerHTML = `<div class="ph-home"><header><button type="button" class="face" data-go="account" aria-label="Акаунт"></button><button type="button" class="wx al-sign" data-alarms aria-label="Будильник" hidden></button><button type="button" class="wx" data-h="weather"></button>${badge()}<button type="button" class="round" data-go="settings" aria-label="Налаштування">${icon('settings-2', 21)}</button></header>
    <div class="greet"><p></p><h1></h1></div><section class="next"></section><div class="string"></div>
    <button type="button" class="buddy" data-go="chat" aria-label="Поговорити зі Скайнетом"><i></i>${mascot(168)}</button><div class="cmd"></div></div>`;
  let shown = '';
  function draw() {
    const d = new Date(), h = d.getHours(), me = store.get('profile', {}), face = $('.face', main), w = weather.now;
    face.style.backgroundImage = me.photo ? `url('${me.photo}')` : '';
    face.textContent = me.photo ? '' : [...(me.name || 'Я')][0].toUpperCase();
    $('.greet p', main).textContent = d.toLocaleDateString('uk', { weekday: 'long', day: 'numeric', month: 'long' });
    $('.greet h1', main).textContent = `${h < 5 ? 'Доброї ночі' : h < 11 ? 'Доброго ранку' : h < 18 ? 'Доброго дня' : 'Доброго вечора'}${me.name ? `, ${me.name}` : ''}`;
    const wx = $('[data-h=weather]', main), al = $('.al-sign', main), ring = sign();
    al.hidden = !ring; al.innerHTML = ring;
    wx.hidden = !!w.sample;
    wx.innerHTML = `${icon(w.icon, 18)}${w.t}°`;
    const all = tasks.of(dayKey()), open = all.filter((t) => !t.done), t = open.find((x) => x.time && minutes(x.time) >= 0) || open[0], rest = open.length - 1;
    const html = t ? `<div class="now"><button type="button" data-h="done" data-id="${esc(t.id)}" aria-label="Зроблено: ${esc(t.title)}">${icon('check', 22, 2.4)}</button><span><small>${t.time ? `${t.time}, ${minutes(t.time) < 0 ? 'час минув' : inTime(minutes(t.time))}` : 'Сьогодні'}</small><b>${esc(t.title)}</b></span></div>
        <button type="button" class="rest" data-go="morning"><span>${rest ? `Ще ${rest} ${plural(rest, 'справа', 'справи', 'справ')} сьогодні` : 'Більше справ на сьогодні немає'}</span>${icon('chevron-right', 18)}</button>`
      : `<div class="now free"><span><small>Сьогодні</small><b>${all.length ? 'Усе зроблено' : 'Вільний день'}</b></span><button type="button" data-h="add" aria-label="Додати справу">${icon('plus', 22, 2.2)}</button></div>`;
    if (html !== shown) { shown = html; $('.next', main).innerHTML = html; }
  }
  function note(text) {
    const title = text.slice(0, 40);
    notes.save([{ id: uid(), tab: 'Думки', title, text: text.length > 40 ? text : '', items: [] }, ...notes.all()]);
    emit('notes');
    toast('Записав у нотатки', { label: 'Відкрити', run: () => openTab('notes') });
  }
  const line = mountLine($('.cmd', main), { note, face: () => toast('Годинник на телефоні показує сам Android') });
  main.onclick = async (e) => {
    const b = e.target.closest('[data-h]'); if (!b) return;
    if (b.dataset.h === 'weather') toast(weather.text());
    else if (b.dataset.h === 'add') addTask();
    else {
      const t = tasks.of(dayKey()).find((x) => x.id === b.dataset.id); if (!t || b.classList.contains('ok')) return;
      b.classList.add('ok');
      if (!calm()) await new Promise((r) => setTimeout(r, 420)); // the tick is seen before the next one comes
      tasks.done(t.id, true); log.add('check', `Зроблено: ${t.title}`);
      toast('Зроблено', { label: 'Повернути', run: () => tasks.done(t.id, false) });
    }
  };
  const winter = () => { $('.string', main).innerHTML = toys(); };
  draw(); winter();
  const timer = setInterval(draw, 20000), offs = ['tasks', 'weather', 'profile', 'alarm'].map((n) => on(n, draw)).concat(on('prefs', (k) => { if (k === 'toys') winter(); }));
  return () => { clearInterval(timer); offs.forEach((f) => f()); line.off(); main.onclick = null; };
} };
