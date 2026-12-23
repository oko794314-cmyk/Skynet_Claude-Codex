/* Порт ядра щоразу новий, а localStorage прив'язаний до адреси, тому без цього файлу вікно забуває все після
   перезапуску. Тут стан вікна відновлюється з локальної бази ще до решти скриптів, а потім зміни пишуться назад. */
(function () {
  "use strict";
  let url = "", token = "";
  try {
    const h = new URLSearchParams(location.hash.replace(/^#/, "")), s = JSON.parse(sessionStorage.getItem("skynet.served") || "null");
    url = h.get("skapi") || (s && s.url) || ""; token = h.get("sktoken") || (s && s.token) || "";
  } catch (_) {}
  if (!url || !token) return;
  const SKIP = /token|secret|api_?key|^skynet\.served$/i, STAMP = "sk-state-stamp";
  const req = (method, body, sync) => {
    const x = new XMLHttpRequest();
    x.open(method, url + "/ui-state", !sync);
    x.setRequestHeader("Authorization", "Bearer " + token);
    if (body) x.setRequestHeader("Content-Type", "application/json");
    x.send(body || null);
    return x;
  };
  let known = {}, ready = false;
  try {
    const x = req("GET", null, true);
    if (x.status === 200) {
      known = JSON.parse(x.responseText);
      // нова адреса (порожнє сховище) або база новіша за те, що тут: беремо з бази
      if (+(known[STAMP] || 0) > +(localStorage.getItem(STAMP) || 0)) for (const k in known) localStorage.setItem(k, known[k]);
      ready = true;
    }
  } catch (_) {}
  function push() {
    if (!ready) return;
    const set = {}, remove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k !== STAMP && !SKIP.test(k) && localStorage.getItem(k) !== known[k]) set[k] = localStorage.getItem(k);
    }
    for (const k in known) if (k !== STAMP && !k.startsWith("v2.") && localStorage.getItem(k) === null) remove.push(k); // «v2.» належить новому інтерфейсу
    if (!Object.keys(set).length && !remove.length) return;
    set[STAMP] = String(Date.now());
    try {
      const x = req("PUT", JSON.stringify({ set, remove }), false);
      x.onload = () => { if (x.status !== 200) return; Object.assign(known, set); remove.forEach((k) => delete known[k]); localStorage.setItem(STAMP, set[STAMP]); };
    } catch (_) {}
  }
  setInterval(push, 1500);
  addEventListener("pagehide", push);
  document.addEventListener("visibilitychange", () => { if (document.hidden) push(); });
})();
