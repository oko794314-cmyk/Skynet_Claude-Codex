// Real program icons. In the app the core reads them from the program itself; until then, or in a
// browser, the drawn icon stays.
import { esc, icon } from './lib.js';
import { host, apiBlob } from './host.js';

const got = new Map(); // program name → promise of an image url, or ''
const load = (name) => got.get(name) || got.set(name, apiBlob(`/system/app-icon?name=${encodeURIComponent(name)}`).catch(() => '')).get(name);

export const appIcon = (name, fallback = 'app-window', size = 24) => `<span class="appic" data-app="${esc(name)}" style="--s:${size}px">${icon(fallback, size)}</span>`;

function hydrate(root) {
  if (!host.real) return;
  root.querySelectorAll('.appic:not([data-done])').forEach(async (el) => {
    el.dataset.done = 1;
    const url = await load(el.dataset.app);
    if (url) el.innerHTML = `<img alt="" src="${url}">`;
  });
}
let queued = false;
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; hydrate(document.body); });
}).observe(document.body, { childList: true, subtree: true });
