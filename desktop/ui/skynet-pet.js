/* Skynet: чи живе маскот на робочому столі. Саме вікно (pet.html) відкриває й закриває оболонка; вимкнений маскот не займає нічого.
   Типово ввімкнений, крім комп'ютерів, де в системі вимкнено анімації. У браузері без оболонки нічого не робить. */
(() => {
  "use strict";
  if (window.top !== window || new URLSearchParams(location.search).get("win")) return; // лише головне вікно
  const IPC = window.__TAURI__ && window.__TAURI__.core, KEY = "skynet.pet";
  const call = (action) => (IPC ? IPC.invoke("desk_window", { action }).catch(() => {}) : Promise.resolve());
  const bc = "BroadcastChannel" in window ? new BroadcastChannel("skynet-island") : null;
  const enabled = () => { const v = localStorage.getItem(KEY); return v == null ? !matchMedia("(prefers-reduced-motion:reduce)").matches : v !== "0"; };
  window.SkPet = {
    get enabled() { return enabled(); },
    get size() { return localStorage.getItem("skynet.petSize") || "m"; },
    set(v) { localStorage.setItem(KEY, v ? "1" : "0"); return call(v ? "pet_show" : "pet_hide"); },
    resize(v) { localStorage.setItem("skynet.petSize", v); if (bc) bc.postMessage({ type: "pet-size", size: v }); },
  };
  if (IPC && enabled()) setTimeout(() => call("pet_show"), 2500); // спершу хай намалюється сам застосунок
})();
