// «Свічка»: a timer that burns down; blow it out.
import { $, $$, store, toast, on, pad, dayKey, icon } from '../core/lib.js';
import { head, btn } from '../core/page.js';
import { timer } from '../core/timer.js';
import { flame } from '../core/flame.js';
import { log } from '../core/log.js';
import { tasks } from '../core/tasks.js';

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
  main.innerHTML = `<div class="page soul candle-page">${head('Свічка', 'Поки горить свічка, нічого не відволікає. Задуй її, і таймер зупиниться.')}<div class="stage"><div class="txt"><p class="what"></p><div class="time"></div><div class="chips-row">${[5, 10, 20, 45].map((m) => `<button type="button" class="chip" data-min="${m}">${m} хв</button>`).join('')}</div><div class="chips-row">${btn('Запалити', 'flame', 'data-k="lit"', true)}${btn('+10 хв', 'plus', 'data-k="more"')}${btn('Задути мікрофоном', 'mic', 'data-k="mic"')}</div></div>
    <button type="button" class="wax" aria-label="Задути свічку" data-k="blow"><i class="stick"><em></em><em></em><em></em></i><i class="plate"></i><canvas class="fire" aria-hidden="true"></canvas></button><ol class="scale"></ol>
    <div class="amb">${[['rain', 'cloud-rain', 'Дощ'], ['fire', 'flame', 'Камін'], ['cafe', 'coffee', 'Кав’ярня']].map(([k, i, n]) => `<button type="button" data-amb="${k}"><i>${icon(i, 24)}</i><span>${n}</span></button>`).join('')}</div></div></div>`;
  const wax = $('.wax', main), fire = flame($('.fire', main));
  const draw = () => {
    const lit = timer.on, left = lit ? timer.left : mins * 60, frac = lit ? left / timer.total : 1;
    $('.time', main).textContent = timer.text(left);
    const total = Math.round((lit ? timer.total : mins * 60) / 60), now = Math.ceil(left / 60);
    $('.scale', main).innerHTML = [1, .75, .5, .25].map((f, k) => `<li class="${lit ? now <= total * f && now > total * (f - .25) ? 'now' : '' : k ? '' : 'now'}">${Math.max(1, Math.round(total * f))}${k ? '' : ' хв'}</li>`).join('') + '<li>перерва</li>';
    const d = new Date(), hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`, open = tasks.of(dayKey()).filter((t) => !t.done), next = open.find((t) => t.time >= hhmm) || open[0];
    $('.what', main).textContent = next ? next.title : 'Один таймер на одну справу';
    wax.classList.toggle('lit', lit && !timer.paused);
    fire.set(lit && !timer.paused);
    wax.style.setProperty('--h', `${70 + frac * 200}px`);
    $('[data-k=lit]', main).innerHTML = lit ? `${icon('wind', 18)}Задути` : `${icon('flame', 18)}Запалити`;
    $$('[data-min]', main).forEach((b) => b.setAttribute('aria-pressed', !lit && +b.dataset.min === mins));
    $$('[data-amb]', main).forEach((b) => b.setAttribute('aria-pressed', amb?.kind === b.dataset.amb));
  };
  const blow = () => { if (!timer.on) return; timer.stop(); fire.set(false); fire.puff(); log.add('flame', 'Задув свічку'); draw(); };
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
  return () => { clearInterval(t); off(); fire.stop(); stopMic(); main.onclick = null; };
} };
