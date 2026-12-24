/* Розмови в локальній базі: вікно віддає ядру лише те, що змінилось, а після чистого запуску забирає назад. */
(function () {
  "use strict";
  if (!window.SkBackend) return;
  const api = (p, o) => window.SkBackend.api(p, o);
  const known = new Map(); // id → те, що вже лежить у базі
  let ready = false, busy = false;
  const list = () => (Array.isArray(ST.chats) ? ST.chats : []).filter((c) => c && c.id && (c.msgs || []).length);

  async function load() {
    const stored = await api("/chats");
    const trash = new Set((ST.chatTrash || []).map((c) => c && c.id));
    ST.chats = Array.isArray(ST.chats) ? ST.chats : [];
    let restored = 0;
    stored.forEach((c) => {
      known.set(c.id, JSON.stringify(c));
      const i = ST.chats.findIndex((x) => x && x.id === c.id);
      if (i < 0 && !trash.has(c.id)) { ST.chats.push(c); restored++; }
      else if (i >= 0 && (c.at || 0) > (ST.chats[i].at || 0)) { ST.chats[i] = c; restored++; }
    });
    ready = true;
    if (restored) { ST.chats.sort((a, b) => (b.at || 0) - (a.at || 0)); save(); try { refreshChats(); } catch (_) {} }
  }
  async function push() {
    if (!ready || busy) return;
    const now = list(), ids = new Set((ST.chats || []).map((c) => c && c.id));
    const changed = now.filter((c) => known.get(c.id) !== JSON.stringify(c));
    const deleted = [...known.keys()].filter((id) => !ids.has(id));
    if (!changed.length && !deleted.length) return;
    busy = true;
    try {
      const bodies = changed.map((c) => JSON.stringify(c));
      await api("/chats", { method: "PUT", body: `{"changed":[${bodies.join(",")}],"deleted":${JSON.stringify(deleted)}}` });
      changed.forEach((c, i) => known.set(c.id, bodies[i]));
      deleted.forEach((id) => known.delete(id));
    } catch (_) { /* спробуємо наступного разу: у вікні все лишається */ }
    busy = false;
  }
  window.SkBackend.ready.then(load).catch(() => {});
  setInterval(push, 2000);
  addEventListener("pagehide", push);
})();
