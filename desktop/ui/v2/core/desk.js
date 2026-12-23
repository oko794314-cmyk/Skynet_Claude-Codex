// The desktop island is a separate window over all programs. While it is on, the app does not draw a
// second one: the in-app strip stays hidden and only its messages show, at the bottom.
import { host } from './host.js';
import { on, emit } from './lib.js';
import { pref } from './prefs.js';
import { openTab } from './shell.js';

// the buttons on the desktop island's «Головна» page are carried out by this window
if ('BroadcastChannel' in window) new BroadcastChannel('skynet-island').onmessage = (e) => {
  const m = e.data || {};
  if (m.type !== 'act') return;
  if (m.action === 'chat') { openTab('chat'); emit('open-chat', 'new'); }
  else if (m.action === 'stop') emit('chat-stop');
};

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
