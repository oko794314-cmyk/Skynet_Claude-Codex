// A newer version of the app: the core looks at the releases, this shows it and follows the download.
import { emit, toast } from './lib.js';
import { api, host } from './host.js';
import { say } from './shell.js';

export const update = { version: '', latest: '', stage: 'idle', percent: 0, error: '', can_install: false };
/** «1.0.0» reads as «1.0». */
export const short = (v) => String(v || '').replace(/^(\d+\.\d+)\.0$/, '$1');

export async function check(fresh = false) {
  if (!host.real || host.phone) return update; // the phone app updates itself
  try { Object.assign(update, await api(`/update${fresh ? '?fresh=true' : ''}`)); } catch (e) { update.error = e.message; }
  emit('update', update);
  return update;
}

export async function install() {
  try { Object.assign(update, await api('/update/install', 'POST')); } catch (e) { return toast(e.message); }
  while (update.stage === 'downloading') {
    say({ icon: 'download', text: `Качаю оновлення: ${update.percent}%`, keep: true, always: true });
    await new Promise((r) => setTimeout(r, 1000));
    await check();
  }
  if (update.stage === 'installing') say({ icon: 'download', text: 'Встановлюю. Skynet перезапуститься', keep: true, always: true });
  else say({ icon: 'download', text: update.error || 'Оновлення не вийшло', always: true });
}
