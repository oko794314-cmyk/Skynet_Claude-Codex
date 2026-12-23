// Settings of what works over any program: the hotkeys, the side button of the mouse with its ring, the copied things.
import { icon, esc, toast } from '../core/lib.js';
import { ask, choose } from '../core/page.js';
import { host, api } from '../core/host.js';

const MODES = [['text', 'Переписати виділений текст', 'type'], ['files', 'Перетворити виділені файли', 'repeat'], ['clips', 'Усе, що копіював', 'copy'], ['ask', 'Рядок поверх усього', 'sparkles'], ['ring', 'Кільце команд', 'circle-dot']];
const nice = (k) => k.split('+').map((x) => x[0].toUpperCase() + x.slice(1)).join(' ');
const SAMPLE = {
  keys: { text: 'ctrl+alt+w', files: 'ctrl+alt+x', clips: 'ctrl+alt+v', ask: 'ctrl+alt+space', ring: 'ctrl+alt+q' }, off: [], busy: [], history: true, keep: false, button: 'forward', ring: [],
  do: [['desk', 'Стіл', 'monitor'], ['chat', 'Чат', 'message-square'], ['silent', 'Тиша', 'volume-x'], ['pause', 'Пауза', 'pause'], ['photo', 'Фото', 'camera']].map(([id, name, ic]) => ({ id: `do:${id}`, name, icon: ic })),
};
let sample = null;
const get = () => (host.real ? api('/quick/settings') : (sample ||= { ...structuredClone(SAMPLE), slots: structuredClone(SAMPLE.do) }));
const put = async (change) => {
  if (host.real) return api('/quick/settings', 'PUT', change);
  Object.assign(sample, change.keys ? { keys: { ...sample.keys, ...change.keys } } : change);
  if (change.ring) sample.slots = change.ring.map((id) => sample.do.find((x) => x.id === id)).filter(Boolean);
  return sample;
};

export function quickBoard(box, { flows }) {
  let s = null;
  const set = async (change) => { try { s = await put(change); draw(); } catch (e) { toast(e.message); } };
  const row = (name, hint, ctl, ic) => `<div class="set"><i class="mk">${icon(ic, 19)}</i><span><b>${name}</b>${hint ? `<small>${hint}</small>` : ''}</span><div class="ctl">${ctl}</div></div>`;
  const sw = (key, on, name) => `<label class="sw"><input type="checkbox" data-q="${key}" aria-label="${name}" ${on ? 'checked' : ''}><i></i></label>`;
  function draw() {
    if (!box.isConnected) return;
    box.innerHTML = `${MODES.map(([id, name, ic]) => row(name, s.busy.includes(id) ? '<span class="err">Цю комбінацію тримає інша програма. Натисни й обери іншу</span>' : '', `<button type="button" class="btn" data-key="${id}">${esc(nice(s.keys[id]))}</button>${sw(`mode:${id}`, !s.off.includes(id), name)}`, ic)).join('')}
      ${row('Кільце на боковій кнопці миші', 'Затисни, поведи, відпусти. Короткий клік і повноекранні ігри працюють як завжди', `<div class="seg">${[['forward', 'Вперед'], ['back', 'Назад'], ['off', 'Ні']].map(([v, n]) => `<button type="button" data-side="${v}" aria-pressed="${s.button === v}">${n}</button>`).join('')}</div>`, 'mouse')}
      <div class="ringset" aria-label="Що в кільці">${s.slots.map((x, i) => `<button type="button" class="chip" data-slot-at="${i}">${icon(x.icon, 17)}${esc(x.name)}${icon('x', 14)}</button>`).join('')}${s.slots.length < 8 ? `<button type="button" class="chip" data-slot-add>${icon('plus', 17)}Додати</button>` : ''}</div>
      ${row('Пам’ятати скопійоване', 'Паролі з менеджерів паролів, ключі й номери карток не записую', sw('history', s.history, 'Пам’ятати скопійоване'), 'copy')}
      ${row('І після перезапуску', 'Лежить на цьому комп’ютері зашифрованим', sw('keep', s.keep, 'Пам’ятати після перезапуску'), 'lock')}`;
  }
  box.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b || !s) return;
    const d = b.dataset, now = s.slots.map((x) => x.id);
    if (d.key) { const v = await ask('Нова комбінація', nice(s.keys[d.key]).replaceAll(' ', '+'), 'Ctrl+Alt+E'); if (v) set({ keys: { [d.key]: v } }); }
    else if (d.side) set({ button: d.side });
    else if (d.slotAt) { if (now.length < 3) toast('У кільці має лишитися хоча б два пункти'); else set({ ring: now.filter((_, i) => i !== +d.slotAt) }); }
    else if (d.slotAdd !== undefined) {
      const mine = flows().map((f) => ({ id: `sc:${f.id}`, name: f.name, icon: 'workflow' }));
      choose('Що додати в кільце', [...s.do, ...mine].filter((x) => !now.includes(x.id)), (id) => set({ ring: [...now, id] }));
    }
  };
  box.onchange = (e) => {
    e.stopPropagation();
    const k = e.target.dataset.q; if (!k) return;
    if (k.startsWith('mode:')) set({ off: e.target.checked ? s.off.filter((m) => m !== k.slice(5)) : [...s.off, k.slice(5)] });
    else set({ [k]: e.target.checked });
  };
  return Promise.resolve(get()).then((x) => { s = x; draw(); });
}
