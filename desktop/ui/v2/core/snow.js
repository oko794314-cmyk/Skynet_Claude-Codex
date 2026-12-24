// New Year snow over the whole screen (ui/snow.html, its own see-through window): here it is only switched on and off.
// How much of it falls the page reads by itself from the same saved choices.
import { host } from './host.js';
import { on } from './lib.js';
import { pref } from './prefs.js';

const desk = (action, more) => window.__TAURI__?.core?.invoke('desk_window', { action, ...more }).catch(() => {});
/** 'winter' = December to February. */
export const snowing = (choice, now = new Date()) => choice === 'always' || (choice === 'winter' && [11, 0, 1].includes(now.getMonth()));

function apply() { if (host.real && !host.phone) desk(snowing(pref('snow')) ? 'snow_show' : 'snow_hide'); }
export function startSnow() {
  let soon = 0;
  on('host', () => { clearTimeout(soon); soon = setTimeout(apply, 3000); }); // the window itself opens first
  on('prefs', (k) => { if (k === '*' || k === 'snow') apply(); });
  on('work', (w) => desk('snow_shy', { taskbar: !!w })); // the agent's screenshots stay clean
}
