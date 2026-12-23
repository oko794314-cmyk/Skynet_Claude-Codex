// The box of notes: a tray of cards drawn in thin lines, seen from above and to the side. The card
// under the pointer stands up and rises, the ones in front lean away from it and so do the ones behind.
// After the «Riffle» figure the person picked, drawn here with SVG and the cards of their own notes.
import { esc, calm, clamp } from '../core/lib.js';

const W = 184, H = 118, GAP = 27, SHOWN = 8, WALL = 34, C = .866;
const iso = (x, y, z) => [(x - y) * C, (x + y) * .5 - z];
const pts = (list) => list.map((p) => iso(...p).map((v) => v.toFixed(1)).join(',')).join(' ');
const poly = (list, cls) => `<polygon class="${cls}" points="${pts(list)}"/>`;
const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const spring = (t) => (t >= 1 ? 1 : 1 - Math.exp(-6.2 * t) * Math.cos(7.4 * t));

/** root gets the drawing. o: {open(id), peek(note|null)}. Returns {set(notes, currentId), destroy}. */
export function riffle(root, o) {
  root.innerHTML = '<svg class="riffle" viewBox="-240 -170 420 420" tabindex="0" role="listbox" aria-label="Коробочка з нотатками: стрілками перебирай, Enter відкриває"><g></g></svg>';
  const svg = root.firstElementChild, g = svg.firstElementChild;
  let list = [], at = null, pull = null, first = 0, raf = 0, cards = [], acc = 0, stamp = 0, lx = 0, ly = 0;

  const count = () => Math.min(SHOWN, list.length);
  const end = () => Math.max(3, count()) * GAP + 6;
  /** Where each card wants to be: [lean, lift]. */
  function goal(i) {
    if (pull === null) return [-.2, 0];
    if (i === pull) return [0, 46];
    const far = Math.abs(i - pull), lean = (i > pull ? .62 : -.5) * Math.max(.45, 1 - (far - 1) * .12);
    return [lean, 0];
  }
  function shape(c, i) {
    const y = 10 + i * GAP, s = Math.sin(c.lean), k = Math.cos(c.lean), z = 6 + c.lift;
    const P = (x, h) => [x, y + s * h, z + k * h];
    const tab = 14 + ((first + i) % 4) * 36;
    c.face.setAttribute('points', pts([P(0, 0), P(W, 0), P(W, H), P(tab + 52, H), P(tab + 46, H + 13), P(tab + 6, H + 13), P(tab, H), P(0, H)]));
    const [ex, ey] = iso(...P(0, H));
    c.text.setAttribute('transform', `matrix(${C},.5,${(C * s).toFixed(3)},${(k - .5 * s).toFixed(3)},${ex.toFixed(1)},${ey.toFixed(1)})`);
  }
  function move() {
    cancelAnimationFrame(raf);
    const t0 = performance.now(), from = cards.map((c) => [c.lean, c.lift]), to = cards.map((_, i) => goal(i));
    const step = (now) => {
      let busy = false;
      cards.forEach((c, i) => {
        const t = calm() ? 1 : clamp((now - t0 - Math.abs(i - (pull ?? i)) * 28) / 760, 0, 1), k = spring(t);
        if (t < 1) busy = true;
        c.lean = from[i][0] + (to[i][0] - from[i][0]) * k;
        c.lift = from[i][1] + (to[i][1] - from[i][1]) * k;
        shape(c, i);
      });
      if (busy) raf = requestAnimationFrame(step);
    };
    step(t0);
  }
  function build() {
    const Y = end(), x0 = -14, x1 = W + 14;
    const old = new Map(cards.map((c) => [c.id, c]));
    const seen = list.slice(first, first + count());
    g.innerHTML = poly([[x0, -10, 0], [x1, -10, 0], [x1, Y, 0], [x0, Y, 0]], 'floor')
      + poly([[x0, -10, 0], [x1, -10, 0], [x1, -10, WALL], [x0, -10, WALL]], 'wall') + poly([[x0, -10, 0], [x0, Y, 0], [x0, Y, WALL], [x0, -10, WALL]], 'wall')
      + seen.map((n, i) => `<g class="c ${n.id === at ? 'sel' : ''} ${n.dim ? 'dim' : ''}" data-i="${i}" role="option" aria-selected="${n.id === at}" aria-label="${esc(n.tab)}: ${esc(n.title || 'без назви')}"><polygon/><g><text class="tab" x="12" y="22">${esc(short(n.tab, 20))}</text><text x="12" y="42">${esc(short(n.title || 'Без назви', 24))}</text><path d="M12 56h120M12 68h96M12 80h108"/></g></g>`).join('')
      + poly([[x0, Y, 0], [x1, Y, 0], [x1, Y, WALL], [x0, Y, WALL]], 'front') + poly([[x1, -10, 0], [x1, Y, 0], [x1, Y, WALL], [x1, -10, WALL]], 'front side')
      + `<polygon class="slot" points="${pts([[W / 2 - 26, Y, 12], [W / 2 + 26, Y, 12], [W / 2 + 26, Y, 24], [W / 2 - 26, Y, 24]])}"/>`;
    cards = [...g.querySelectorAll('.c')].map((el, i) => {
      const was = old.get(seen[i].id);
      return { id: seen[i].id, el, face: el.firstElementChild, text: el.lastElementChild, lean: was?.lean ?? -.2, lift: was?.lift ?? 0 };
    });
    move();
  }
  function peek(i) {
    if (i === pull) return;
    pull = i;
    o.peek?.(i === null ? null : list[first + i]);
    move();
  }
  const home = () => { const i = list.findIndex((n) => n.id === at) - first; return i >= 0 && i < count() ? i : null; };
  function scroll(d) {
    const next = clamp(first + d, 0, Math.max(0, list.length - SHOWN));
    if (next === first) return;
    first = next; build();
  }

  // the card under the pointer: taken from where the pointer is, not from the moving shapes, so it cannot flicker
  svg.onpointermove = (e) => {
    if (e.pointerType === 'touch' || !count()) return;
    const m = svg.getScreenCTM().inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    const hit = e.target.closest?.('.c');
    if (hit && +hit.dataset.i !== pull) {
      // a card that has just moved under a still pointer must not take over: only a moving pointer picks
      if (Math.hypot(p.x - lx, p.y - ly) < 4) return;
      lx = p.x; ly = p.y;
      peek(+hit.dataset.i);
    }
  };
  svg.onpointerleave = () => peek(home());
  svg.onclick = (e) => {
    const hit = e.target.closest('.c'), i = hit ? +hit.dataset.i : pull;
    if (i !== null && list[first + i]) { peek(i); o.open(list[first + i].id); }
  };
  svg.addEventListener('wheel', (e) => {
    if (list.length <= SHOWN) return;
    e.preventDefault();
    acc += e.deltaY;
    if (Math.abs(acc) > 40 && e.timeStamp - stamp > 90) { scroll(Math.sign(acc)); acc = 0; stamp = e.timeStamp; }
  }, { passive: false });
  svg.onkeydown = (e) => {
    const d = { ArrowUp: -1, ArrowLeft: 1, ArrowDown: 1, ArrowRight: -1 }[e.key];
    if (d) {
      e.preventDefault();
      let i = (pull ?? home() ?? 0) + d;
      if (i < 0) { scroll(-1); i = 0; } else if (i >= count()) { scroll(1); i = count() - 1; }
      pull = null; peek(i);
    } else if ((e.key === 'Enter' || e.key === ' ') && pull !== null) { e.preventDefault(); o.open(list[first + pull].id); }
    else if (e.key === 'Escape') peek(home());
  };
  return {
    set(notes, current) {
      const moved = current !== at;
      list = notes; at = current;
      const i = list.findIndex((n) => n.id === at);
      first = clamp(first, 0, Math.max(0, list.length - SHOWN));
      if (moved && i >= 0 && (i < first || i >= first + SHOWN)) first = clamp(i - 3, 0, Math.max(0, list.length - SHOWN));
      pull = home();
      build();
    },
    destroy: () => cancelAnimationFrame(raf),
  };
}
