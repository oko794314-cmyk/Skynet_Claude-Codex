// «Мій день»: the day's history and the week as story cards.
import { $, $$, icon, esc, toast, dayKey, plural, sheet } from '../core/lib.js';
import { head, btn, mascot, fmtTime } from '../core/page.js';
import { log } from '../core/log.js';
import { run } from '../core/actions.js';
import { host, api } from '../core/host.js';
import { moment } from './day-scene.js';
import { appIcon } from '../core/appicon.js';

/* ---------- Історія дня ---------- */
export const history = { mount(main) {
  let picked = null, journal = [];
  const draw = () => {
    const mine = log.all().filter((e) => dayKey(new Date(e.at)) === dayKey());
    const items = [...mine, ...journal].sort((a, b) => a.at - b.at);
    const cur = items.find((e) => e.id === picked) || items.at(-1);
    const at = cur ? items.indexOf(cur) : 0, m = cur && moment(cur);
    main.innerHTML = `<div class="page day story-day">${head('Історія дня', 'Усе, що ти і Скайнет зробили сьогодні. Крути стрічку внизу.', items.length ? btn('Очистити', 'trash-2', 'data-d="clear"') : '')}
      ${cur ? `<div class="moment"><div class="shot box">${m.art}</div><div class="about"><small>${fmtTime(cur.at)} · ${m.title}</small><h2>${esc(cur.text)}</h2>${m.by}${m.how}<p class="muted">${at + 1} із ${items.length} за сьогодні</p><div class="chips-row">${cur.undo ? btn('Повернути як було', 'rotate-ccw', 'data-d="undo"', true) : ''}${cur.act ? btn('Повторити', 'repeat', 'data-d="again"', true) : ''}${cur.local !== false ? btn('Прибрати запис', 'x', 'data-d="del"') : ''}</div></div></div>
      <div class="reel">${items.map((e) => `<button type="button" data-id="${e.id}" aria-pressed="${e.id === cur.id}">${e.act?.kind === 'app' ? appIcon(String(e.act.value), e.icon, 20) : icon(e.icon, 20)}<small>${fmtTime(e.at)}</small><span>${esc(e.text)}</span></button>`).join('')}</div>
      <div class="ruler" aria-hidden="true"><i style="left:${items.length > 1 ? at / (items.length - 1) * 100 : 50}%"></i></div>`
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
    { k: 'top', small: top ? `${top[1]} ${plural(top[1], 'раз', 'рази', 'разів')}` : 'Програма тижня', big: top ? top[0] : '?', text: top ? 'Твоя програма тижня.' : 'Відкрий щось із Головної, і вона з’явиться.' },
  ];
  main.innerHTML = `<div class="page day week">${head('Твій тиждень', 'Три картки про те, як минув тиждень. Натисни на картку, щоб підняти її вперед.', btn('Зробити картинку', 'image', 'data-d="png"', true))}<div class="stories">${cards.map((c) => `<button type="button" class="story ${c.k}" data-k="${c.k}">${c.k === 'late' ? '<i class="moon"></i>' : c.k === 'top' ? `<i class="badge">${icon('gamepad-2', 54, 1.4)}</i>` : ''}<small>${c.small}</small><b class="${c.big.length > 9 ? 'long' : ''}" style="--n:${c.big.length}">${esc(c.big)}</b><span>${c.text}</span>${c.bars ? `<div class="bars">${days.map((d) => `<i style="--h:${d.c / max * 100}%" title="${d.c}"><em>${d.n}</em></i>`).join('')}</div>` : ''}${c.k === 'main' ? mascot(96) : ''}</button>`).join('')}</div></div>`;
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
