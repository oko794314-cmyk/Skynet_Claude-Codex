// Winter on the phone: the same snow as over the desktop (ui/skynet-snow.js), and a string of lights with toys on Home.
// It always falls behind the content: on Home it lies on the upper edges of the cards and can be brushed off with a finger, in the chat it rests.
import { $, $$, on, calm } from '../core/lib.js';
import { pref } from '../core/prefs.js';
import { snowing } from '../core/snow.js';

const TOYS = [['star', 13, 40], ['ball', 28, 48], ['gold', 87, 52]]; // which toy, how far along the string, its size
const SAG = 34; // how low the string hangs, in px
const HUES = ['#ffd98a', '#ff9d7a', '#c9a7ff', '#9fe0c4'];

export const toysOn = () => pref('toys') && snowing('winter');
/** The string under the first card of Home. */
export function toys() {
  if (!toysOn()) return '';
  const y = (x) => 4 + SAG * 4 * (x / 100) * (1 - x / 100), { byId, url } = globalThis.SkynetOrnaments;
  const lamps = Array.from({ length: 15 }, (_, i) => { const x = 3 + i * 6.7; return `<i style="left:${x}%;top:${y(x).toFixed(1)}px;--c:${HUES[i % 4]};--d:-${(i * 1.3 % 4).toFixed(1)}s"></i>`; }).join('');
  const hang = TOYS.map(([id, x, size], i) => `<button type="button" tabindex="-1" data-toy style="left:${x}%;top:${(y(x) + 1).toFixed(1)}px;width:${size}px;--d:-${i * 1.4}s"><img src="${url(byId[id])}" alt=""></button>`).join('');
  return `<div class="toys" aria-hidden="true"><svg viewBox="0 0 100 ${SAG + 8}" preserveAspectRatio="none"><path d="M0 4Q50 ${4 + SAG * 2} 100 4"/></svg>${lamps}${hang}</div>`;
}
document.addEventListener('click', (e) => { // a touched toy swings
  const t = e.target.closest('[data-toy]'); if (!t || calm()) return;
  t.firstElementChild.animate([0, 26, -20, 13, -8, 4, 0].map((a) => ({ rotate: `${a}deg` })), { duration: 1900, easing: 'ease-out' });
  navigator.vibrate?.(8);
});

export function startWinter() {
  const box = document.createElement('div'), html = document.documentElement;
  box.id = 'snow'; box.setAttribute('aria-hidden', 'true'); box.innerHTML = '<canvas></canvas><canvas></canvas>';
  let show = null, tab = 'home', charging = false, soon = 0, moved = 0, keys = false;
  /** Where a thing stays on the screen. Not getBoundingClientRect: while a section slides in, that tells where the thing flies by. */
  const spot = (q) => {
    const e = $(q), main = $('#main'); if (!e?.offsetWidth) return null;
    let x = 0, y = 0; for (let n = e; n; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
    if (main.contains(e) && main !== e) { x -= main.scrollLeft; y -= main.scrollTop; }
    return { x, y, w: e.offsetWidth, h: e.offsetHeight, round: Math.min(parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0, e.offsetHeight / 2) };
  };
  let told = '';
  /** The cards the snow lies on, by a number of their own. It lies on the straight part of an edge, not over the round corners. */
  const cards = () => {
    if (!show) return;
    const words = spot('#main .greet') || spot('#main .ph'), fall = $('canvas+canvas', box), [a, b] = words ? [Math.max(0, words.y - 6), words.y + words.h + 4] : [0, 0];
    const list = (tab === 'home' ? [['#bar', 3], ['.next', 1], ['.line', 2]] : []).flatMap(([q, id]) => { const r = spot(q), in_ = r && r.round * .62; return r ? [[id, r.x + in_, r.y, r.w - in_ * 2, r.h]] : []; });
    const now = JSON.stringify([a, b, list]); if (now === told) return; told = now;
    const mask = b > 0 ? `linear-gradient(#000 ${a - 22}px,#0000 ${a}px,#0000 ${b}px,#000 ${b + 22}px)` : ''; // no flake behind a heading
    fall.style.webkitMaskImage = mask; fall.style.maskImage = mask; // an older WebView knows only the first name
    show.windows(list);
  };
  const later = () => { if (!show || box.hidden) return; clearTimeout(soon); soon = setTimeout(cards, 60); };
  const sizes = new ResizeObserver(later);
  // a section slides in: where a card is seen halfway is not where it stays
  for (const e of ['animationend', 'transitionend']) document.addEventListener(e, (x) => { if (x.target.closest?.('#main')) later(); }, true);
  setInterval(() => { if (show && !box.hidden && !document.hidden && tab === 'home') cards(); }, 900); // weather, a new version, a font: things move without a word
  const along = () => { if (show && !box.hidden && tab !== 'chat') moved ||= requestAnimationFrame(() => { moved = 0; cards(); }); };
  function apply() {
    const yes = snowing(pref('snow')) && !calm();
    if (yes && !show) { document.body.append(box); show = globalThis.SkynetSnowDraw(...$$('canvas', box)); show.saving(!charging); }
    box.hidden = !yes;
    if (!show) return;
    told = '';
    show.set({ amount: pref('snowAmount'), over: false });
    box.classList.toggle('back', tab !== 'home');
    box.classList.toggle('still', tab === 'chat' || keys);
    show.rest(!yes || tab === 'chat' || keys || document.hidden);
    sizes.disconnect(); if (tab === 'home') $$('.ph-home,.next,.line').forEach((x) => sizes.observe(x));
    later();
  }
  on('tab', (id) => { tab = id; apply(); });
  on('prefs', (k) => { if (['*', 'snow', 'snowAmount', 'motion'].includes(k)) apply(); });
  document.addEventListener('visibilitychange', apply);
  new MutationObserver(() => { const now = html.classList.contains('ph-keys'); if (now !== keys) { keys = now; apply(); } }).observe(html, { attributes: true, attributeFilter: ['class'] });
  addEventListener('scroll', along, { capture: true, passive: true });
  const brush = (p) => { if (show && tab === 'home' && !box.hidden) show.cursor(p.clientX, p.clientY); };
  addEventListener('pointermove', brush, { passive: true });
  addEventListener('touchmove', (e) => brush(e.touches[0]), { passive: true }); // while the page scrolls there are no pointer events
  // 30 frames a second from the battery, 60 on the charger
  navigator.getBattery?.().then((b) => { const look = () => { charging = b.charging; show?.saving(!charging); }; b.addEventListener('chargingchange', look); look(); }).catch(() => {});
  apply();
}
