/* Skynet: вхід в акаунт, Skynet Defense і збереження розмов.
   Ключ сеансу лежить у ядрі, сторінка його не бачить. Тут стан входу, вікно «Хтось входить», яке з'являється в будь-якому
   розділі, і синхронізація чатів та нотаток. Сама сторінка «Акаунт» у skynet-account.js. */
(() => {
  "use strict";
  if (!window.SkBackend) return;
  const esc = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const say = (t) => { try { toast(t); } catch (_) {} };
  const S = { ready: false, signed: false, me: null, server: "", shared: "", info: {}, problem: "", defense: null };
  const tell = () => dispatchEvent(new CustomEvent("sk-session", { detail: S }));

  async function call(path, opts = {}) { // помилка несе code і подробиці (наприклад, список пристроїв)
    await window.SkBackend.ready;
    const b = window.SkBackend.state; let r;
    try { r = await fetch(b.url + "/account/" + path, { method: opts.method || (opts.body ? "POST" : "GET"), headers: { Authorization: "Bearer " + b.token, ...(opts.body ? { "Content-Type": "application/json" } : {}) }, body: opts.body && JSON.stringify(opts.body) }); }
    catch (_) { throw new Error("Немає зв'язку з ядром Скайнета"); }
    const d = await r.json().catch(() => null);
    if (!r.ok) { const e = (d && d.error) || {}; if (e.code === "signed_out" && S.signed) refresh(); throw Object.assign(new Error(e.message || "Щось пішло не так"), e, { message: e.message || "Щось пішло не так" }); }
    return d;
  }
  const api = (path, body, method) => call("v1/" + path, { body, method });

  async function refresh() {
    try {
      const d = await call("session"), was = S.signed;
      Object.assign(S, { ready: true, signed: d.signed_in, me: d.me || (d.signed_in ? S.me : null), server: d.server, shared: d.shared, problem: d.problem || "", device: d.device });
      if (d.removed && was) say("Цей пристрій прибрали з акаунта");
      if (!S.signed) S.defense = null;
    } catch (e) { S.ready = true; S.problem = e.message; }
    tell();
    if (S.signed) beat();
    call("info").then((i) => { S.info = i; tell(); }).catch(() => {});
  }
  function entered(d) { // відповідь після входу або реєстрації
    S.signed = true; S.me = d.me; S.problem = ""; tell(); beat();
  }

  /* ---------- вікно поверх усього ---------- */
  function sheet(html, cls = "") {
    const d = document.createElement("dialog"); d.className = "sd " + cls; d.dataset.quiet = "";
    d.innerHTML = `<div class="sd-in">${html}</div>`;
    d.addEventListener("close", () => d.remove());
    d.addEventListener("mousedown", (e) => { if (e.target === d && !d.dataset.stay) d.close(); });
    d.addEventListener("cancel", (e) => { if (d.dataset.stay) e.preventDefault(); });
    document.body.append(d); d.showModal(); return d;
  }
  function slider(label, done) { // «потягни, щоб підтвердити»; з клавіатури Enter
    const el = document.createElement("div"); el.className = "sd-slide";
    el.innerHTML = `<i></i><span>${esc(label)}</span><button type="button" aria-label="${esc(label)}"><svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>`;
    const b = el.querySelector("button"), f = el.querySelector("i"); let x0 = null, x = 0, max = 0;
    const off = () => el.getAttribute("aria-disabled") === "true";
    const put = (v) => { x = v; b.style.transform = `translateX(${v}px)`; f.style.width = 52 + v + "px"; };
    b.addEventListener("pointerdown", (e) => { if (off()) return; x0 = e.clientX - x; max = el.clientWidth - 54; b.setPointerCapture(e.pointerId); el.classList.add("held"); });
    b.addEventListener("pointermove", (e) => { if (x0 !== null) put(Math.max(0, Math.min(max, e.clientX - x0))); });
    const up = (ok) => { if (x0 === null) return; x0 = null; el.classList.remove("held"); if (ok && x > max * 0.92) { put(max); done(); } else put(0); };
    b.addEventListener("pointerup", () => up(true)); b.addEventListener("pointercancel", () => up(false));
    b.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.repeat && !off()) done(); });
    el.reset = () => put(0); return el;
  }

  /* ---------- хтось входить ---------- */
  const open = new Map();
  function ask(r) {
    let num = null;
    const d = sheet(`<img class="sd-guard" src="look/mascot.png" alt=""><h2>${r.why === "invite" ? "Під'єднати пристрій?" : "Хтось входить у твій акаунт"}</h2>
      <p class="sd-who"><b>${esc(r.device)}</b></p><p>Яке число видно на його екрані?</p>
      <div class="sd-nums">${r.choices.map((n) => `<button type="button" data-n="${n}" aria-pressed="false">${n}</button>`).join("")}</div>
      <div data-slide></div><p class="sd-err" role="alert"></p><button type="button" class="sd-no">Це не я</button>`, "ask");
    d.dataset.stay = "1"; open.set(r.id, d);
    const send = async (ok) => {
      try {
        const a = await api("defense/" + r.id, { ok, number: num }); open.delete(r.id); d.close();
        if (a.status === "approved") { say("Пристрій впущено"); dispatchEvent(new Event("sk-approved")); setTimeout(refresh, 2500); }
        else if (a.wrong_number) say("Число не те, вхід відхилено");
        else refusedLogin();
      } catch (e) { s.reset(); d.querySelector(".sd-err").textContent = e.message; if (e.code === "login") setTimeout(() => { open.delete(r.id); d.close(); }, 1600); }
    };
    const s = slider("Потягни, щоб впустити", () => send(true)); s.setAttribute("aria-disabled", "true"); d.querySelector("[data-slide]").append(s);
    d.querySelectorAll("[data-n]").forEach((b) => b.addEventListener("click", () => { num = +b.dataset.n; s.removeAttribute("aria-disabled"); d.querySelectorAll("[data-n]").forEach((x) => x.setAttribute("aria-pressed", x === b)); }));
    d.querySelector(".sd-no").addEventListener("click", () => send(false));
  }
  function refusedLogin() {
    const d = sheet(`<h2>Не впустили</h2><p>Якщо це був чужий вхід, хтось знає твій пароль. Краще змінити його зараз.</p><div class="sd-two"><button type="button" class="sd-b" data-x>Потім</button><button type="button" class="sd-b p" data-go>Змінити пароль</button></div>`);
    d.querySelector("[data-x]").onclick = () => d.close();
    d.querySelector("[data-go]").onclick = () => { d.close(); password(); };
  }
  function password() {
    const d = sheet(`<h2>Новий пароль</h2><p>Інші пристрої вийдуть з акаунта.</p><form><input class="sd-f" type="password" name="old" placeholder="Теперішній пароль" autocomplete="current-password" required><input class="sd-f" type="password" name="new" placeholder="Новий, від 10 символів" autocomplete="new-password" minlength="10" required><p class="sd-err" role="alert"></p><button class="sd-b p">Змінити</button></form>`);
    form(d, async (v) => { S.me = await api("password", v); tell(); d.close(); say("Пароль змінено"); });
  }
  function form(root, run) { // одна кнопка, одна помилка, без подвійного надсилання
    const f = root.querySelector("form"), err = f.querySelector(".sd-err");
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); const b = f.querySelector("button:not([type=button])"); if (b.disabled) return;
      err.textContent = ""; b.disabled = true;
      try { await run(Object.fromEntries(new FormData(f))); } catch (x) { err.textContent = x.message; } finally { b.disabled = false; }
    });
  }

  let timer = 0, beating = false;
  async function beat() {
    clearTimeout(timer); if (!S.signed || beating) return; beating = true;
    try {
      const d = await api("defense"); S.defense = { ...d, at: performance.now() }; if (S.problem) { S.problem = ""; tell(); }
      const ids = d.requests.map((r) => r.id);
      open.forEach((el, id) => { if (!ids.includes(id)) { open.delete(id); el.close(); } });
      if (!open.size && d.requests[0]) ask(d.requests[0]);
      dispatchEvent(new CustomEvent("sk-defense", { detail: S.defense }));
    } catch (e) { if (S.signed && S.problem !== e.message) { S.problem = e.message; tell(); } }
    beating = false; clearTimeout(timer);
    if (S.signed) timer = setTimeout(beat, S.problem ? 15000 : document.querySelector("[data-skaccount],dialog.add") ? 2500 : document.hidden ? 12000 : 6000);
  }
  addEventListener("visibilitychange", () => { if (!document.hidden) beat(); });

  /* ---------- профіль: ім'я, фото, банер ---------- */
  let pt = 0;
  const profile = () => { const p = window.SkAccount ? window.SkAccount.get() : {}; return { name: p.name || "", avatar: p.avatar || "", banner: p.banner }; };
  addEventListener("sk-account", (e) => {
    if (!S.signed || (e.detail && e.detail.remote)) return;
    clearTimeout(pt); pt = setTimeout(async () => { try { S.me.profile = await api("me", profile(), "PATCH"); } catch (x) { say(x.message); } }, 900);
  });

  /* ---------- розмови й нотатки ---------- */
  const SKEY = "skynet.sync", BIG = 3500000;
  let M = null, syncing = false, lastPull = 0;
  const alive = new Set(); // чати, які це вікно справді бачило: лише їхнє зникнення означає видалення
  const loadM = () => { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch (_) { return {}; } };
  const saveM = () => { try { localStorage.setItem(SKEY, JSON.stringify(M)); } catch (_) {} };
  const chatSig = (c) => { let n = 0; (c.msgs || []).forEach((m) => { n += String((m && m[1]) || "").length + 7; }); return `${c.t}|${(c.msgs || []).length}|${n}`; };
  const noteSig = () => { let h = 0; const t = JSON.stringify(NB); for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return t.length + "|" + h; };
  const notesEmpty = () => NB.every((n) => !(n && (n.x || n.h)));
  function local() {
    const out = new Map();
    (ST.chats || []).forEach((c) => { if (c && c.id && (c.msgs || []).length) out.set("chat/" + c.id, { sig: chatSig(c), data: c }); });
    if (!notesEmpty()) out.set("notes/all", { sig: noteSig(), data: NB });
    return out;
  }
  const TAGS = new Set("B I U S STRONG EM BR DIV P SPAN UL OL LI H1 H2 H3 BLOCKQUOTE CODE PRE".split(" "));
  function tidy(html) { // нотатки показуються як HTML, тож із мережі беремо лише прості теги без жодних атрибутів
    const doc = new DOMParser().parseFromString(String(html), "text/html");
    [...doc.body.querySelectorAll("*")].reverse().forEach((n) => {
      if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE|SVG|MATH)$/i.test(n.nodeName)) return n.remove();
      if (!TAGS.has(n.nodeName)) return n.replaceWith(...n.childNodes);
      [...n.attributes].forEach((a) => n.removeAttribute(a.name));
    });
    return doc.body.innerHTML;
  }
  function apply(it, mine, changed) { // повертає true, якщо щось на екрані змінилося
    const key = it.kind + "/" + it.id;
    if (it.kind === "notes") {
      if (!Array.isArray(it.data)) return false;
      const theirs = it.data.filter((n) => n && typeof n === "object").map((n) => ({ ...n, t: String(n.t || "Папка"), x: String(n.x || ""), ...(n.h ? { h: tidy(n.h) } : {}) }));
      if (changed) theirs.forEach((n) => { if ((n.x || n.h) && !NB.some((m) => m.t === n.t && (m.h || m.x) === (n.h || n.x))) NB.push({ ...n, t: (String(n.t || "Папка").slice(0, 11) + " ·2") }); });
      else { NB.splice(0, NB.length, ...theirs); }
      saveNB(); if (!changed) M.seen[key] = noteSig(); return "notes";
    }
    if (!/^[\w-]{1,80}$/.test(it.id)) return false;
    ST.chats = ST.chats || [];
    const i = ST.chats.findIndex((c) => c && c.id === it.id);
    if (it.data === null) { if (i >= 0 && !changed) ST.chats.splice(i, 1); if (!changed) delete M.seen[key]; return i >= 0 && !changed; }
    if (typeof it.data !== "object" || !Array.isArray(it.data.msgs)) return false;
    if (changed && mine.sig !== chatSig(it.data)) { // правили в двох місцях: лишаємо обидві версії
      ST.chats.push({ ...it.data, id: it.id + "x" + Math.floor(Math.random() * 1e6).toString(36), t: String(it.data.t || "Чат").slice(0, 60) + " (інший пристрій)" }); return true;
    }
    if (i >= 0) Object.assign(ST.chats[i], it.data, { id: it.id }); else ST.chats.push({ ...it.data, id: it.id });
    M.seen[key] = chatSig(it.data); return true;
  }
  async function sync(force) {
    if (syncing || !S.signed || !S.me || window.SkBackend.run || typeof ST === "undefined" || typeof NB === "undefined") return;
    syncing = true;
    try {
      if (!M) M = loadM();
      if (M.acc !== S.me.id) M = { acc: S.me.id, rev: 0, seen: {}, not: { ...(M.not || {}), ...(M.acc ? Object.fromEntries(Object.keys(M.seen || {}).map((k) => [k, 1])) : {}) } }; // розмови попереднього акаунта не переходять у новий
      let mine = local();
      mine.forEach((_, k) => alive.add(k)); (ST.chatTrash || []).forEach((c) => c && alive.add("chat/" + c.id));
      Object.keys(M.seen).forEach((k) => { if (!mine.has(k) && !alive.has(k)) { delete M.seen[k]; M.rev = 0; force = true; } }); // сховище вікна стерлося: повертаємо з акаунта, а не видаляємо
      if (force || Date.now() - lastPull > 30000) {
        lastPull = Date.now(); let more = true, drawn = false;
        while (more) {
          const p = await api("sync?since=" + M.rev); mine = local();
          for (const it of p.items) { const k = it.kind + "/" + it.id, me = mine.get(k); if (apply(it, me, !!me && me.sig !== M.seen[k] && !M.not[k])) drawn = true; }
          M.rev = p.rev; more = p.more;
        }
        if (drawn) { try { save(); } catch (_) {} try { if (!document.querySelector(".chat-v7 textarea:focus,.chat-v7 [contenteditable]:focus")) refreshChats(); } catch (_) {} }
        saveM(); mine = local(); mine.forEach((_, k) => alive.add(k));
      }
      const now = Date.now() / 1000, out = [];
      mine.forEach((v, k) => { if (v.sig === M.seen[k] || M.not[k]) return; const [kind, id] = k.split(/\/(.*)/s); if (JSON.stringify(v.data).length < BIG) out.push({ k, sig: v.sig, item: { kind, id, updated: now, data: v.data } }); });
      Object.keys(M.seen).forEach((k) => { if (!mine.has(k) && k !== "notes/all") out.push({ k, sig: null, item: { kind: "chat", id: k.slice(5), updated: now, data: null } }); });
      while (out.length) {
        const part = []; let size = 0;
        while (out.length && part.length < 50) { const n = JSON.stringify(out[0].item).length * 2; if (part.length && size + n > 8e6) break; size += n; part.push(out.shift()); }
        await api("sync", { items: part.map((x) => x.item) });
        part.forEach((x) => { if (x.sig === null) delete M.seen[x.k]; else M.seen[x.k] = x.sig; });
      }
      saveM(); S.synced = Date.now(); S.syncError = "";
    } catch (e) { S.syncError = e.message; }
    syncing = false;
  }
  setInterval(() => { if (!document.hidden) sync(); }, 8000);
  addEventListener("sk-session", () => { if (S.signed && performance.now() > 4000 && (!M || !S.synced || M.acc !== (S.me && S.me.id))) sync(true); });

  window.SkSession = { state: S, call, api, refresh, entered, sheet, slider, form, password, sync, profile, esc };
  refresh();
})();
