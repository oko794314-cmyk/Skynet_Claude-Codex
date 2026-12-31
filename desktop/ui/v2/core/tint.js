// The colours of the background the person chose (v2/core/scene.js) in the small windows over all programs.
// The main window writes them, the others read them and follow a change at once.
const KEY = 'sk-tint';
export function shareTint(tint) { try { localStorage.setItem(KEY, JSON.stringify(tint)); } catch { /* storage is closed: the windows keep the first colours */ } }
function wear() {
  let t = null; try { t = JSON.parse(localStorage.getItem(KEY)); } catch { /* a broken note is the same as none */ }
  if (t) Object.entries(t).forEach(([k, v]) => document.documentElement.style.setProperty(`--${k}`, v));
}
export function wearTint() { wear(); addEventListener('storage', (e) => { if (e.key === KEY) wear(); }); }
