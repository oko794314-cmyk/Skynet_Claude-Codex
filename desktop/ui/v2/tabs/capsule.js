// «Капсула часу»: SkyNet buries the person's moments by itself and brings them up one day as a surprise.
import { $, icon, esc, store, uid, toast, on, sheet } from '../core/lib.js';
import { head, mascot } from '../core/page.js';
import { log } from '../core/log.js';

const DAY = 864e5;
const all = () => store.get('capsules', []);
const due = (c) => c.open <= Date.now();
const date = (t, year) => new Date(t).toLocaleDateString('uk', { day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) });

/* ---------- burying ---------- */
const WORTH = ['check', 'workflow', 'flame', 'clapperboard', 'wand-sparkles', 'house', 'pen-tool', 'gamepad-2', 'notebook-text'];
const ENOUGH = 4; // moments worth coming back to
function collect() {
  const mark = store.get('capsule-mark', 0), seen = new Set();
  const moments = log.all()
    .filter((e) => new Date(e.at) > mark && WORTH.includes(e.icon) && !/справа з плану/.test(e.text) && !seen.has(e.text) && seen.add(e.text))
    .map((e) => ({ at: e.at, text: e.text })).sort((a, b) => new Date(a.at) - new Date(b.at)).slice(-12);
  if (moments.length < ENOUGH || Date.now() - mark < DAY) return;
  // nobody knows the day, so it stays a surprise
  const open = Date.now() + (5 + Math.floor(Math.random() * 40)) * DAY;
  const kept = all().filter((c) => !(c.agent && /^auto-/.test(c.id) && !due(c))); // the old monthly draft: its moments are in this one
  if (store.set('capsules', [...kept, { id: uid(), title: `Моменти з ${date(moments[0].at)}`, agent: true, text: '', photo: '', made: Date.now(), open, moments }])) store.set('capsule-mark', Date.now());
}

/* ---------- the surprise ---------- */
function inside(c) {
  const moments = c.moments?.length ? `<ul class="moments">${c.moments.map((m) => `<li><small>${date(m.at)}</small>${esc(m.text)}</li>`).join('')}</ul>` : '';
  return `<p class="muted">Закопано ${date(c.made, true)}</p>${moments || `<p class="letter">${esc(c.text) || '(без тексту)'}</p>`}${c.photo ? `<img class="png" src="${c.photo}" alt="Фото з капсули">` : ''}${c.voice ? `<audio controls src="${c.voice}"></audio>` : ''}`;
}
function show(c, title, redraw) {
  sheet(title, (b, close) => {
    b.innerHTML = `${inside(c)}<button type="button" class="btn">${icon('trash-2', 17)}Прибрати капсулу</button>`;
    $('.btn', b).onclick = () => { store.set('capsules', all().filter((x) => x.id !== c.id)); close(); redraw?.(); toast('Капсулу прибрано', { label: 'Повернути', run: () => { store.set('capsules', [...all(), c]); redraw?.(); } }); };
  });
}
function surprise() {
  if (document.querySelector('dialog[open]')) return;
  const c = all().find((x) => due(x) && !x.seen);
  if (!c) return;
  store.set('capsules', all().map((x) => (x.id === c.id ? { ...x, seen: Date.now() } : x)));
  show(c, `Капсула для тебе: ${c.title}`);
  log.add('shovel', `Викопав капсулу «${c.title}»`);
}
on('log', collect);
setTimeout(collect, 0);
setTimeout(surprise, 4000);
setInterval(surprise, 15 * 60e3);

export const capsule = { mount(main) {
  let alive = true;
  function draw() {
    const l = all().sort((a, b) => (b.seen || 0) - (a.seen || 0) || a.made - b.made), H = Math.max(460, l.length * 92 + 90);
    main.innerHTML = `<div class="page capsule-page enter">${head('Я сам закопую.<br>Ти колись знаходиш', 'Складаю твої моменти в капсули. Коли настане час, одна вигулькне сама.')}
      <div class="ground" style="height:${H}px">${mascot(150)}${l.map((c, i) => `<button type="button" class="pod ${due(c) ? 'ready' : ''} ${c.agent ? 'agent' : ''}" data-id="${c.id}" style="--x:${[46, 12, 56, 8, 34][i % 5]}%;--y:${46 + i * 92}px;--i:${i};--r:${[-7, 5, -3, 8, -5][i % 5]}deg"><i></i><span><b>${due(c) ? esc(c.title) : 'Щось закопано'}</b><small>${due(c) ? 'Уже викопано' : 'Це сюрприз'}</small></span></button>`).join('') || '<p class="empty">Поки збираю першу. Вона з’явиться сама.</p>'}</div></div>`;
  }
  main.onclick = (e) => {
    const c = all().find((x) => x.id === e.target.closest('[data-id]')?.dataset.id); if (!c) return;
    if (!due(c)) return toast('Ще рано, це сюрприз');
    show(c, c.title, () => alive && draw());
  };
  draw();
  const offs = [on('log', () => setTimeout(() => alive && draw(), 0)), on('capsules', draw)];
  return () => { alive = false; offs.forEach((f) => f()); main.onclick = null; };
} };
