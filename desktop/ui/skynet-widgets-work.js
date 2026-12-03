/* Skynet: віджети для роботи й повсякдення (без трекерів): GitHub-проєкт, важливі події, месенджери.
   Ті самі подання показуються й у лівому меню швидкого доступу (window.SkWork.mount). Дані лише справжні:
   GitHub — публічний API без токена, месенджери — перелік встановлених програм із системи. */
(() => {
  "use strict";
  const start = () => {
    const { TYPES, W, set, esc, refreshType, api, LS, LSset, openExternal } = window.SkWidgets;
    const q = (s, r = document) => r.querySelector(s), qa = (s, r = document) => [...r.querySelectorAll(s)];
    const pad = (n) => String(n).padStart(2, "0");
    const say = (m) => { try { toast(m); } catch (_) {} };
    const uid = () => Math.random().toString(36).slice(2, 9);
    const css = document.createElement("style");
    css.textContent = `
.skwk-t{display:block;font-weight:600;font-size:13px;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;text-decoration:none}.skwk-t:hover{text-decoration:underline}
.skwk-st{display:flex;gap:10px;flex-wrap:wrap;font-size:11.5px;color:var(--mut);margin:3px 0 7px}.skwk-st b{color:var(--ink);font-weight:600}
.skwk-c{display:flex;flex-direction:column;gap:1px;padding:4px 0;border-top:1px solid color-mix(in srgb,var(--ink) 8%,transparent);cursor:pointer;min-width:0}.skwk-c span{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.skwk-c small{font-size:10.5px;color:var(--mut)}.skwk-c:hover span{color:var(--acc)}
.skwk-form{display:flex;flex-direction:column;gap:7px}
.skwk-ev{display:grid;grid-template-columns:1fr auto 18px;gap:8px;align-items:center;font-size:12.5px;padding:3px 0}.skwk-ev span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.skwk-ev b{font-variant-numeric:tabular-nums;color:var(--acc);font-weight:600;font-size:12px}.skwk-ev.past b{color:var(--mut)}
.skwk-ev button{border:0;background:none;color:var(--mut);cursor:pointer;font-size:13px;padding:0;opacity:0;transition:opacity .15s}.skwk-ev:hover button{opacity:.9}
.skwk-add{display:flex;gap:5px;margin-top:6px}.skwk-add input{min-width:0;flex:1}.skwk-add input[type=datetime-local]{flex:1.3}
.skwk-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(86px,1fr));gap:8px}
.skwk-tile{display:flex;flex-direction:column;align-items:center;gap:4px;padding:9px 4px;border-radius:12px;border:1px solid var(--line);background:var(--sk-soft);color:var(--ink);font:inherit;font-size:11.5px;cursor:pointer;transition:background .2s,transform .15s}
.skwk-tile:hover{background:var(--sk-soft2)}.skwk-tile:active{transform:scale(.96)}.skwk-tile i{width:30px;height:30px;border-radius:10px;display:grid;place-items:center;font-style:normal;font-weight:700;font-size:14px;color:#fff;background:hsl(var(--h) 55% 46%)}
.skwk-tile small{color:var(--mut);font-size:10px}.skwk-tile.off{opacity:.5}
.skwk-note{font-size:11px;color:var(--mut);margin-top:8px;line-height:1.4}`;
    document.head.append(css);
    const add = (id, def, render) => { TYPES[id] = def; W[id] = render; };
    const hue = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
    const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso)) / 6e4)); if (m < 60) return m + " хв тому"; const h = Math.round(m / 60); return h < 48 ? h + " год тому" : Math.round(h / 24) + " дн тому"; };
    const busy = (el) => { const a = document.activeElement; return !!(a && el.contains(a) && a.matches("input,textarea")); }; // не перемальовуємо, поки користувач друкує

    /* ================= GitHub: публічний репозиторій ================= */
    const GR = "skynet.w.ghrepo", gcache = {};
    const repoOf = () => { const v = LS(GR, ""); return /^[\w.-]+\/[\w.-]+$/.test(v) ? v : ""; };
    async function gh(path) {
      const c = gcache[path]; if (c && Date.now() - c.at < 180e3) return c.v;
      const r = await fetch("https://api.github.com" + path, { headers: { Accept: "application/vnd.github+json" } });
      if (r.status === 404) throw new Error("Репозиторій не знайдено (або він приватний)");
      if (r.status === 403 || r.status === 429) throw new Error("Ліміт GitHub API без токена — спробуй за кілька хвилин");
      if (!r.ok) throw new Error("GitHub недоступний");
      const v = await r.json(); gcache[path] = { v, at: Date.now() }; return v;
    }
    const ghData = async (repo) => {
      const [info, commits, prs] = await Promise.all([gh(`/repos/${repo}`), gh(`/repos/${repo}/commits?per_page=5`), gh(`/search/issues?q=${encodeURIComponent(`repo:${repo} type:pr state:open`)}&per_page=1`)]);
      return { info, commits, prs: prs.total_count || 0 };
    };
    function github(b, s) {
      if (busy(b)) return;
      const repo = repoOf();
      if (!repo) return set(b, "gh0" + s, `<div class="skwk-form"><div class="skx-lbl">Публічний репозиторій GitHub</div><input class="skw-in2" data-wk-repo placeholder="власник/назва або посилання" maxlength="120" autocomplete="off" spellcheck="false"><button class="skx-btn on" data-wk="gh-set">Показати</button></div>`);
      ghData(repo).then((d) => {
        const i = d.info, issues = Math.max(0, (i.open_issues_count || 0) - d.prs), n = s === "s" ? 0 : s === "m" ? 2 : 5;
        set(b, "gh" + repo + s + JSON.stringify([i.stargazers_count, issues, d.prs, (d.commits[0] || {}).sha]), `<a class="skwk-t" data-wkhref="${esc(i.html_url)}" title="Відкрити на GitHub">${esc(i.full_name)}</a>
          <div class="skwk-st"><span>★ <b>${i.stargazers_count.toLocaleString("uk-UA")}</b></span><span>issues <b>${issues}</b></span><span>PR <b>${d.prs}</b></span>${s === "l" && i.language ? `<span>${esc(i.language)}</span>` : ""}</div>
          ${d.commits.slice(0, n).map((c) => `<div class="skwk-c" data-wkhref="${esc(c.html_url)}"><span>${esc((c.commit.message || "").split("\n")[0])}</span><small>${esc((c.commit.author || {}).name || "")} · ${ago((c.commit.author || {}).date)}</small></div>`).join("")}
          ${s !== "s" ? '<button class="skx-btn" data-wk="gh-change" style="margin-top:6px">Інший репозиторій</button>' : ""}`);
      }, (e) => set(b, "ghe" + e.message, `<div class="skw-empty"><span>${esc(e.message)}</span><div class="skx-row"><button class="skx-btn" data-wk="gh-retry">Ще раз</button><button class="skx-btn" data-wk="gh-change">Змінити</button></div></div>`));
      if (!b.dataset.sig) b.innerHTML = '<div class="skw-load"><i></i><i></i><i></i></div>';
    }
    add("ghrepo", { name: "GitHub: проєкт", desc: "Зірки, PR, issues і останні коміти публічного репозиторію", size: "m", icon: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="8" r="2.5"/><path d="M6 8.5v7M18 10.5c0 4-6 3-11 6.5"/>' }, github);

    /* ================= Важливі події (на місці «Відліку») ================= */
    const EK = "skynet.w.events", CD = "skynet.w.countdown";
    const events = () => {
      let l = LS(EK, null);
      if (l == null) { const c = LS(CD, null); l = c && c.at ? [{ id: uid(), title: c.title || "Подія", at: c.at }] : []; LSset(EK, l); } // перенос зі старого одного відліку
      return l;
    };
    const saveEvents = (l) => {
      l.sort((a, b) => new Date(a.at) - new Date(b.at)); LSset(EK, l);
      const next = l.find((e) => new Date(e.at) > Date.now()); // найближча — і в острівець (skynet.w.countdown)
      if (next) LSset(CD, { title: next.title, at: next.at }); else localStorage.removeItem(CD);
    };
    const left = (ms) => {
      const a = Math.abs(ms), d = Math.floor(a / 864e5), h = Math.floor(a % 864e5 / 36e5), m = Math.floor(a % 36e5 / 6e4);
      const t = d ? `${d}д ${pad(h)}г` : h ? `${h}г ${pad(m)}хв` : `${m}хв`;
      return ms < 0 ? "минуло " + t : t;
    };
    function evView(b, s) {
      if (busy(b)) return;
      let l = events(); const fresh = l.filter((e) => Date.now() - new Date(e.at) < 864e5); // події, що минули понад добу тому, прибираємо
      if (fresh.length !== l.length) { saveEvents(fresh); l = fresh; }
      const form = '<div class="skwk-add"><input class="skw-in2" data-wk-evt placeholder="Подія" maxlength="40"><input class="skw-in2" data-wk-evd type="datetime-local"><button class="skx-btn on" data-wk="ev-add" aria-label="Додати">+</button></div>';
      const sig = "e" + s + JSON.stringify(l) + Math.floor(Date.now() / 6e4);
      if (s === "s") {
        const n = l.find((e) => new Date(e.at) > Date.now()) || l[0];
        return set(b, sig, n ? `<div class="skx-lbl">${esc(n.title)}</div><div class="skx-big">${left(new Date(n.at) - Date.now())}</div>` : '<div class="skw-empty">Додай події — розмір M</div>');
      }
      const rows = l.slice(0, s === "m" ? 2 : 6).map((e) => { const ms = new Date(e.at) - Date.now(); return `<div class="skwk-ev${ms < 0 ? " past" : ""}"><span title="${esc(new Date(e.at).toLocaleString("uk-UA"))}">${esc(e.title)}</span><b>${left(ms)}</b><button data-wk="ev-del" data-id="${esc(e.id)}" aria-label="Прибрати">✕</button></div>`; }).join("");
      set(b, sig, (rows || '<div class="skx-lbl">Подій ще немає</div>') + form);
    }
    TYPES.countdown = { ...(TYPES.countdown || {}), name: "Важливі події", desc: "Кілька подій із відліком; найближча — в острівці", size: "m", icon: (TYPES.countdown || {}).icon || '<path d="M7 3h10M7 21h10M8 3v4l4 5-4 5v4M16 3v4l-4 5 4 5v4"/>' };
    W.countdown = evView;

    /* ================= Месенджери: запуск програм (без вигаданих сповіщень) ================= */
    const MSG = [["Telegram", /telegram/i], ["Discord", /discord/i], ["Viber", /viber/i], ["WhatsApp", /whatsapp/i], ["Signal", /signal/i], ["Slack", /slack/i]];
    let appsAt = 0, appsP = null;
    const appsList = () => { if (!appsP || Date.now() - appsAt > 5 * 60e3) { appsAt = Date.now(); appsP = api("/system/apps").catch((e) => { appsP = null; throw e; }); } return appsP; };
    function messengers(b, s) {
      appsList().then((all) => {
        const found = MSG.map(([n, re]) => [n, all.find((a) => re.test(a.name))]);
        const items = s === "s" ? found.filter((f) => f[1]).concat(found.filter((f) => !f[1])).slice(0, 4) : found;
        set(b, "m" + s + found.map((f) => f[0] + (f[1] ? 1 : 0)).join(""), `<div class="skwk-tiles">${items.map(([n, a]) => `<button class="skwk-tile${a ? "" : " off"}" ${a ? `data-wk="launch" data-id="${esc(a.id)}"` : "disabled"} title="${a ? "Відкрити " + n : n + " не знайдено серед встановлених програм"}"><i style="--h:${hue(n)}">${n[0]}</i>${n}<small>${a ? "відкрити" : "не знайдено"}</small></button>`).join("")}</div>
          ${s === "s" ? "" : '<div class="skwk-note">Щоб написати комусь, скажи агенту: «напиши в Telegram Олегу…» — він керує програмою через екран, як ти сам. Кількість непрочитаних тут не показується.</div>'}`);
      }, (e) => set(b, "me" + e.message, `<div class="skw-empty">${esc(e.message)}</div>`));
      if (!b.dataset.sig) b.innerHTML = '<div class="skw-load"><i></i><i></i><i></i></div>';
    }
    add("messengers", { name: "Месенджери", desc: "Telegram, Discord, Viber, WhatsApp — відкрити в один клік", size: "m", icon: '<path d="M4 5h16v11H9l-5 4z"/>' }, messengers);

    /* ================= Фокус (для лівого меню; той самий стан, що й віджет «Фокус») ================= */
    const FK = "skynet.w.focus";
    const fst = () => ({ mode: "work", endsAt: null, left: 25 * 60e3, count: 0, ...LS(FK, {}) });
    function fview(b) {
      let s = fst();
      if (s.endsAt && Date.now() >= s.endsAt) { // завершення зміни режиму (так само, як у віджеті)
        const was = s.mode; s.mode = was === "work" ? "break" : "work"; s.count += was === "work" ? 1 : 0; s.endsAt = null; s.left = (s.mode === "work" ? 25 : 5) * 60e3; LSset(FK, s);
        say(was === "work" ? "Фокус завершено — час відпочити 5 хвилин" : "Перерва закінчилась — до роботи");
      }
      const run = !!s.endsAt, ms = Math.max(0, run ? s.endsAt - Date.now() : s.left), sec = Math.ceil(ms / 1000), t = `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`;
      if (set(b, ["f", s.mode, run, s.count].join("|"), `<div class="skx-lbl">${s.mode === "work" ? "Робота" : "Перерва"} · сесій: ${s.count}</div><div class="skx-big" data-wk-ft>${t}</div><div class="skx-row" style="margin-top:10px"><button class="skx-btn on" data-wk="fx-toggle">${run ? "Пауза" : "Старт"}</button><button class="skx-btn" data-wk="fx-reset">Скинути</button><button class="skx-btn" data-wk="fx-skip">Далі</button></div>`)) return;
      const e = q("[data-wk-ft]", b); if (e && e.textContent !== t) e.textContent = t;
    }

    const VIEWS = { gh: github, events: evView, messengers, focus: fview };
    const WIDGET_OF = { gh: "ghrepo", events: "countdown", messengers: "messengers", focus: "focus" };
    const paint = (el) => { try { VIEWS[el.dataset.wkview](el, el.dataset.s || "m"); } catch (e) { el.textContent = e.message; } };
    function repaint(kind) {
      refreshType(WIDGET_OF[kind]);
      qa(`[data-wkview="${kind}"]`).forEach((el) => { if (!el.isConnected) return; delete el.dataset.sig; paint(el); });
    }
    // подання в лівому меню: mount(елемент, "gh" | "events" | "messengers" | "focus")
    window.SkWork = { mount(el, kind) { if (!VIEWS[kind]) return; el.dataset.wkview = kind; paint(el); }, repaint };
    setInterval(() => qa('[data-wkview="focus"]').forEach((el) => el.isConnected && paint(el)), 1000);
    setInterval(() => qa('[data-wkview]:not([data-wkview="focus"])').forEach((el) => el.isConnected && paint(el)), 30e3);

    /* ================= події ================= */
    const parseRepo = (v) => {
      v = String(v || "").trim().replace(/^https?:\/\/(www\.)?github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "").split("/").slice(0, 2).join("/");
      return /^[\w.-]+\/[\w.-]+$/.test(v) ? v : "";
    };
    async function act(t) {
      const a = t.dataset.wk, box = t.closest("[data-wkview],.skw-b") || document;
      if (a === "gh-set") {
        const r = parseRepo((q("[data-wk-repo]", box) || {}).value);
        if (!r) return say("Введи репозиторій у вигляді власник/назва");
        LSset(GR, r); repaint("gh");
      } else if (a === "gh-change") { LSset(GR, ""); repaint("gh"); }
      else if (a === "gh-retry") { Object.keys(gcache).forEach((k) => delete gcache[k]); repaint("gh"); }
      else if (a === "ev-add") {
        const title = ((q("[data-wk-evt]", box) || {}).value || "").trim() || "Подія", at = (q("[data-wk-evd]", box) || {}).value;
        if (!at || isNaN(new Date(at))) return say("Вибери дату й час події");
        const l = events(); l.push({ id: uid(), title, at }); saveEvents(l);
        ["[data-wk-evt]", "[data-wk-evd]"].forEach((s) => { const i = q(s, box); if (i) i.value = ""; });
        repaint("events");
      } else if (a === "ev-del") { saveEvents(events().filter((e) => e.id !== t.dataset.id)); repaint("events"); }
      else if (a === "launch") { t.classList.add("tap"); setTimeout(() => t.classList.remove("tap"), 400); try { await api(`/system/apps/${encodeURIComponent(t.dataset.id)}/launch`, { method: "POST" }); } catch (err) { say(err.message); } }
      else if (a.startsWith("fx-")) {
        const s = fst(), now = Date.now();
        if (a === "fx-toggle") { if (s.endsAt) { s.left = Math.max(0, s.endsAt - now); s.endsAt = null; } else s.endsAt = now + s.left; }
        else if (a === "fx-reset") { s.endsAt = null; s.left = (s.mode === "work" ? 25 : 5) * 60e3; }
        else { s.mode = s.mode === "work" ? "break" : "work"; s.endsAt = null; s.left = (s.mode === "work" ? 25 : 5) * 60e3; }
        LSset(FK, s); repaint("focus");
      }
    }
    document.addEventListener("click", (e) => {
      const t = e.target.closest && e.target.closest("[data-wk],[data-wkhref]"); if (!t) return;
      if (t.dataset.wkhref) return openExternal(t.dataset.wkhref);
      act(t);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return; const t = e.target; if (!t.matches) return;
      if (t.matches("[data-wk-repo]")) { const b = t.closest("[data-wkview],.skw-b"); const btn = b && q('[data-wk="gh-set"]', b); if (btn) act(btn); }
      if (t.matches("[data-wk-evt],[data-wk-evd]")) { const b = t.closest("[data-wkview],.skw-b"); const btn = b && q('[data-wk="ev-add"]', b); if (btn) act(btn); }
    });
    if (window.renderHomeWidgets) window.renderHomeWidgets(false);
  };
  const go = () => { if (window.SkWidgets && window.SkWidgets.TYPES && window.SkWidgets.TYPES.sysmon && window.SkWidgets.TYPES.agentlog) start(); else setTimeout(go, 150); };
  if (window.SkWidgets) go(); else addEventListener("skw-ready", go, { once: true });
})();
