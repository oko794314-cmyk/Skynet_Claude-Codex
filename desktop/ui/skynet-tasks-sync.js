/* Єдине джерело задач агента: бекенд /tasks. Шторка, віджети й острівець беруть звідси (а не кожен зі свого сховища),
   тому задача, яку додав агент, одразу видна всюди. Звичайні списки показують лише «сьогодні», календар — до року вперед. */
(() => {
  "use strict";
  const pad = (n) => String(n).padStart(2, "0");
  const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const DAYS_BACK = 31, DAYS_AHEAD = 366;
  let byDay = {}, flat = [], sig = "", timer = 0;

  function occurs(s, d) {
    const k = key(d), wd = (d.getDay() + 6) % 7; // 0 = пн, як у бекенді
    if (s.once) return s.start ? s.start === k : k === key(new Date()); // «одноразова без дати» — це сьогодні, а не щодня
    if (s.start && k < s.start) return false;
    if (s.end && k > s.end) return false;
    const w = (s.weekdays || []).map(Number);
    return !w.length || w.includes(wd);
  }

  async function refresh() {
    if (!window.SkBackend) return;
    let list;
    try { list = await window.SkBackend.api("/tasks?done=true"); } catch (_) { return; }
    const map = {}, rows = [];
    const t0 = new Date(); t0.setHours(12, 0, 0, 0);
    for (let i = -DAYS_BACK; i <= DAYS_AHEAD; i++) {
      const d = new Date(t0); d.setDate(d.getDate() + i);
      const k = key(d);
      for (const t of list) {
        if (!occurs(t.schedule || {}, d)) continue;
        const item = { id: t.id, text: t.title, done: !!t.done, time: (t.schedule && t.schedule.time) || "", date: k, remote: true, auto: (t.automations || []).length > 0 };
        (map[k] = map[k] || []).push(item); rows.push(item);
      }
    }
    for (const k in map) map[k].sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
    const next = JSON.stringify(rows.map((r) => [r.id, r.text, r.done, r.time, r.date]));
    if (next === sig) return;
    sig = next; byDay = map; flat = rows;
    dispatchEvent(new Event("sk-daily")); dispatchEvent(new Event("sk-tasks"));
    pushIsland();
  }

  function pushIsland() {
    try {
      const msg = { type: "skynet-tasks", items: flat.map((r) => ({ id: "r:" + r.id, title: r.text, date: r.date, time: r.time, done: r.done })) };
      const f = document.querySelector(".approved-island-frame");
      if (f && f.contentWindow) f.contentWindow.postMessage(msg, location.origin);
      if (window.SkIslandOut) window.SkIslandOut(msg); // острівець на робочому столі
    } catch (_) {}
  }

  async function act(id, how, done) {
    try {
      if (how === "delete") await window.SkBackend.api("/tasks/" + id, { method: "DELETE" });
      else await window.SkBackend.api("/tasks/" + id, { method: "PATCH", body: JSON.stringify({ done }) });
    } catch (_) {}
    sig = ""; await refresh();
  }

  window.SkTasks = {
    on: (k) => byDay[k] || [],
    today: () => byDay[key(new Date())] || [],
    toggle: (id, done) => act(id, "patch", done),
    remove: (id) => act(id, "delete"),
    refresh: () => { sig = ""; return refresh(); },
  };
  addEventListener("message", (e) => {
    if (e.origin !== location.origin || !e.data) return;
    if (e.data.type === "skynet-tasks-hello") pushIsland();
    else if (e.data.type === "skynet-task-action" && typeof e.data.id === "string") {
      const id = e.data.id.replace(/^r:/, "");
      if (e.data.action === "delete") act(id, "delete"); else if (e.data.action === "toggle") act(id, "patch", !!e.data.done);
    }
  });
  addEventListener("focus", refresh);
  timer = setInterval(refresh, 5000); setTimeout(refresh, 800);
})();
