// Answers for a page without a core (a preview in a browser), so that every tab can be tried. Never used in the app.
const now = Date.now(), min = 6e4;
let volume = 0.62, player = 0.8, rec = null;
const pic = (a, b) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="96"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="160" height="96" fill="url(#g)"/><path d="M0 70 40 40l30 24 34-34 56 46v20H0z" fill="#0004"/></svg>`)}`;
let clips = [
  { id: 1, kind: 'image', name: 'Знімок екрана', app: 'Photoshop', at: now - min, pin: false, thumb: pic('#f0b486', '#7c5aa8') },
  { id: 2, kind: 'text', name: 'Зустріч перенесли на п’ятницю, 15:00', app: 'Telegram', at: now - 7 * min, pin: true },
  { id: 3, kind: 'text', name: 'https://github.com/trending', app: 'Chrome', at: now - 22 * min, pin: false },
  { id: 4, kind: 'files', name: 'Кошторис.xlsx', app: 'Провідник', at: now - 64 * min, pin: false },
];
let shelf = [{ id: 'a.pdf', name: 'Договір.pdf', size: 482000 }, { id: 'b.png', name: 'обкладинка.png', size: 1240000, thumb: pic('#8fe0c2', '#2c5c8a') }, { id: 'c.docx', name: 'Курсова.docx', size: 88000 }];
const pc = { wifi: { on: true, name: 'Home 5G' }, bluetooth: { on: true, name: '' }, dark: true, vpn: [{ name: 'Робота', on: false }] };
const wait = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));

export async function sample(path, method = 'GET', body) {
  const p = path.split('?')[0], q = new URLSearchParams(path.split('?')[1]);
  if (p === '/system/cursor') return { x: 0.5, y: 0.5, full: false };
  if (p === '/system/volume') { if (body?.level != null) volume = body.level; return { level: volume, muted: false }; }
  if (p === '/isle/player') { if (body) player = body.level; return { level: player }; }
  if (p === '/system/lyrics') return { lines: [[0, 'Місто вмикає вогні'], [5, 'Вулиця пахне дощем'], [10, 'Ми повертаємось пішки'], [15, 'Довшим із двох шляхів'], [20, 'Хай почекає трамвай'], [25, 'Хай почекає світанок']] };
  if (p === '/quick/clips') { if (method === 'DELETE') { clips = clips.filter((c) => c.pin); return null; } const f = (q.get('find') || '').toLowerCase(); return clips.filter((c) => c.name.toLowerCase().includes(f)); }
  if (p.startsWith('/quick/clips/')) { const id = +p.split('/')[3]; if (method === 'DELETE') clips = clips.filter((c) => c.id !== id); else clips.find((c) => c.id === id).pin = body.pin; return { ok: true }; }
  if (p === '/isle/shelf') return shelf;
  if (p.startsWith('/isle/shelf/') && method === 'DELETE') { const id = decodeURIComponent(p.slice(12)); shelf = id === 'all' ? [] : shelf.filter((f) => f.id !== id); return null; }
  if (p === '/isle/pc') return structuredClone(pc);
  if (p === '/isle/wifi' && method === 'GET') return wait(500, { list: [{ name: 'Home 5G', signal: 92, lock: true, on: true }, { name: 'Кав’ярня', signal: 64, lock: false }, { name: 'Susid', signal: 38, lock: true }] });
  if (p.startsWith('/isle/pc/')) { const k = p.split('/')[3]; if (k === 'dark') pc.dark = body.on; else if (k === 'vpn') pc.vpn[0].on = body.on; else pc[k].on = body.on; return wait(350, structuredClone(pc)); }
  if (p === '/isle/rec') return rec;
  if (p === '/isle/rec/start') return (rec = { on: true, at: Date.now() / 1000, sound: body.sound });
  if (p === '/isle/rec/stop') { rec = null; return { name: 'Запис 14-43.mp4', path: '', size: 9300000, seconds: 15 }; }
  if (p === '/isle/downloads') return { files: [], last: { name: '', at: 0 } };
  if (p === '/isle/text') return wait(700, { text: body.do === 'translate' ? 'Hi everyone! The meeting has moved to Friday.' : body.text.trim().replace(/^./, (c) => c.toUpperCase()) });
  if (p === '/notifications') return [];
  if (['/isle/clip', '/quick/press', '/isle/shot', '/isle/plain'].some((x) => p.startsWith(x))) throw new Error('Це працює в додатку на комп’ютері');
  return null;
}
