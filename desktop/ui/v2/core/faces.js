// Who lives in the island: our own eight, in 3D (cast.js, built from desktop/mascot/src/cast.js). Until it loads, or where
// there is no WebGL, the same ones are drawn flat here, with the same looks and moods.

// id: [name, body, centre x, centre y and size of the face, colour of the face]
export const FACES = {
  sky: ['Скай', '<path d="M20 2.5c8.500 0 14 6.500 14.500 16 .3 6-1.500 12.500-4 17.500H9.500C7 31 5.200 24.500 5.500 18.500 6 9 11.500 2.500 20 2.500z" fill="var(--c1,#7c62b8)"/><path d="M20 2.500c-3 3-9.500 6-10.500 16-.5 6 .5 12 2.500 17.500H9.500C7 31 5.200 24.500 5.500 18.500 6 9 11.500 2.500 20 2.500z" fill="#fff" opacity=".13"/><path d="M20 9c6 0 9.500 5 9.500 11.500S26 33 20 33s-9.500-6-9.500-12.500S14 9 20 9z" fill="#17111f"/><circle cx="20" cy="36" r="2.300" fill="#f0b486"/>', 20, 20.5, 0.72, '#ffe2a8'],
  eyes: ['Очі', '', 20, 19.5, 1.1, '#fff6ea'],
  moon: ['Місяць', '<path d="M27.500 4.500A16 16 0 1 0 35.500 24 13 13 0 0 1 27.500 4.500z" fill="#f4dfae"/><circle cx="11" cy="27" r="2" fill="#dcc288"/><circle cx="19" cy="32.500" r="1.400" fill="#dcc288"/><circle cx="33" cy="10" r="1.200" fill="#fff"/><circle cx="36" cy="15.500" r=".8" fill="#fff"/>', 15, 20, 0.6, '#5a4522'],
  owl: ['Сова', '<path d="M8 5.500 14 9a17 17 0 0 1 12 0l6-3.500c1.500 4 2 8 2 13C34 29 28 36 20 36S6 29 6 18.500c0-5 .5-9 2-13z" fill="#a97c55"/><path d="M12 24c3 2.500 13 2.500 16 0 0 6-3 10-8 10s-8-4-8-10z" fill="#e6cba5"/><circle cx="13.800" cy="17.500" r="6.200" fill="#f6e8d0"/><circle cx="26.200" cy="17.500" r="6.200" fill="#f6e8d0"/><path d="m18.200 21 1.800 3.500 1.800-3.500z" fill="#f0a24e"/>', 20, 17.5, 1.08, '#2c1d12'],
  shroom: ['Гриб', '<path d="M13 21h14c0 6 2 9 1 13-1 2.500-15 2.500-16 0-1-4 1-7 1-13z" fill="#f3e3cb"/><path d="M20 3.500c9.500 0 16 7 16.500 15.500.1 2.500-7 4-16.500 4S3.400 21.500 3.500 19C4 10.500 10.500 3.500 20 3.500z" fill="#d9614f"/><circle cx="12.500" cy="13" r="2.600" fill="#fbe9d6"/><circle cx="22" cy="8.500" r="2" fill="#fbe9d6"/><circle cx="29" cy="15" r="2.800" fill="#fbe9d6"/>', 20, 28, 0.55, '#4a2f20'],
  cactus: ['Кактус', '<path d="M13.500 13a6.500 6.500 0 0 1 13 0v15h-13z" fill="#5fa777"/><path d="M13.500 23H10a4 4 0 0 1-4-4v-3a2 2 0 0 1 4 0v2.500h3.500zM26.500 20H30v-4a2 2 0 0 1 4 0v4a4 4 0 0 1-4 4h-3.500z" fill="#5fa777"/><path d="M11 28h18l-1.500 8h-15z" fill="#c9774f"/><path d="M10 26.500h20V30H10z" fill="#dc8b60"/><circle cx="20" cy="6" r="2.500" fill="#f3a3b5"/>', 20, 17, 0.52, '#173422'],
  lamp: ['Ліхтар', '<path d="M15 5.500a5 5 0 0 1 10 0" fill="none" stroke="#c9a06b" stroke-width="2"/><path d="M12 8h16l2 4H10z" fill="#c9a06b"/><rect x="11" y="12" width="18" height="20" rx="4" fill="#ffd98a"/><rect x="11" y="12" width="18" height="20" rx="4" fill="#ffb65c" opacity=".45"/><path d="M10 32h20l-2 4H12z" fill="#c9a06b"/>', 20, 21.5, 0.6, '#5b3413'],
  cloud: ['Хмарка', '<path d="M11 32a8 8 0 0 1-1.200-15.900A10.500 10.500 0 0 1 30 14.500 8.800 8.800 0 0 1 29.500 32z" fill="#dfe8f5"/><path d="M11 32a8 8 0 0 1-7.600-5.500C10 29 30 29.500 36.500 26.500A8.800 8.800 0 0 1 29.500 32z" fill="#b9c8e2"/>', 20, 23, 0.68, '#33415f'],
};

// the face in each mood, drawn around 0,0: eyes are looked with (they follow the cursor), the rest stays
const eye = (x, w, h) => `<rect class="eye" x="${x - w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${w / 2}"/>`;
const arc = (d, w = 2.4) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round"/>`;
const MOOD = {
  calm: `<g class="look">${eye(-6, 4.4, 7.6)}${eye(6, 4.4, 7.6)}</g>`,
  think: `<g class="look up">${eye(-6, 4.4, 6.6)}${eye(6, 4.4, 6.6)}</g><g class="dots"><circle cx="-4.500" cy="-9" r="1.400"/><circle cy="-10.500" r="1.400"/><circle cx="4.500" cy="-9" r="1.400"/></g>`,
  glad: `${arc('M-9.500 2q3.500-6 7 0M2.500 2q3.500-6 7 0')}${arc('M-2.800 6q2.800 2.800 5.600 0', 1.8)}`,
  alarm: `<g class="look">${eye(-6, 5.6, 9)}${eye(6, 5.6, 9)}</g><circle cy="8.500" r="1.800"/>`,
  ask: `<g class="look">${eye(-6, 4.4, 8.4)}${eye(6, 4.4, 5)}</g>${arc('M-8.500-7.500q2.500-2 5-.5', 1.6)}`,
  music: `${arc('M-9 0h6M3 0h6')}${arc('M-2.500 5q2.500 2.500 5 0', 1.8)}`,
  sleep: `${arc('M-9 0q3 2.500 6 0M3 0q3 2.500 6 0', 2)}`,
  look: `<g class="look">${eye(-6, 5, 8)}${eye(6, 5, 8)}</g>${arc('M-2.200 7q2.200 1.600 4.400 0', 1.6)}`,
};

let cast = null;
/** The 3D module, or null where it cannot work. */
export const solid = () => (cast ??= import('./cast.js').then((m) => (m.Head.ok ? m : null)).catch(() => null));

export class Face {
  constructor(size = 30, zoom = 1) {
    this.el = document.createElement('span'); this.el.className = 'face'; this.el.setAttribute('aria-hidden', 'true'); this.el.style.setProperty('--sz', `${size}px`);
    this.id = 'sky'; this.mood = ''; this.set('sky', 'calm');
    solid().then((m) => { if (!m) return; const h = new m.Head(size, this.id, zoom); h.set(this.id, this.mood); h.calm = !!this.calm; this.el.classList.add('solid'); this.el.replaceChildren(h.el); this.head = h; });
  }
  set(id = this.id, mood = this.mood) {
    if (!FACES[id]) id = 'sky';
    if (id === this.id && mood === this.mood) return;
    if (this.head) { this.id = id; this.mood = mood; this.el.dataset.mood = mood; this.head.set(id, mood); return; }
    const [, body, x, y, k, ink] = FACES[id], turned = id !== this.id;
    if (turned || !this.el.firstChild) this.el.innerHTML = `<svg viewBox="0 0 40 40"><g class="bodyg">${body}</g><g transform="translate(${x} ${y}) scale(${k})"><g class="fc" style="color:${ink}" fill="currentColor"></g></g></svg>`;
    this.el.querySelector('.fc').innerHTML = MOOD[mood] || MOOD.calm;
    this.el.dataset.mood = mood; this.id = id; this.mood = mood;
  }
  /** Where the cursor is from here, -1..1. */
  look(x, y) { if (this.head) return this.head.look(x, y); this.el.style.setProperty('--lx', x.toFixed(2)); this.el.style.setProperty('--ly', y.toFixed(2)); }
}

/** Real heads in place of the still pictures `[data-head]` of a page. Returns them; they go away with their canvas. */
export async function heads(root, zoom = 1) {
  const m = await solid(), out = []; if (!m) return out;
  for (const el of root.querySelectorAll('[data-head]')) { const h = new m.Head(el.clientWidth || 46, el.dataset.head, zoom); el.replaceChildren(h.el); h.from = el; out.push(h); }
  const gone = setInterval(() => { if (out.some((h) => h.el.isConnected)) return; clearInterval(gone); out.forEach((h) => h.drop()); }, 2000);
  return out;
}

/** A still picture of one of them, for Settings. */
export const drawFace = (id) => { const [, body, x, y, k, ink] = FACES[id]; return `<svg viewBox="0 0 40 40" aria-hidden="true">${body}<g transform="translate(${x} ${y}) scale(${k})" style="color:${ink}" fill="currentColor">${MOOD.calm}</g></svg>`; };
