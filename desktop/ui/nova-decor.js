/* Прикраси на екрані (маскот і гірлянда): стан у головному вікні. Самі вікна живуть в окремому процесі
   (skynet-desktop.exe --decor), тому лишаються на екрані, коли SkyNet закрито. */
(() => {
  "use strict";
  const K = "skynet.decor";
  const DEF = { pet: { on: false, coat: "peach", hat: "none", calm: false }, garland: { on: false, palette: "warm", sag: "mid", mode: "twinkle", wind: true }, autostart: false };
  const merge = (v) => ({ pet: { ...DEF.pet, ...(v && v.pet) }, garland: { ...DEF.garland, ...(v && v.garland) }, autostart: !!(v && v.autostart) });
  const load = () => { try { return merge(JSON.parse(localStorage.getItem(K) || "null")); } catch (_) { return merge(null); } };
  const T = window.__TAURI__, subs = new Set();
  let state = load();
  const keep = () => { try { localStorage.setItem(K, JSON.stringify(state)); } catch (_) {} subs.forEach((f) => { try { f(state); } catch (_) {} }); };
  const call = (action, o = {}) => T ? T.core.invoke("desk_window", { action, ...o }) : Promise.reject(new Error("Працює лише в програмі SkyNet, не в браузері"));
  const fail = (e) => { try { window.toast(String((e && e.message) || e)); } catch (_) {} };
  function set(part, patch) {
    state = part === "autostart" ? { ...state, autostart: !!patch } : { ...state, [part]: { ...state[part], ...patch } };
    keep();
    if (part === "autostart") return call("decor_autostart", { x: patch ? 1 : 0 }).then(() => call("decor_set", { name: JSON.stringify(state) })).catch(fail);
    return call("decor_set", { name: JSON.stringify(state) }).catch(fail);
  }
  /* прикраси могли змінити стан самі (сховали маскота, клацнули по лампочці): забираємо їхню версію */
  window.__decor = (c) => { if (c && (c.pet || c.garland)) { state = merge(c); keep(); } };
  const pull = () => { if (T) call("decor_ready").catch(() => {}); };
  pull(); addEventListener("focus", pull);
  window.NvDecor = { get: () => state, set, on: (f) => { subs.add(f); return () => subs.delete(f); }, available: !!T, pull };
})();
