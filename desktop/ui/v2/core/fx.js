// Small movements that every tab shares. Nothing here runs by itself: it answers the pointer and tab changes.
import { $, calm as calmed } from './lib.js';

const CARDS = '.box,.story,.wgt,.card,.tile,.plug,.mode-card';

/** Pieces of a freshly opened tab rise one after another. The class leaves again, so redraws stay still. */
function enter(main) {
  if (calmed()) return;
  const page = main.firstElementChild;
  if (!page) return;
  [...page.children].forEach((c, i) => c.style.setProperty('--fx', Math.min(i, 8)));
  page.classList.add('fx-in');
  setTimeout(() => { page.classList.remove('fx-in'); [...page.children].forEach((c) => c.style.removeProperty('--fx')); }, 1100);
}

export function startFx() {
  const main = $('#main');
  let shown = '';
  new MutationObserver(() => {
    if (main.className.split(' ')[0] === shown || !main.firstElementChild) return;
    shown = main.className.split(' ')[0];
    enter(main);
  }).observe(main, { childList: true });
  let spot = null, frame = 0;
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const card = calmed() ? null : e.target.closest?.(CARDS);
      if (spot && spot !== card) spot.classList.remove('fx-spot');
      spot = card;
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--sx', `${e.clientX - r.left}px`);
      card.style.setProperty('--sy', `${e.clientY - r.top}px`);
      if (!card.classList.contains('fx-spot')) { // the light lies over whatever background the card already has
        card.style.setProperty('--obg', getComputedStyle(card).backgroundImage);
        card.classList.add('fx-spot');
      }
    });
  }, { passive: true });
  addEventListener('pointerdown', (e) => {
    if (calmed() || !e.target.closest?.('button,.btn,a.pill')) return;
    const r = document.createElement('i');
    r.className = 'fx-ripple';
    r.style.cssText = `left:${e.clientX}px;top:${e.clientY}px`;
    document.body.append(r);
    setTimeout(() => r.remove(), 600);
  });
}
