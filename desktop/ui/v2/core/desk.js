// The desktop island is a separate window over all programs. While it is on, the app does not draw a
// second one: the in-app strip stays hidden and only its messages show, at the bottom.
import { host } from './host.js';
import { on } from './lib.js';
import { pref } from './prefs.js';

const tauri = () => window.__TAURI__?.core;
function apply() {
  if (!host.real || !tauri()) return;
  const show = pref('deskIsle');
  document.body.classList.toggle('desk-isle', show);
  try { localStorage.setItem('skynet.islandDesk', show ? '1' : '0'); } catch { /* storage is off */ }
  tauri().invoke('desk_window', { action: show ? 'island_show' : 'island_hide' }).catch(() => document.body.classList.remove('desk-isle'));
}
on('host', apply);
on('prefs', (k) => { if (k === 'deskIsle' || k === '*') apply(); });
apply();
