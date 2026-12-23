// What the agent asks the window to do (colour, open a tab, the person's notes). The core queues it,
// the window does it and reports what really happened, so «зроблено» means it is visible here.
import { emit, on, uid, esc } from './lib.js';
import { host, api } from './host.js';
import { setPref } from './prefs.js';
import { setScene } from './scene.js';
import { openTab } from './shell.js';
import { notes } from '../tabs/notes.js';

const low = (x) => String(x || '').trim().toLowerCase();
function find(list, name) {
  const n = low(name);
  if (!n) return -1;
  for (const test of [(t) => t === n, (t) => t.startsWith(n) || n.startsWith(t), (t) => t.includes(n) || n.includes(t)]) {
    const i = list.findIndex((f) => [f.tab, f.title].map(low).some((t) => t && test(t)));
    if (i >= 0) return i;
  }
  return -1;
}
const hex = (h) => { // hsl(h, 70%, 74%) as #rrggbb
  const f = (n) => { const k = (n + h / 30) % 12, c = 0.74 - 0.7 * 0.26 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.round(c * 255).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
};
const textOf = (n) => [n.text, ...n.items.map(([t, d]) => `${d ? '[x]' : '[ ]'} ${t}`)].filter(Boolean).join('\n');

const DO = {
  'app.color': ({ target, hue }) => {
    if (target === 'background') {
      const name = hue < 40 || hue > 350 ? 'hory' : hue < 70 ? 'dyuny' : hue < 165 ? 'lis' : hue < 185 ? 'siayvo' : hue < 240 ? 'more' : hue < 300 ? 'nich' : 'misto';
      setScene({ name });
      return { ok: true, message: 'Змінив фон' };
    }
    setPref('accent', hex(hue));
    return { ok: true, message: 'Змінив колір кнопок' };
  },
  'app.open': ({ tab }) => {
    const id = { commands: 'flows', chat: 'chat', notes: 'notes', plugins: 'plugins', settings: 'settings', account: 'account' }[tab] || tab;
    openTab(id);
    return { ok: true, message: `Відкрив «${tab}»` };
  },
  'notes.list': () => ({ folders: notes.all().map((n) => ({ title: n.tab, chars: textOf(n).length, preview: textOf(n).slice(0, 60) })) }),
  'notes.read': ({ folder }) => {
    const l = notes.all(), i = find(l, folder);
    if (i < 0) return { ok: false, message: `Нотатки «${folder}» немає. Є: ${l.map((n) => n.tab).join(', ') || 'жодної'}` };
    return { ok: true, message: `«${l[i].tab}: ${l[i].title}»:\n${textOf(l[i]) || '(порожньо)'}`.slice(0, 6000) };
  },
  'notes.write': ({ folder, title, text, mode }) => {
    const l = notes.all();
    let i = mode === 'new' ? -1 : find(l, folder);
    if (i < 0) {
      const name = String(title || folder || 'Від Скайнета').trim().slice(0, 40);
      l.unshift({ id: uid(), tab: name, title: name, text, items: [] });
      i = 0;
    } else l[i].text = mode === 'replace' ? text : [l[i].text, text].filter(Boolean).join('\n');
    notes.save(l);
    emit('notes');
    return { ok: true, verified: notes.all()[i].text.includes(text.slice(0, 40)), message: `Записав у нотатку «${esc(l[i].tab)}»` };
  },
};

let busy = false;
async function poll() {
  if (busy) return;
  busy = true;
  try {
    for (const c of await api('/ui/commands')) {
      let res;
      try { res = DO[c.kind] ? DO[c.kind](c.args || {}) : { ok: false, message: 'Невідома команда' }; }
      catch (e) { res = { ok: false, message: e.message }; }
      await api(`/ui/commands/${c.id}/result`, 'POST', res);
    }
  } catch { /* the core is busy or restarting: next tick */ }
  busy = false;
}
on('host', () => { if (host.real) setInterval(poll, 1000); });
