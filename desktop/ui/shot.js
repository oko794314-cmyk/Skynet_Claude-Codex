// A screenshot: the frozen screen as a picture, a part of it, drawing on top. The core has already taken the frame
// (GET /isle/shot), so nothing on the screen moves away while the person draws. The island hears the result.
const $ = (id) => document.getElementById(id);
const IPC = window.__TAURI__?.core, desk = (action) => IPC?.invoke('desk_window', { action }).catch(() => {});
const q = new URLSearchParams(location.hash.slice(1));
if (q.get('skapi') && q.get('sktoken')) { sessionStorage.setItem('skynet.served', JSON.stringify({ url: q.get('skapi'), token: q.get('sktoken') })); history.replaceState(null, '', location.pathname); }
const conf = JSON.parse(sessionStorage.getItem('skynet.served') || '{"url":"","token":""}');
const bc = new BroadcastChannel('skynet-shot'), tell = (m) => bc.postMessage(m);
async function core(path, method = 'GET', body) {
  const raw = body instanceof Blob, r = await fetch(conf.url + path, { method, headers: { Authorization: `Bearer ${conf.token}`, ...(body && !raw ? { 'Content-Type': 'application/json' } : {}) }, body: body && !raw ? JSON.stringify(body) : body });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail?.message || `Помилка ядра ${r.status}`);
  return r;
}

const cv = $('c'), g = cv.getContext('2d', { willReadFrequently: true }), bar = $('bar'), hint = $('hint'), word = $('word'), lens = $('lens'), hex = $('hex');
const COLORS = ['#ff5d52', '#ffc94d', '#6bd08a', '#5aa9ff', '#ffffff', '#17120e'];
let frame = null, info = null, box = null, marks = [], tool = 'arrow', color = COLORS[0], busy = false, act = null;
const k = () => cv.width / innerWidth; // pixels of the picture in one of the page
const at = (e) => ({ x: Math.round(e.clientX * k()), y: Math.round(e.clientY * k()) });

const I = { arrow: '<path d="M5 19 19 5M9 5h10v10"/>', frame: '<rect x="4" y="6" width="16" height="12" rx="2"/>', pen: '<path d="M4 20c4-1 3-6 6-6s1 4 4 3 2-9 6-11"/>', text: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>', blur: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/><path d="M9 14a3 3 0 0 0 3 3"/>', undo: '<path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', check: '<path d="m5 12 5 5L20 7"/>' };
const ic = (n) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;
const TOOLS = { arrow: 'Стрілка', frame: 'Рамка', pen: 'Олівець', text: 'Текст', blur: 'Розмити' };
function drawBar() {
  bar.innerHTML = `${Object.entries(TOOLS).map(([t, n]) => `<button type="button" data-t="${t}" aria-pressed="${t === tool}" aria-label="${n}" title="${n}">${ic(t)}</button>`).join('')}<i></i>${COLORS.map((c) => `<button type="button" class="col" data-c="${c}" style="--c:${c}" aria-pressed="${c === color}" aria-label="Колір"></button>`).join('')}<i></i><button type="button" data-a="undo" aria-label="Повернути" title="Повернути (Ctrl Z)">${ic('undo')}</button><button type="button" data-a="x" aria-label="Скасувати" title="Скасувати (Esc)">${ic('x')}</button><button type="button" class="go" data-a="ok" title="Enter">${ic('check')}Готово</button>`;
}
function placeBar() {
  bar.hidden = false; const w = bar.offsetWidth, h = 48, b = { l: box.x / k(), t: box.y / k(), r: (box.x + box.w) / k(), b: (box.y + box.h) / k() };
  const y = b.b + 12 + h < innerHeight ? b.b + 12 : b.t - 12 - h > 0 ? b.t - 12 - h : b.b - h - 12;
  bar.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, (b.l + b.r) / 2 - w / 2))}px`; bar.style.top = `${y}px`;
}

/* ---------- drawing ---------- */
const pen = () => Math.max(3, Math.round(3.5 * k()));
function mark(c, m, dx = 0, dy = 0) {
  c.save(); c.translate(-dx, -dy); c.strokeStyle = c.fillStyle = m.color; c.lineWidth = m.w; c.lineCap = c.lineJoin = 'round';
  if (m.t === 'blur') { // big blocks: what was there cannot be read back
    const x = Math.min(m.x, m.X), y = Math.min(m.y, m.Y), w = Math.abs(m.X - m.x), h = Math.abs(m.Y - m.y), n = Math.max(10, Math.round(14 * m.k));
    if (w > 2 && h > 2) { const s = document.createElement('canvas'); s.width = Math.max(1, Math.round(w / n)); s.height = Math.max(1, Math.round(h / n)); s.getContext('2d').drawImage(frame, x, y, w, h, 0, 0, s.width, s.height); c.beginPath(); c.roundRect(x, y, w, h, 6 * m.k); c.clip(); c.imageSmoothingEnabled = false; c.drawImage(s, x, y, w, h); }
  } else if (m.t === 'frame') { c.beginPath(); c.roundRect(Math.min(m.x, m.X), Math.min(m.y, m.Y), Math.abs(m.X - m.x), Math.abs(m.Y - m.y), 8 * m.k); c.stroke(); }
  else if (m.t === 'pen') { c.beginPath(); m.pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); }
  else if (m.t === 'text') { c.font = `700 ${m.size}px Onest, "Segoe UI", sans-serif`; c.textBaseline = 'top'; c.lineWidth = m.size / 7; c.strokeStyle = m.color === '#17120e' ? '#fffc' : '#0008'; c.strokeText(m.text, m.x, m.y); c.fillText(m.text, m.x, m.y); }
  else { // the arrow grows wider towards its head
    const a = Math.atan2(m.Y - m.y, m.X - m.x), l = Math.hypot(m.X - m.x, m.Y - m.y), hd = Math.min(l * 0.6, m.w * 5);
    if (l > 3) { c.translate(m.x, m.y); c.rotate(a); c.beginPath(); c.moveTo(0, -m.w * 0.35); c.lineTo(l - hd, -m.w * 0.9); c.lineTo(l - hd * 1.12, -hd * 0.55); c.lineTo(l, 0); c.lineTo(l - hd * 1.12, hd * 0.55); c.lineTo(l - hd, m.w * 0.9); c.lineTo(0, m.w * 0.35); c.closePath(); c.lineWidth = m.w * 0.5; c.fill(); c.stroke(); }
  }
  c.restore();
}
function draw() {
  if (!frame) return;
  g.drawImage(frame, 0, 0); if (info.mode === 'color') return;
  if (box) { g.save(); g.beginPath(); g.rect(box.x, box.y, box.w, box.h); g.clip(); marks.forEach((m) => mark(g, m)); if (act?.t) mark(g, act); g.restore(); }
  g.save(); g.fillStyle = '#0b0806a6'; g.beginPath(); g.rect(0, 0, cv.width, cv.height); if (box) g.rect(box.x, box.y, box.w, box.h); g.fill('evenodd'); g.restore();
  if (!box) return;
  const s = k(); g.strokeStyle = '#f0b486'; g.lineWidth = 2 * s; g.strokeRect(box.x - s, box.y - s, box.w + 2 * s, box.h + 2 * s);
  if (info.mode === 'area' && !act?.t) { g.fillStyle = '#fff6ec'; for (const [x, y] of grips()) { g.beginPath(); g.arc(x, y, 5 * s, 0, 7); g.fill(); g.stroke(); } }
  const t = `${box.w} × ${box.h}`; g.font = `650 ${12 * s}px Onest, sans-serif`; const w = g.measureText(t).width + 16 * s, y = box.y > 32 * s ? box.y - 30 * s : box.y + 8 * s; g.fillStyle = '#120f0dee'; g.beginPath(); g.roundRect(box.x, y, w, 22 * s, 11 * s); g.fill(); g.fillStyle = '#f6ece0'; g.textBaseline = 'middle'; g.fillText(t, box.x + 8 * s, y + 11.5 * s);
}
const grips = () => [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]];
const span = (a, b) => ({ x: Math.max(0, Math.min(a.x, b.x)), y: Math.max(0, Math.min(a.y, b.y)), w: Math.min(cv.width, Math.max(a.x, b.x)) - Math.max(0, Math.min(a.x, b.x)), h: Math.min(cv.height, Math.max(a.y, b.y)) - Math.max(0, Math.min(a.y, b.y)) });

cv.onpointerdown = (e) => {
  if (e.button || busy || !frame) return; const p = at(e); putWord();
  if (info.mode === 'color') return pick(p);
  cv.setPointerCapture(e.pointerId);
  const near = box && info.mode === 'area' ? grips().findIndex(([x, y]) => Math.hypot(x - p.x, y - p.y) < 14 * k()) : -1;
  const inside = box && p.x >= box.x && p.y >= box.y && p.x <= box.x + box.w && p.y <= box.y + box.h;
  if (near >= 0) { const [x, y] = grips()[3 - near]; act = { from: { x, y } }; bar.hidden = true; }
  else if (inside && info.mode === 'area') {
    if (tool === 'text') { e.preventDefault(); openWord(e, p); return; }
    act = { t: tool, color, w: pen(), k: k(), x: p.x, y: p.y, X: p.x, Y: p.y, pts: [[p.x, p.y]] };
  } else { act = { from: p }; box = null; marks = []; bar.hidden = true; hint.classList.add('off'); }
};
cv.onpointermove = (e) => {
  const p = at(e); if (info?.mode === 'color') return loupe(e, p);
  if (!act) return;
  if (act.from) box = span(act.from, p); else { act.X = p.x; act.Y = p.y; act.pts.push([p.x, p.y]); }
  draw();
};
cv.onpointerup = () => {
  if (!act) return; const a = act; act = null;
  if (a.from) { if (!box || box.w < 8 || box.h < 8) { box = null; bar.hidden = true; hint.classList.remove('off'); } else if (info.mode === 'text') read(); else { drawBar(); placeBar(); } }
  else if (Math.hypot(a.X - a.x, a.Y - a.y) > 4 * k() || a.pts.length > 4) marks.push(a);
  draw();
};
function openWord(e, p) { word.hidden = false; word.value = ''; word.style.cssText = `left:${e.clientX}px;top:${e.clientY - 14}px;--c:${color}`; word.dataset.x = p.x; word.dataset.y = p.y - 14 * k(); setTimeout(() => word.focus()); }
function putWord() { if (word.hidden) return; if (word.value.trim()) marks.push({ t: 'text', text: word.value, x: +word.dataset.x, y: +word.dataset.y, size: 24 * k(), color, k: k(), w: 1 }); word.hidden = true; draw(); }

/* ---------- the pipette ---------- */
const hexOf = (p) => { const d = g.getImageData(Math.min(cv.width - 1, p.x), Math.min(cv.height - 1, p.y), 1, 1).data; return `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`; };
function loupe(e, p) {
  const c = lens.getContext('2d'), n = 11, s = 12, h = hexOf(p); c.imageSmoothingEnabled = false; c.fillStyle = '#000'; c.fillRect(0, 0, 132, 132); c.drawImage(frame, p.x - 5, p.y - 5, n, n, 0, 0, n * s, n * s); c.strokeStyle = '#fff'; c.lineWidth = 2; c.strokeRect(60, 60, 12, 12); c.strokeStyle = '#000'; c.lineWidth = 1; c.strokeRect(58.5, 58.5, 15, 15);
  const x = e.clientX + 160 > innerWidth ? e.clientX - 152 : e.clientX + 20, y = e.clientY + 200 > innerHeight ? e.clientY - 190 : e.clientY + 20;
  lens.hidden = hex.hidden = false; lens.style.left = `${x}px`; lens.style.top = `${y}px`; hex.style.left = `${x + 18}px`; hex.style.top = `${y + 140}px`; hex.innerHTML = `<i style="--c:${h}"></i>${h}`;
}
async function pick(p) { const c = hexOf(p); await finish(async () => { await core('/isle/shot/copy', 'POST', { text: c }); tell({ type: 'color', color: c }); }); }

/* ---------- the end ---------- */
async function finish(job) {
  busy = true; document.body.classList.add('busy');
  try { await job(); } catch (e) { tell({ type: 'error', message: e.message }); }
  shut();
}
function shut() {
  busy = false; document.body.classList.remove('busy'); desk('shot_hide'); core('/isle/shot', 'DELETE').catch(() => {}); tell({ type: 'over' });
  frame = info = box = act = null; marks = []; word.hidden = bar.hidden = lens.hidden = hex.hidden = true; g.clearRect(0, 0, cv.width, cv.height);
}
const read = () => { const b = box; hint.innerHTML = 'Читаю текст…'; hint.classList.remove('off'); return finish(async () => { const r = await (await core('/isle/shot/text', 'POST', { ...b, allow_cloud: true })).json(); tell({ type: 'text', text: r.text }); }); };
function done() {
  if (!box || busy) return; putWord();
  const o = document.createElement('canvas'), b = box; o.width = b.w; o.height = b.h; const c = o.getContext('2d'); c.drawImage(frame, -b.x, -b.y); marks.forEach((m) => mark(c, m, b.x, b.y));
  finish(async () => { const png = await new Promise((r) => o.toBlob(r, 'image/png')); tell({ type: 'ready', ...(await (await core('/isle/shot/done', 'POST', png)).json()) }); });
}
bar.onclick = (e) => {
  const d = e.target.closest('button')?.dataset; if (!d) return;
  if (d.t || d.c) { tool = d.t || tool; color = d.c || color; drawBar(); if (!word.hidden) { word.style.setProperty('--c', color); word.focus(); } } else if (d.a === 'undo') { marks.pop(); draw(); } else if (d.a === 'ok') done(); else shut();
};
addEventListener('keydown', (e) => {
  if (!frame || busy) return;
  if (!word.hidden) { if (e.key === 'Enter') { e.preventDefault(); putWord(); } else if (e.key === 'Escape') word.hidden = true; return; }
  if (e.key === 'Escape') shut(); else if (e.key === 'Enter') { if (box && info.mode === 'area') { e.preventDefault(); done(); } } else if (e.code === 'KeyZ' && e.ctrlKey) { marks.pop(); draw(); }
});
addEventListener('contextmenu', (e) => { e.preventDefault(); if (frame && !busy) shut(); });

const HINT = { area: 'Виділи шматок екрана<small>Esc скасує</small>', color: 'Клікни по кольору<small>Esc скасує</small>' };
window.__open = async () => {
  try {
    const i = await (await core('/isle/shot')).json();
    if (i.mode === 'text' && i.blocked) throw new Error(i.destination ? 'Увімкнено режим «тільки локально», а модель хмарна' : 'Немає моделі, що бачить. Додай її в Налаштуваннях, Моделі');
    const img = await createImageBitmap(await (await core('/isle/shot/frame')).blob());
    info = i; frame = img; box = act = null; marks = []; tool = 'arrow'; cv.width = img.width; cv.height = img.height;
    hint.innerHTML = HINT[i.mode] || ''; if (i.mode === 'text') { hint.textContent = 'Виділи текст'; const s = document.createElement('small'); s.textContent = `Його прочитає ${i.destination}`.replace(': фрагмент буде надіслано провайдеру', ', виділене піде до неї'); hint.append(s); }
    hint.classList.remove('off'); draw(); requestAnimationFrame(() => desk('shot_show'));
  } catch (e) { tell({ type: 'error', message: e.message }); shut(); }
};
window.__open();
