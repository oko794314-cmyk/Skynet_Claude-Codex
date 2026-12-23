// The person's app row: order follows how often each one is opened.
import { store, emit, on, toast, uid } from './lib.js';
import { host, api } from './host.js';

const FIRST = [
  { n: 'Chrome', i: 'globe', url: 'https://www.google.com/' }, { n: 'CS2', i: 'gamepad-2', find: 'counter-strike' }, { n: 'Blender', i: 'box' },
  { n: 'Telegram', i: 'send', url: 'https://web.telegram.org/' }, { n: 'VS Code', i: 'code', url: 'https://vscode.dev/', find: 'visual studio code' },
];
const LOOK = [[/telegram/i, 'send'], [/chrome|edge|firefox|opera|браузер/i, 'globe'], [/discord|teamspeak/i, 'headphones'], [/spotify|music|музик/i, 'music'], [/figma|photoshop|paint/i, 'pen-tool'], [/code|studio|термінал/i, 'code'], [/steam|game|cs|counter|гра/i, 'gamepad-2'], [/capcut|premiere|vlc|кіно/i, 'film'], [/калькулятор|calc/i, 'calculator'], [/провідник|файл|folder/i, 'folder'], [/^https?:/i, 'link']];
let list = store.get('apps', null) || (host.real ? [] : FIRST.map((a, k) => ({ id: uid() + k, count: 0, ...a })));
const save = () => { store.set('apps', list); emit('apps'); };

export const apps = {
  all: () => list.map((a, k) => [a, k]).sort((x, y) => y[0].count - x[0].count || x[1] - y[1]).map((x) => x[0]),
  match(q) { q = q.toLowerCase().trim(); return q.length > 1 ? list.find((a) => a.n.toLowerCase().startsWith(q) || q.startsWith(a.n.toLowerCase())) : null; },
  add({ n, url, id }) { list.push({ id: uid(), n, url, core: id, count: 0, i: (LOOK.find(([r]) => r.test(n) || (r.source.startsWith('^') && url)) || [0, 'app-window'])[1] }); save(); },
  remove(id) { const old = [...list]; list = list.filter((a) => a.id !== id); save(); return () => { list = old; save(); }; },
  installed: () => api('/system/apps'),
  /** In the browser a site opens through the tile's own link; everything else needs the laptop. */
  async open(a) {
    a.count++; save();
    if (!host.real) { if (!a.url) toast(`${a.n} відкриється на ноутбуці`); return; }
    try {
      if (a.core) return await api(`/system/apps/${encodeURIComponent(a.core)}/launch`, 'POST');
      const all = await this.installed(), q = (a.find || a.n).toLowerCase(), hit = all.find((x) => x.name.toLowerCase().includes(q));
      if (hit) { a.core = hit.id; store.set('apps', list); return await api(`/system/apps/${encodeURIComponent(hit.id)}/launch`, 'POST'); }
      if (a.url) return await api('/system/open-url', 'POST', { url: a.url });
      toast(`Не знайшов ${a.n} на цьому ноутбуці`);
    } catch (e) { toast(e.message); }
  },
};
on('host', async () => {
  if (!store.get('apps', null)) { // first start on this computer: the familiar programs that are really installed
    try {
      const all = await api('/system/apps');
      const found = [/chrome|edge/i, /telegram/i, /visual studio code/i, /discord/i, /steam|counter-strike/i, /spotify/i, /blender|figma/i]
        .map((re) => all.find((x) => re.test(x.name) && !/uninstall|видал|helper|updat/i.test(x.name))).filter(Boolean);
      list = found.map((x) => ({ id: uid(), n: x.name, core: x.id, count: 0, i: (LOOK.find(([r]) => r.test(x.name)) || [0, 'app-window'])[1] }));
      if (all.length) store.set('apps', list);
    } catch { /* the row stays empty; «+» adds by hand */ }
  }
  emit('apps');
});
