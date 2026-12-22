/* Skynet: команди агента, що виконуються у вікні. Агент просить backend записати щось у нотатки користувача (вони живуть
   у цьому інтерфейсі), backend кладе команду в чергу, а тут вона виконується, і результат повертається агентові —
   тож «записано» означає, що текст справді з'явився в нотатці. Працює лише в головному вікні. */
(() => {
  "use strict";
  if (typeof NB === "undefined" || typeof saveNB !== "function" || /[?&]win=/.test(location.search)) return;
  const strip = (x) => String(x || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(div|p)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim();
  const low = (x) => String(x || "").trim().toLowerCase();

  function find(name) {
    const n = low(name); if (!n) return -1;
    let i = NB.findIndex((f) => low(f.t) === n);
    if (i < 0) i = NB.findIndex((f) => low(f.t).startsWith(n) || n.startsWith(low(f.t)));
    if (i < 0) i = NB.findIndex((f) => low(f.t).includes(n) || n.includes(low(f.t)));
    return i;
  }
  function repaint() { // перемалювати вікна нотаток і віджети, щоб запис було видно одразу
    try { WINS.forEach((w) => { try { const t = tabById(w.active); if (t && t.app === "notes") renderWin(w); } catch (_) {} }); } catch (_) {}
    try { if (typeof renderHomeWidgets === "function") renderHomeWidgets(); } catch (_) {}
    try { dispatchEvent(new Event("sk-notes")); } catch (_) {}
  }

  const TABS = { chat: "chat", notes: "notes", commands: "cmd", plugins: "plug", settings: "set", account: "me" };
  const H = {
    "app.color": ({ target, hue }) => {
      if (typeof applyHue !== "function") return { ok: false, message: "Ця версія вікна не вміє міняти колір" };
      const key = target === "background" ? "bg" : "acc";
      applyHue(key, hue);
      const now = typeof DTH === "function" ? (key === "acc" ? DTH().hue : DTH().bgHue) : hue;
      return { ok: true, verified: +now === +hue, message: `Змінив ${key === "bg" ? "колір фону" : "колір теми"}.` };
    },
    "app.open": ({ tab }) => {
      if (typeof openApp !== "function" || !TABS[tab]) return { ok: false, message: "Такої вкладки немає" };
      openApp(TABS[tab]);
      return { ok: true, verified: true, message: "Відкрив вкладку." };
    },
    "notes.list": () => ({ folders: NB.map((f) => { const t = strip(f.x); return { title: f.t, chars: t.length, preview: t.slice(0, 60).replace(/\s+/g, " ") }; }) }),
    "notes.read": ({ folder }) => {
      const i = find(folder); if (i < 0) return { ok: false, message: `Нотатки «${folder}» немає. Є: ${NB.map((f) => f.t).join(", ")}` };
      return { ok: true, message: `«${NB[i].t}»:\n${strip(NB[i].x) || "(порожньо)"}`.slice(0, 6000) };
    },
    "notes.write": ({ folder, title, text, mode }) => {
      let i = find(folder);
      if (mode === "new") {
        const name = (title || folder || "Нова нотатка").trim().slice(0, 40);
        const ex = find(name); if (ex >= 0 && low(NB[ex].t) === low(name)) { i = ex; mode = "append"; }
        else {
          if (NB.length >= 16) return { ok: false, message: "Уже 16 нотаток — створити нову не можна. Додай текст у наявну (mode=append)." };
          const colors = typeof MK_COLORS !== "undefined" ? MK_COLORS : null;
          NB.push({ t: name, x: text, m: colors ? colors[NB.length % colors.length] : undefined });
          saveNB(); repaint();
          return { ok: true, verified: NB[NB.length - 1].x === text, message: `Створив нову нотатку «${name}» і записав текст.` };
        }
      }
      if (i < 0) { i = 0; } // без назви — у першу, «Загальне»
      const f = NB[i], before = strip(f.x);
      f.x = mode === "replace" ? text : (f.x ? f.x + "\n" : "") + text;
      saveNB(); repaint();
      const after = strip(NB[i].x);
      return { ok: true, verified: after.includes(text.slice(0, 40).trim()) && (mode === "replace" || after.length > before.length), message: `${mode === "replace" ? "Замінив текст" : "Дописав"} у нотатці «${f.t}».` };
    },
  };

  let busy = false;
  async function poll() {
    const B = window.SkBackend; if (busy || !B || !B.state || !B.state.url) return;
    busy = true;
    try {
      const list = await B.api("/ui/commands");
      for (const c of list || []) {
        let res; try { const h = H[c.kind]; res = h ? h(c.args || {}) : { ok: false, message: "Невідома команда" }; } catch (e) { res = { ok: false, message: String(e && e.message || e) }; }
        try { await B.api("/ui/commands/" + c.id + "/result", { method: "POST", body: JSON.stringify(res) }); } catch (_) {}
      }
    } catch (_) {}
    busy = false;
  }
  setInterval(poll, 700);
})();
