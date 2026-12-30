// The main window has no frame of Windows: it is moved by its top edge, and the three buttons are our own.
const bridge = () => window.__TAURI__?.core;
const ICONS = { minimize: '<path d="M5 12h14"/>', toggle_max: '<rect x="6" y="6" width="12" height="12" rx="3"/>', close: '<path d="m7 7 10 10M17 7 7 17"/>' };
const NAMES = { minimize: 'Згорнути', toggle_max: 'На весь екран', close: 'Закрити' };

export function titlebar() {
  if (!bridge() || window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label !== 'main' || document.getElementById('winbar')) return;
  const act = (action) => bridge().invoke('desk_window', { action }).catch(() => {});
  document.documentElement.classList.add('framed');
  const drag = document.createElement('div'); drag.id = 'windrag';
  const bar = document.createElement('div'); bar.id = 'winbar';
  bar.innerHTML = Object.keys(ICONS).map((a) => `<button type="button" data-w="${a}" aria-label="${NAMES[a]}" title="${NAMES[a]}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${ICONS[a]}</svg></button>`).join('');
  bar.onclick = (e) => { const b = e.target.closest('[data-w]'); if (b) act(b.dataset.w); };
  document.body.append(drag, bar);
  addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !(e.target === drag || e.target.closest?.('#side .brand, #boot') && !e.target.closest('button'))) return;
    e.preventDefault();
    act(e.detail === 2 ? 'toggle_max' : 'drag');
  });
}
