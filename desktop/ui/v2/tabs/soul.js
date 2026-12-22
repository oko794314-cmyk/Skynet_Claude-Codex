// «Для душі»: a vinyl record, a candle timer, a time capsule you bury.
import { $, $$, icon, esc, store, uid, toast, on, clamp, pad, plural, sheet, shrinkImage, dayKey } from '../core/lib.js';
import { head, btn, mascot, choose } from '../core/page.js';
import { music } from '../core/music.js';
import { timer, beep } from '../core/timer.js';
import { levels } from '../core/sound.js';
import { log } from '../core/log.js';

const clock = (s) => `${pad(Math.floor(s / 60))}:${pad(Math.floor(s % 60))}`;

/* ---------- Музика: spin the record to wind the song ---------- */
export const musicTab = { mount(main) {
  const likes = () => store.get('likes', []);
  main.innerHTML = `<div class="page soul vinyl-page">${head('<span class="t"></span>', 'Крути платівку, щоб перемотати.')}<div class="deck"><div class="turntable"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48" class="rail"/><circle cx="50" cy="50" r="48" class="prog"/></svg><div class="vinyl" role="slider" tabindex="0" aria-label="Перемотати пісню"><div class="label"><b></b><small></small></div></div><i class="arm"></i></div>
    <div class="side"><label class="lab">Гучність<input type="range" class="vol" min="0" max="100"></label><div class="ctl"><button type="button" class="round" data-m="prev" aria-label="Попередня">${icon('skip-back', 24)}</button><button type="button" class="go" data-m="toggle"></button><button type="button" class="round" data-m="next" aria-label="Наступна">${icon('skip-forward', 24)}</button><button type="button" class="round like" data-m="like" aria-label="Подобається">${icon('heart', 22)}</button></div><p class="muted hint"></p></div></div></div>`;
  const v = $('.vinyl', main), vol = $('.vol', main), R = 2 * Math.PI * 48;
  let angle = 0, last = performance.now(), raf, spinning = false, was = '';
  function frame(t) {
    const n = music.now, dt = t - last; last = t;
    if (n?.playing && !spinning && !matchMedia('(prefers-reduced-motion:reduce)').matches) angle += dt * .03;
    v.style.rotate = `${angle}deg`;
    const frac = n?.duration ? music.position / n.duration : 0;
    $('.prog', main).style.strokeDasharray = `${frac * R} ${R}`;
    $('.label small', main).textContent = n ? clock(music.position) : '';
    const k = `${n?.title}${n?.playing}${n?.cover}${likes().length}`;
    if (k !== was) {
      was = k;
      $('.t', main).textContent = n?.title || 'Тихо';
      $('.label b', main).textContent = n?.title || 'Тихо';
      $('.label', main).style.backgroundImage = n?.cover ? `url("${n.cover}")` : '';
      $('[data-m=toggle]', main).innerHTML = icon(n?.playing ? 'pause' : 'play', 28, 2.2);
      $('[data-m=toggle]', main).setAttribute('aria-label', n?.playing ? 'Пауза' : 'Грати');
      $('.arm', main).classList.toggle('on', !!n?.playing);
      $('.like', main).setAttribute('aria-pressed', likes().includes(n?.title));
      $('.hint', main).textContent = n ? (music.canSeek ? 'Це проба звуку. У додатку тут те, що грає на комп’ютері.' : n.artist || '') : 'Увімкни щось на комп’ютері';
    }
    if (!vol.matches(':active')) { vol.value = levels.get('volume'); vol.style.setProperty('--v', `${vol.value}%`); }
    raf = requestAnimationFrame(frame);
  }
  vol.oninput = () => { levels.set('volume', +vol.value); vol.style.setProperty('--v', `${vol.value}%`); };
  v.onpointerdown = (e) => {
    e.preventDefault(); v.setPointerCapture(e.pointerId); spinning = true;
    const r = v.getBoundingClientRect(), a = (ev) => Math.atan2(ev.clientY - r.top - r.height / 2, ev.clientX - r.left - r.width / 2) * 180 / Math.PI;
    let prev = a(e), pos = music.position;
    v.onpointermove = (ev) => { let d = a(ev) - prev; if (d > 180) d -= 360; if (d < -180) d += 360; prev = a(ev); angle += d; pos = clamp(pos + d / 12, 0, music.now?.duration || 0); $('.label small', main).textContent = clock(pos); };
    v.onpointerup = v.onpointercancel = () => { v.onpointermove = null; spinning = false; if (music.canSeek) music.seek(pos); else toast('Перемотка чужої пісні тут не працює'); };
  };
  v.onkeydown = (e) => { const d = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0; if (d && music.canSeek) { e.preventDefault(); music.seek(clamp(music.position + d, 0, music.now.duration)); } };
  main.onclick = (e) => {
    const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return;
    if (m === 'like') { const t = music.now?.title; if (!t) return; const l = likes(); store.set('likes', l.includes(t) ? l.filter((x) => x !== t) : [...l, t]); toast(l.includes(t) ? 'Прибрав із улюблених' : 'Додав в улюблені'); } else music[m]();
  };
  raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); main.onclick = null; };
} };

/* ---------- Свічка: a timer that burns down; blow it out ---------- */
let amb = null;
function ambient(kind) {
  if (amb) { amb.stop(); const was = amb.kind; amb = null; if (was === kind) return; }
  if (!kind) return;
  try {
    const ctx = new AudioContext(), len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1; last = (last + .02 * w) / 1.02;
      d[i] = kind === 'rain' ? w * .12 + (Math.random() < .0008 ? w * .7 : 0) : kind === 'fire' ? last * 1.6 + (Math.random() < .0004 ? w * .9 : 0) : last * 2.2 + Math.sin(i / 90) * .004 + (Math.random() < .00005 ? .5 : 0);
    }
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = buf; s.loop = true; f.type = 'lowpass'; f.frequency.value = kind === 'rain' ? 5000 : kind === 'fire' ? 1800 : 900; g.gain.value = .5;
    s.connect(f).connect(g).connect(ctx.destination); s.start();
    amb = { kind, stop: () => ctx.close() };
  } catch { toast('Цей браузер не дає грати звук'); }
}
export const candle = { mount(main) {
  let mins = store.get('candle', 20), mic = null;
  main.innerHTML = `<div class="page soul candle-page">${head('Свічка', 'Поки горить свічка, нічого не відволікає. Задуй її, і таймер зупиниться.')}<div class="stage"><div class="txt"><div class="time"></div><div class="chips-row">${[5, 10, 20, 45].map((m) => `<button type="button" class="chip" data-min="${m}">${m} хв</button>`).join('')}</div><div class="chips-row">${btn('Запалити', 'flame', 'data-k="lit"', true)}${btn('+10 хв', 'plus', 'data-k="more"')}${btn('Задути мікрофоном', 'mic', 'data-k="mic"')}</div></div>
    <button type="button" class="wax" aria-label="Задути свічку" data-k="blow"><i class="flame"></i><i class="smoke"></i><i class="stick"></i><i class="plate"></i></button>
    <div class="amb">${[['rain', 'cloud-rain', 'Дощ'], ['fire', 'flame', 'Камін'], ['cafe', 'coffee', 'Кав’ярня']].map(([k, i, n]) => `<button type="button" data-amb="${k}">${icon(i, 24)}<span>${n}</span></button>`).join('')}</div></div></div>`;
  const wax = $('.wax', main);
  const draw = () => {
    const lit = timer.on, left = lit ? timer.left : mins * 60, frac = lit ? left / timer.total : 1;
    $('.time', main).textContent = timer.text(left);
    wax.classList.toggle('lit', lit && !timer.paused);
    wax.style.setProperty('--h', `${60 + frac * 170}px`);
    $('[data-k=lit]', main).innerHTML = lit ? `${icon('wind', 18)}Задути` : `${icon('flame', 18)}Запалити`;
    $$('[data-min]', main).forEach((b) => b.setAttribute('aria-pressed', !lit && +b.dataset.min === mins));
    $$('[data-amb]', main).forEach((b) => b.setAttribute('aria-pressed', amb?.kind === b.dataset.amb));
  };
  const blow = () => { if (!timer.on) return; timer.stop(); wax.classList.add('puff'); setTimeout(() => wax.classList.remove('puff'), 1400); log.add('flame', 'Задув свічку'); draw(); };
  const stopMic = () => { if (!mic) return; mic.stream.getTracks().forEach((t) => t.stop()); clearInterval(mic.t); mic.ctx.close(); mic = null; };
  async function listen() {
    if (mic) { stopMic(); toast('Мікрофон вимкнено'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), ctx = new AudioContext(), an = ctx.createAnalyser(), data = new Uint8Array(an.fftSize);
      ctx.createMediaStreamSource(stream).connect(an);
      mic = { stream, ctx, t: setInterval(() => { an.getByteTimeDomainData(data); if (Math.sqrt(data.reduce((s, v) => s + (v - 128) ** 2, 0) / data.length) > 30) { blow(); stopMic(); } }, 100) };
      toast('Слухаю. Подуй у мікрофон');
    } catch { toast('Мікрофон тут недоступний. Натисни на свічку'); }
  }
  main.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.min) { mins = +b.dataset.min; store.set('candle', mins); if (timer.on) timer.start(mins * 60); }
    else if (b.dataset.k === 'lit' || b.dataset.k === 'blow') { if (timer.on) blow(); else { timer.start(mins * 60); log.add('flame', `Свічка на ${mins} хв`); } }
    else if (b.dataset.k === 'more') { if (timer.on) timer.start(timer.left + 600); else { mins = Math.min(180, mins + 10); store.set('candle', mins); } }
    else if (b.dataset.k === 'mic') listen();
    else if (b.dataset.amb) ambient(b.dataset.amb);
    draw();
  };
  draw();
  const t = setInterval(draw, 500), off = on('timer', draw);
  return () => { clearInterval(t); off(); stopMic(); main.onclick = null; };
} };

/* ---------- Капсула часу: the deeper it is buried, the later it opens ---------- */
const WHEN = [['Через тиждень', 7], ['Через місяць', 30], ['Через пів року', 182], ['Через рік', 365], ['Через 5 років', 1826]];
export const capsule = { mount(main) {
  const all = () => store.get('capsules', []);
  const left = (c) => Math.ceil((c.open - Date.now()) / 864e5);
  function draw() {
    const l = all().sort((a, b) => a.open - b.open);
    main.innerHTML = `<div class="page soul capsule-page">${head('Чим глибше закопав, тим пізніше відкриється', 'Лист, фото або просто думка собі в майбутнє.', btn('Закопати капсулу', 'shovel', 'data-c="new"', true))}
      <div class="ground">${mascot(130)}${l.map((c, i) => `<button type="button" class="pod ${left(c) <= 0 ? 'ready' : ''}" data-id="${c.id}" style="--x:${[18, 62, 34, 70, 12][i % 5]}%"><i></i><span><b>${esc(c.title)}</b><small>${left(c) <= 0 ? 'Можна відкрити' : `через ${left(c)} ${plural(left(c), 'день', 'дні', 'днів')}`}</small></span></button>`).join('') || '<p class="muted empty">Поки порожньо. Закопай першу капсулу.</p>'}</div></div>`;
  }
  function bury() {
    let photo = '';
    sheet('Що покласти в капсулу', (b, close) => {
      b.innerHTML = `<form><input class="field" name="t" maxlength="40" required placeholder="Назва, наприклад «Коли здам сесію»" aria-label="Назва"><textarea class="field" name="x" rows="4" placeholder="Лист собі" aria-label="Лист"></textarea><label class="btn">${icon('image-plus', 18)}<span>Додати фото</span><input type="file" accept="image/*" hidden></label><label class="lab">Коли відкрити<select class="field" name="d">${WHEN.map(([n, d]) => `<option value="${d}">${n}</option>`).join('')}</select></label><button class="btn main">Закопати</button></form>`;
      $('[type=file]', b).onchange = async (e) => { try { photo = await shrinkImage(e.target.files[0], 800); $('label.btn span', b).textContent = 'Фото додано'; } catch { toast('Це фото не відкрилося'); } };
      $('form', b).onsubmit = (e) => { e.preventDefault(); const f = e.target, c = { id: uid(), title: f.t.value.trim(), text: f.x.value, photo, made: Date.now(), open: Date.now() + f.d.value * 864e5 }; if (!c.title) return; if (!store.set('capsules', [...all(), c])) return toast('Фото завелике, капсула не збереглася'); log.add('shovel', `Закопав капсулу «${c.title}»`); close(); draw(); };
    });
  }
  main.onclick = (e) => {
    if (e.target.closest('[data-c=new]')) return bury();
    const id = e.target.closest('[data-id]')?.dataset.id; if (!id) return;
    const c = all().find((x) => x.id === id);
    sheet(c.title, (b, close) => {
      const d = (t) => new Date(t).toLocaleDateString('uk', { day: 'numeric', month: 'long', year: 'numeric' });
      b.innerHTML = `${left(c) > 0 ? `<p>Ще спить. Відкриється ${d(c.open)}.</p>` : `<p class="muted">Закопано ${d(c.made)}</p><p class="letter">${esc(c.text) || '(без тексту)'}</p>${c.photo ? `<img class="png" src="${c.photo}" alt="Фото з капсули">` : ''}`}<button type="button" class="btn">${icon('trash-2', 17)}Прибрати капсулу</button>`;
      $('button', b).onclick = () => { store.set('capsules', all().filter((x) => x.id !== id)); close(); draw(); toast('Капсулу прибрано', { label: 'Повернути', run: () => { store.set('capsules', [...all(), c]); draw(); } }); };
    });
  };
  draw();
  return () => { main.onclick = null; };
} };
