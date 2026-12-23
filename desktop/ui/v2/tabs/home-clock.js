// Four faces of the big clock: digits, hands, words, horizon.
import { $, pad } from '../core/lib.js';

const NOM = ['дванадцята', 'перша', 'друга', 'третя', 'четверта', 'п’ята', 'шоста', 'сьома', 'восьма', 'дев’ята', 'десята', 'одинадцята'];
const ACC = ['дванадцяту', 'першу', 'другу', 'третю', 'четверту', 'п’яту', 'шосту', 'сьому', 'восьму', 'дев’яту', 'десяту', 'одинадцяту'];
const N = ['', 'одна', 'дві', 'три', 'чотири', 'п’ять', 'шість', 'сім', 'вісім', 'дев’ять', 'десять', 'одинадцять', 'дванадцять', 'тринадцять', 'чотирнадцять', 'п’ятнадцять', 'шістнадцять', 'сімнадцять', 'вісімнадцять', 'дев’ятнадцять'];
const num = (n, one) => (n < 20 ? N[n] : ['двадцять', N[n - 20]].filter(Boolean).join(' ')).replace(/одна$/, one);

/** 18:42 -> [«за вісімнадцять», «сьома»], the second part is coloured. */
export function words(d) {
  const h = d.getHours() % 12, m = d.getMinutes(), next = (h + 1) % 12;
  if (!m) return ['рівно', NOM[h]];
  if (m === 15) return ['чверть на', ACC[next]];
  if (m === 30) return ['пів на', ACC[next]];
  if (m === 45) return ['за чверть', NOM[next]];
  return m < 30 ? [m === 1 ? 'хвилина на' : `${num(m, 'одна')} на`, ACC[next]] : [m === 59 ? 'за хвилину' : `за ${num(60 - m, 'одну')}`, NOM[next]];
}

export function drawClock(box, face, seconds) {
  const d = new Date(), key = face + seconds;
  if (box.dataset.k !== key) {
    box.dataset.k = key;
    box.className = `clock ${face}`;
    box.innerHTML = face === 'arrows'
      ? `<svg viewBox="0 0 200 200" aria-hidden="true"><circle class="rim" cx="100" cy="100" r="96"/>${Array.from({ length: 12 }, (_, i) => `<line class="tick ${i % 3 ? '' : 'q'}" x1="100" y1="13" x2="100" y2="${i % 3 ? 19 : 25}" transform="rotate(${i * 30} 100 100)"/>`).join('')}<line class="h" x1="100" y1="106" x2="100" y2="52"/><line class="m" x1="100" y1="108" x2="100" y2="28"/>${seconds ? '<line class="s" x1="100" y1="114" x2="100" y2="22"/>' : ''}<circle class="pin" cx="100" cy="100" r="5"/></svg>`
      : face === 'horizon' ? '<svg viewBox="0 0 220 130" aria-hidden="true"><path class="arc" d="M16 110A94 94 0 0 1 204 110"/><line class="land" x1="4" y1="110" x2="216" y2="110"/><circle class="sun" r="11"/></svg><b></b>'
      : face === 'words' ? '<span></span><b></b>' : `<span></span><b></b>${seconds ? '<small></small>' : ''}`;
  }
  const text = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (box.getAttribute('aria-label') !== text) box.setAttribute('aria-label', `${text}. Натисни, щоб змінити вигляд годинника`);
  if (face === 'arrows') {
    const m = d.getMinutes() + d.getSeconds() / 60;
    $('.h', box).style.transform = `rotate(${(d.getHours() % 12 + m / 60) * 30}deg)`;
    $('.m', box).style.transform = `rotate(${m * 6}deg)`;
    if (seconds) $('.s', box).style.transform = `rotate(${d.getSeconds() * 6}deg)`;
    return;
  }
  if (face === 'horizon') { // the sun crosses from 6 to 18, the moon the other half
    const h = d.getHours() + d.getMinutes() / 60, day = h >= 6 && h < 18, k = ((h - (day ? 6 : 18) + 24) % 24) / 12, a = Math.PI * (1 - k), sun = $('.sun', box);
    sun.setAttribute('cx', 110 + 94 * Math.cos(a)); sun.setAttribute('cy', 110 - 94 * Math.sin(a)); sun.classList.toggle('moon', !day);
    $('b', box).textContent = text;
    return;
  }
  const [a, b] = face === 'words' ? words(d) : [pad(d.getHours()), pad(d.getMinutes())];
  for (const [q, v] of [['span', a], ['b', b], ['small', pad(d.getSeconds())]]) {
    const el = $(q, box);
    if (!el || el.textContent === v) continue;
    const first = !el.textContent;
    el.textContent = v;
    if (!first && q !== 'small') el.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}
