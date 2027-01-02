// The island's page in Settings: a stage that shows the choice at once, then the choices themselves.
import { $, esc, icon, calm } from '../core/lib.js';
import { pref } from '../core/prefs.js';
import { FACES, drawFace, heads } from '../core/faces.js';
import { weather } from '../core/weather.js';

const COLORS = [['black', '#050505', 'Чорний'], ['plum', '#241433', 'Сливовий'], ['sea', '#0b2233', 'Морський'], ['forest', '#10241a', 'Лісовий'], ['wine', '#2d1018', 'Винний'], ['light', '#f7f2ea', 'Світлий']];
const PARTS = [['isleClock', 'Годинник'], ['isleSeconds', 'Секунди'], ['isleWeather', 'Погода'], ['isleBattery', 'Батарея'], ['isleLyrics', 'Слова пісні'], ['isleShapes', 'Гучність і режими']];

export const isleView = ({ row, seg, sw }) => `
  <div class="istage" data-isle><b class="ipill"></b><div class="ihero" data-head="${pref('isleFace')}">${drawFace(pref('isleFace'))}</div><span class="iname"></span></div>
  <div class="isle-faces" role="group" aria-label="Персонаж" data-try="face">${Object.entries(FACES).map(([k, f]) => `<button type="button" data-pref="isleFace" data-v='"${k}"' aria-pressed="${pref('isleFace') === k}" aria-label="${f[0]}" title="${f[0]}"><i data-head="${k}">${drawFace(k)}</i></button>`).join('')}</div>
  <h3>Вигляд</h3>
  <div data-try="color">${row('Колір', '', `<div class="swatches"><button type="button" class="auto" data-pref="isleColor" data-v='"app"' aria-pressed="${pref('isleColor') === 'app'}">Як у додатку</button>${COLORS.map(([k, c, n]) => `<button type="button" data-pref="isleColor" data-v='"${k}"' style="background:${c}" aria-label="${n}" title="${n}" aria-pressed="${pref('isleColor') === k}"></button>`).join('')}</div>`, 'острівець фон тема чорний світлий')}</div>
  ${row('Розмір', '', seg('isleSize', [['small', 'Малий'], ['normal', 'Звичний'], ['big', 'Великий']]), 'острівець масштаб')}
  <div data-try="liquid">${row('Рідкий край', '', sw('isleLiquid'), 'острівець хвилі краплі анімація біт')}</div>
  ${row('Персонаж стежить за курсором', '', sw('isleEyes'), 'острівець маскот очі')}
  <h3>Що показувати</h3>
  <div class="set ipartset" data-words="острівець годинник секунди погода батарея слова пісні гучність"><span><b hidden>Що показувати</b></span><div class="iparts">${PARTS.map(([k, n]) => `<button type="button" class="chip" data-pref="${k}" data-v="${!pref(k)}" aria-pressed="${!!pref(k)}">${pref(k) ? icon('check', 15, 2.4) : icon('plus', 15, 2.2)}${n}</button>`).join('')}</div></div>
  <h3>Де показувати</h3>
  ${row('Поверх усіх програм', 'Вимкнути можеш лише ти. Скайнет сам острівець не ховає', sw('deskIsle'), 'острівець робочий стіл windows динамічний сховати')}
  ${row('Коли нічого не відбувається', 'Вимкни, і він з’являтиметься лише з подіями', sw('isle'), 'острівець сховати')}
  ${row('Ховати в іграх і фільмах', 'На весь екран. Верхній край екрана його повертає', sw('isleFull'), 'острівець гра фільм повний екран')}
  ${row('Лишати в іграх', 'Гра має йти «у вікні без рамок». В ексклюзивному повному екрані Windows нічого поверх не пускає', sw('isleGames'), 'острівець гра ігри поверх гри повний екран')}
  ${row('Лишати, коли вікно закрите', 'Вийти зовсім можна зі значка біля годинника', sw('stay'), 'трей закрити хрестик острівець фон працювати без вікна')}
  <h3>Коли наводиш</h3>
  ${row('Відкривати', '', seg('isleTab', [['home', 'Головну'], ['last', 'Останню вкладку']]), 'острівець вкладка')}
  ${row('Спершу плеєр, якщо грає музика', '', sw('isleMini'), 'острівець маленький плеєр')}`;

let live = [];
/** Puts the current choice on the stage and wakes the 3D heads of a freshly drawn page. */
export function isleStage(root) {
  const st = $('[data-isle]', root); if (!st) return;
  const color = COLORS.find((c) => c[0] === pref('isleColor')), now = new Date(), w = weather.now;
  const time = now.toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit', hour12: pref('hour12'), ...(pref('isleSeconds') ? { second: '2-digit' } : {}) });
  const pill = $('.ipill', st);
  pill.className = `ipill ${pref('isleSize')} ${pref('isleLiquid') ? 'wet' : ''} ${pref('isle') ? '' : 'rare'}`; pill.style.background = color?.[1] || ''; pill.style.color = color ? (color[0] === 'light' ? '#2a211a' : '#fff') : '';
  if (!$('[data-head]', pill)) pill.innerHTML = `<i data-head="${pref('isleFace')}">${drawFace(pref('isleFace'))}</i><span></span>`;
  $('span', pill).innerHTML = `${pref('isleClock') ? `<time>${time}</time>` : ''}${pref('isleWeather') && w ? `<u>${icon(w.icon || 'cloud', 15)}${esc(w.t)}°</u>` : ''}${pref('isleBattery') ? '<small>84%</small>' : ''}`;
  $('.iname', st).textContent = FACES[pref('isleFace')]?.[0] || '';
  if (st.dataset.on) return; st.dataset.on = 1;
  heads(root).then((l) => { live.forEach((h) => h.drop()); live = l; l.forEach((h) => { h.calm = calm(); if (h.from.closest('.ihero')) h.set(h.id, 'look'); }); });
  root.onpointermove = (e) => { if (!pref('isleEyes')) return; for (const h of live) { const r = h.from.getBoundingClientRect(); if (r.width) h.look(Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / 260)), Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / 220))); } };
}
