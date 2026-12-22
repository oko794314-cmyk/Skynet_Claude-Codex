/* Skynet: додаткові корисні віджети — фокус-таймер, календар, калькулятор, закладки, стан системи (для ігор і роботи),
   відлік до події, кубик. Підключаються до каталогу через window.SkWidgets. */
(() => {
  "use strict";
  const start = () => {
    const { TYPES, W, set, esc, refreshType, api, LS, LSset, openExternal } = window.SkWidgets;
    const pad = (n) => String(n).padStart(2, "0");
    const css = document.createElement("style");
    css.textContent = `
.skx-big{font-size:34px;font-weight:300;letter-spacing:-.02em;font-variant-numeric:tabular-nums;line-height:1}
.skx-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.skx-lbl{font-size:11.5px;color:var(--mut)}
.skx-btn{height:28px;padding:0 11px;border-radius:9px;border:1px solid var(--line);background:var(--sk-soft);color:var(--ink);font:inherit;font-size:12px;cursor:pointer;transition:background .2s,transform .15s}
.skx-btn:hover{background:var(--sk-soft2)}.skx-btn:active{transform:scale(.95)}.skx-btn.on{background:var(--acc);color:#1a1410;border-color:transparent;font-weight:600}
.skx-bar{height:6px;border-radius:6px;background:color-mix(in srgb,var(--ink) 10%,transparent);overflow:hidden}
.skx-bar i{display:block;height:100%;border-radius:6px;background:var(--acc);transition:width .6s var(--sk-ease)}
.skx-bar i.hot{background:#e8836f}
.skx-m{display:grid;grid-template-columns:44px 1fr auto;gap:8px;align-items:center;font-size:12px}.skx-m b{font-weight:600;font-variant-numeric:tabular-nums}
.skx-cal{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center;font-size:11px}
.skx-cal span{padding:3px 0;border-radius:6px;color:var(--mut)}.skx-cal span.d{color:var(--ink)}.skx-cal span.t{background:var(--acc);color:#1a1410;font-weight:700}
.skx-cal span.h{color:var(--mut);opacity:.7;font-size:10px}
.skx-hist{font-size:12px;color:var(--mut);max-height:70px;overflow:auto;display:flex;flex-direction:column;gap:2px}.skx-hist b{color:var(--ink)}
.skx-link{display:inline-flex;align-items:center;gap:4px;padding:5px 9px;border-radius:9px;border:1px solid var(--line);background:var(--sk-soft);color:var(--ink);font-size:12px;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.skx-link:hover{background:var(--sk-soft2)}.skx-link s{text-decoration:none;color:var(--mut);margin-left:3px}
.skx-dice{font-size:40px;font-weight:300;text-align:center;line-height:1.1;font-variant-numeric:tabular-nums}.skx-dice.roll{animation:skxRoll .45s ease}
@keyframes skxRoll{0%{transform:rotate(0) scale(.8)}50%{transform:rotate(180deg) scale(1.15)}100%{transform:rotate(360deg) scale(1)}}`;
    document.head.append(css);
    const add = (id, def, render) => { TYPES[id] = def; W[id] = render; };

    /* ---- Фокус (Pomodoro) ---- */
    const FK = "skynet.w.focus";
    const fstate = () => ({ mode: "work", endsAt: null, left: 25 * 60e3, count: 0, ...LS(FK, {}) });
    const fsave = (s) => LSset(FK, s);
    const beep = () => { try { const c = new AudioContext(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(c.destination); o.start(); setTimeout(() => { o.stop(); c.close(); }, 400); } catch (_) {} };
    function ftick() {
      const s = fstate();
      if (s.endsAt && Date.now() >= s.endsAt) {
        const was = s.mode; s.mode = was === "work" ? "break" : "work"; s.count += was === "work" ? 1 : 0;
        s.endsAt = null; s.left = (s.mode === "work" ? 25 : 5) * 60e3; fsave(s); beep();
        try { toast(was === "work" ? "Фокус завершено — час відпочити 5 хвилин" : "Перерва закінчилась — до роботи"); } catch (_) {}
      }
    }
    add("focus", { name: "Фокус", desc: "Таймер 25/5 для роботи й навчання", icon: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.500 1.500M9.500 3h5"/>', size: "m" }, (b) => {
      ftick(); const s = fstate(), left = Math.max(0, s.endsAt ? s.endsAt - Date.now() : s.left), run = !!s.endsAt;
      set(b, [s.mode, run, Math.ceil(left / 1000), s.count].join("|"), `<div class="skx-lbl">${s.mode === "work" ? "Робота" : "Перерва"} · сесій: ${s.count}</div><div class="skx-big">${pad(Math.floor(left / 60e3))}:${pad(Math.floor(left / 1000) % 60)}</div>
        <div class="skx-row"><button class="skx-btn on" data-fx="toggle">${run ? "Пауза" : "Старт"}</button><button class="skx-btn" data-fx="reset">Скинути</button><button class="skx-btn" data-fx="skip">Далі</button></div>`);
    });

    /* ---- Календар ---- */
    let calOff = 0;
    add("calendar", { name: "Календар", desc: "Місяць із сьогоднішнім днем", icon: '<rect x="4" y="5" width="16" height="15" rx="2.500"/><path d="M4 10h16M8.500 3v4M15.500 3v4"/>', size: "m" }, (b) => {
      const now = new Date(), d = new Date(now.getFullYear(), now.getMonth() + calOff, 1), first = (d.getDay() + 6) % 7, days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      const cells = ["пн", "вт", "ср", "чт", "пт", "сб", "нд"].map((x) => `<span class="h">${x}</span>`).join("") + "<span></span>".repeat(first) +
        Array.from({ length: days }, (_, i) => `<span class="d${calOff === 0 && i + 1 === now.getDate() ? " t" : ""}">${i + 1}</span>`).join("");
      set(b, `${d.getFullYear()}-${d.getMonth()}-${now.getDate()}`, `<div class="skx-row" style="justify-content:space-between"><button class="skx-btn" data-cal="-1">‹</button><b>${d.toLocaleDateString("uk-UA", { month: "long", year: "numeric" })}</b><button class="skx-btn" data-cal="1">›</button></div><div class="skx-cal">${cells}</div>`);
    });

    /* ---- Калькулятор (власний розбір виразів, без eval) ---- */
    function calc(src) {
      const t = src.replace(/,/g, ".").replace(/[×х]/g, "*").replace(/[÷:]/g, "/").match(/\d+\.?\d*|[()+\-*/%^]|sqrt/g); if (!t || t.join("") !== src.replace(/,/g, ".").replace(/[×х]/g, "*").replace(/[÷:]/g, "/").replace(/\s+/g, "")) throw new Error("?");
      let i = 0; const peek = () => t[i], next = () => t[i++];
      const prim = () => { const x = next(); if (x === "(") { const v = expr(); if (next() !== ")") throw new Error("?"); return v; } if (x === "-") return -prim(); if (x === "+") return prim(); if (x === "sqrt") return Math.sqrt(prim()); if (x === undefined || isNaN(+x)) throw new Error("?"); return +x; };
      const pow = () => { const v = prim(); if (peek() === "^") { next(); return Math.pow(v, pow()); } return v; };
      const term = () => { let v = pow(); while (["*", "/", "%"].includes(peek())) { const o = next(), r = pow(); v = o === "*" ? v * r : o === "/" ? v / r : v % r; } return v; };
      const expr = () => { let v = term(); while (["+", "-"].includes(peek())) { const o = next(), r = term(); v = o === "+" ? v + r : v - r; } return v; };
      const r = expr(); if (i !== t.length || !isFinite(r)) throw new Error("?"); return Math.round(r * 1e10) / 1e10;
    }
    const CK = "skynet.w.calc";
    add("calc", { name: "Калькулятор", desc: "Швидкі обчислення, історія", icon: '<rect x="5" y="3" width="14" height="18" rx="2.500"/><path d="M8.500 7h7M8.500 12h.01M12 12h.01M15.500 12h.01M8.500 16h.01M12 16h.01M15.500 16h.01"/>' }, (b, s) => {
      const h = LS(CK, []);
      set(b, "c" + JSON.stringify(h.slice(-4)) + s, `<input class="skw-in2" data-calc placeholder="2+2*3, (5+7)/4, sqrt(81)…" autocomplete="off"><div class="skx-hist">${h.slice(-(s === "s" ? 2 : 4)).reverse().map((x) => `<div>${esc(x[0])} = <b>${esc(x[1])}</b></div>`).join("") || '<div>Введи вираз і натисни Enter</div>'}</div>`);
    });

    /* ---- Закладки ---- */
    const LK = "skynet.w.links";
    add("links", { name: "Закладки", desc: "Улюблені сайти в один клік", icon: '<path d="M7 4h10v17l-5-3.500L7 21z"/>', size: "m" }, (b) => {
      const l = LS(LK, []);
      set(b, "l" + JSON.stringify(l), `<input class="skw-in2" data-link placeholder="Встав адресу https://… і Enter" autocomplete="off"><div class="skx-row">${l.map((x, i) => `<span class="skx-link" data-open="${esc(x.u)}">${esc(x.t)}<s data-rmlink="${i}" title="Прибрати">×</s></span>`).join("") || '<span class="skx-lbl">Поки порожньо</span>'}</div>`);
    });

    /* ---- Стан системи ---- */
    let stats = null, sErr = "";
    const loadStats = async () => { try { stats = await api("/system/stats"); sErr = ""; } catch (e) { sErr = e.message; } refreshType("sysmon"); };
    const meter = (n, v, txt) => `<div class="skx-m"><span class="skx-lbl">${n}</span><div class="skx-bar"><i class="${v > 90 ? "hot" : ""}" style="width:${Math.max(2, Math.min(100, v))}%"></i></div><b>${txt}</b></div>`;
    add("sysmon", { name: "Система", desc: "CPU, пам'ять, відеокарта, диск, пінг — для ігор і роботи", icon: '<path d="M3 12h4l2-6 4 12 2-6h6"/>', size: "m" }, (b) => {
      if (!stats) { if (!b.dataset.sig) b.innerHTML = `<div class="skw-muted">${esc(sErr || "Збираю дані…")}</div>`; return; }
      const g = stats.gpu, p = stats.ping_ms;
      set(b, [Math.round(stats.cpu_percent), Math.round(stats.ram.percent), g && Math.round(g.percent), g && Math.round(g.temp_c), Math.round(stats.disk.percent), p].join("|"),
        meter("CPU", stats.cpu_percent, Math.round(stats.cpu_percent) + "%") + meter("RAM", stats.ram.percent, `${stats.ram.used_gb.toFixed(1)}/${stats.ram.total_gb.toFixed(0)} ГБ`) +
        (g ? meter("GPU", g.percent, Math.round(g.percent) + "% · " + Math.round(g.temp_c) + "°") + meter("VRAM", 100 * g.mem_used_gb / g.mem_total_gb, `${g.mem_used_gb.toFixed(1)}/${g.mem_total_gb.toFixed(0)} ГБ`) : "") +
        meter("Диск", stats.disk.percent, Math.round(stats.disk.percent) + "%") + `<div class="skx-lbl">Пінг: ${p == null ? "немає зв'язку" : p + " мс"}</div>`);
    });
    setInterval(() => { if (document.querySelector('#homeWidgets .skw[data-t="sysmon"]')) loadStats(); }, 2000);

    /* ---- Відлік ---- */
    const CD = "skynet.w.countdown";
    add("countdown", { name: "Відлік", desc: "Скільки лишилось до події", icon: '<path d="M7 3h10M7 21h10M8 3v4l4 5-4 5v4M16 3v4l-4 5 4 5v4"/>' }, (b) => {
      const c = LS(CD, null);
      if (!c) return set(b, "c0", `<input class="skw-in2" data-cdt placeholder="Подія" maxlength="40"><input class="skw-in2" data-cdd type="datetime-local"><button class="skx-btn on" data-cdset>Рахувати</button>`);
      const ms = new Date(c.at) - Date.now(), d = Math.floor(Math.abs(ms) / 864e5), h = Math.floor(Math.abs(ms) % 864e5 / 36e5), m = Math.floor(Math.abs(ms) % 36e5 / 6e4);
      set(b, "c" + c.at + d + h + m, `<div class="skx-lbl">${esc(c.title)}</div><div class="skx-big">${ms < 0 ? "минуло " : ""}${d}д ${pad(h)}:${pad(m)}</div><button class="skx-btn" data-cdreset>Змінити</button>`);
    });
    setInterval(() => refreshType("countdown"), 30e3);

    /* ---- Кубик ---- */
    let last = { label: "d6", v: "—" };
    add("dice", { name: "Кубик", desc: "d6, d20 і монетка для настолок та ігор", icon: '<rect x="4" y="4" width="16" height="16" rx="3.500"/><path d="M9 9h.01M15 9h.01M9 15h.01M15 15h.01M12 12h.01"/>' }, (b) => {
      set(b, "d" + last.label + last.v + (last.t || 0), `<div class="skx-dice${last.t ? " roll" : ""}">${last.v}</div><div class="skx-lbl" style="text-align:center">${last.label === "—" ? "" : last.label}</div><div class="skx-row" style="justify-content:center"><button class="skx-btn" data-dice="6">d6</button><button class="skx-btn" data-dice="20">d20</button><button class="skx-btn" data-dice="100">d100</button><button class="skx-btn" data-dice="2">Монета</button></div>`);
    });

    /* ================= Сервіси: Telegram, Discord, GitHub-робота, Новини ================= */
    const goSettings = () => { try { ST.settab = "agent"; save(); openApp("set"); } catch (_) {} };
    const ago = (ms) => { const m = Math.round((Date.now() - ms) / 6e4); return m < 1 ? "щойно" : m < 60 ? m + " хв" : m < 1440 ? Math.round(m / 60) + " год" : Math.round(m / 1440) + " д"; };
    const status = {}; // name → {connected, bot, at}
    async function linkState(name) {
      const s = status[name];
      if (s && Date.now() - s.at < 30e3) return s;
      try { const r = await api("/integrations/" + name); status[name] = { ...r, at: Date.now() }; } catch (e) { status[name] = { connected: false, err: e.message, at: Date.now() }; }
      return status[name];
    }
    const connectHint = (b, title, text) => set(b, "hint" + title, `<div class="skx-lbl" style="line-height:1.45">${text}</div><div class="skx-row"><button class="skx-btn on" data-gosettings>Підключити ${title}</button></div>`);
    let replyTo = null; // {channel, chat_id, who}

    const css2 = document.createElement("style");
    css2.textContent = `
.skx-msgs{display:flex;flex-direction:column;gap:6px;overflow:auto;min-height:0;flex:1;scrollbar-width:thin}
.skx-msg{display:flex;flex-direction:column;gap:1px;padding:6px 9px;border-radius:10px;background:color-mix(in srgb,var(--ink) 5%,transparent);cursor:pointer;transition:background .15s}
.skx-msg:hover{background:color-mix(in srgb,var(--ink) 9%,transparent)}.skx-msg.sel{outline:1px solid color-mix(in srgb,var(--acc) 60%,transparent)}
.skx-msg b{font-size:12px;font-weight:600;display:flex;justify-content:space-between;gap:8px}.skx-msg b small{color:var(--mut);font-weight:400}
.skx-msg span{font-size:12.5px;color:var(--ink);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.skx-msg.mine{background:color-mix(in srgb,var(--acc) 12%,transparent)}
.skx-send{display:flex;gap:6px}.skx-send input{flex:1}
.skx-sel{height:30px;border-radius:9px;border:1px solid var(--line);background:var(--sk-soft);color:var(--ink);font:inherit;font-size:12px;padding:0 8px;max-width:100%}
.skx-gh{display:grid;grid-template-columns:18px 1fr;gap:8px;align-items:start;padding:5px 6px;border-radius:9px;cursor:pointer}.skx-gh:hover{background:color-mix(in srgb,var(--ink) 7%,transparent)}
.skx-gh svg{margin-top:2px;color:var(--acc)}.skx-gh .t{font-size:12.5px;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.skx-gh small{display:block;color:var(--mut);font-size:11px}
.skx-news{display:flex;flex-direction:column;gap:2px;overflow:auto;min-height:0;flex:1;scrollbar-width:thin}
.skx-news a{display:block;padding:6px 6px;border-radius:9px;color:var(--ink);text-decoration:none;font-size:12.5px;line-height:1.35;cursor:pointer}.skx-news a:hover{background:color-mix(in srgb,var(--ink) 7%,transparent)}
.skx-news a small{display:block;color:var(--mut);font-size:11px;margin-top:1px}
.skx-chips{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;flex:none}.skx-chips button{flex:none;height:24px;padding:0 9px;border-radius:999px;border:1px solid var(--line);background:none;color:var(--mut);font:inherit;font-size:11px;cursor:pointer}
.skx-chips button.on{background:var(--acc);border-color:transparent;color:#1a1410;font-weight:600}`;
    document.head.append(css2);
    const ICO_PR = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="M6 8.5v7M18 15.5V9a3 3 0 0 0-3-3h-4"/><path d="m13 4-2 2 2 2"/></svg>';
    const ICO_IS = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>';

    function messageList(items, channel) {
      return items.map((m) => {
        const sel = replyTo && replyTo.channel === channel && replyTo.chat_id === m.chat_id;
        return `<div class="skx-msg${m.mine ? " mine" : ""}${sel ? " sel" : ""}" data-reply="${esc(m.chat_id || "")}" data-ch="${channel}" data-who="${esc(m.sender || m.author || "")}"><b>${esc(m.sender || m.author || "")}<small>${m.at ? ago(new Date(m.at).getTime()) : ""}</small></b><span>${esc(m.text)}</span></div>`;
      }).join("");
    }

    /* Telegram */
    let tgItems = null;
    add("telegram", { name: "Telegram", desc: "Повідомлення вашому боту і швидка відповідь", size: "m",
      icon: '<path d="m21.5 4-19 7.3 6 2.2 2.3 6.5 3.3-4.2 4.9 3.6z"/><path d="m8.5 13.5 8-6"/>' }, async (b) => {
      const st = await linkState("telegram");
      if (!st.connected) return connectHint(b, "Telegram", "Створи бота в @BotFather, встав його токен — і тут з’являться повідомлення, які пишуть боту. Агент теж зможе відповідати (з твого дозволу).");
      if (tgItems === null) { tgItems = []; try { tgItems = await api("/inbox?channel=telegram&limit=8"); } catch (_) {} }
      const sel = replyTo && replyTo.channel === "telegram";
      set(b, "tg" + JSON.stringify(tgItems) + JSON.stringify(replyTo), `<div class="skx-lbl">@${esc(st.bot || "бот")}</div><div class="skx-msgs">${messageList(tgItems.slice().reverse(), "telegram") || '<div class="skx-lbl">Нових повідомлень немає</div>'}</div>
        ${sel ? `<div class="skx-send"><input class="skw-in2" data-sendmsg="telegram" placeholder="Відповідь для ${esc(replyTo.who)}…" maxlength="2000"></div>` : '<div class="skx-lbl">Натисни повідомлення, щоб відповісти</div>'}`);
    });

    /* Discord */
    let dcChannels = null, dcCur = LS("skynet.w.dc", ""), dcItems = [];
    add("discord", { name: "Discord", desc: "Канали серверу через вашого бота: читати й писати", size: "m",
      icon: '<path d="M8 6.5c2.5-1 5.5-1 8 0 1.5 2.5 2.5 5.5 2.500 9-1.200 1-2.700 1.800-4 2l-1-1.800M8 6.5C6.500 9 5.500 12 5.500 15.500c1.200 1 2.700 1.800 4 2l1-1.800"/><circle cx="9.500" cy="12.500" r="1"/><circle cx="14.500" cy="12.500" r="1"/>' }, async (b) => {
      const st = await linkState("discord");
      if (!st.connected) return connectHint(b, "Discord", "Створи бота на discord.com/developers, увімкни Message Content Intent, додай його на свій сервер і встав токен. Особисті повідомлення Discord ботам не віддає.");
      if (dcChannels === null) { dcChannels = []; try { dcChannels = await api("/discord/channels"); } catch (_) {} if (!dcCur && dcChannels[0]) dcCur = dcChannels[0].id; }
      const opts = dcChannels.map((c) => `<option value="${c.id}"${c.id === dcCur ? " selected" : ""}>${esc(c.name)}</option>`).join("");
      set(b, "dc" + dcCur + JSON.stringify(dcItems) + dcChannels.length, `${dcChannels.length ? `<select class="skx-sel" data-dcch>${opts}</select>` : '<div class="skx-lbl">Бот ще не бачить жодного текстового каналу</div>'}
        <div class="skx-msgs">${messageList(dcItems.slice(-6).map((m) => ({ ...m, chat_id: dcCur })), "discord") || '<div class="skx-lbl">Тут поки тихо</div>'}</div>
        ${dcCur ? '<div class="skx-send"><input class="skw-in2" data-sendmsg="discord" placeholder="Написати в канал…" maxlength="1900"></div>' : ""}`);
    });
    async function loadDiscord() { if (!dcCur || !(status.discord && status.discord.connected)) return; try { dcItems = await api(`/discord/channels/${dcCur}/messages`); } catch (_) {} refreshType("discord"); }

    /* GitHub: робота */
    let ghWork = null, ghErr = "";
    add("ghwork", { name: "GitHub: робота", desc: "Відкриті PR та issues, де ти автор, виконавець чи згаданий", size: "m",
      icon: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="M6 8.5v7M18 15.5V9a3 3 0 0 0-3-3h-4"/>' }, (b) => {
      if (ghErr) return set(b, "e" + ghErr, `<div class="skx-lbl">${esc(ghErr)}</div><div class="skx-row"><button class="skx-btn on" data-ghconnect>Підключити GitHub</button></div>`);
      if (ghWork === null) { if (!b.dataset.sig) b.innerHTML = '<div class="skw-load"><i></i><i></i><i></i></div>'; return; }
      set(b, "g" + JSON.stringify(ghWork), ghWork.length ? `<div class="skx-msgs">${ghWork.map((i) => `<div class="skx-gh" data-open="${esc(i.url)}">${i.kind === "pr" ? ICO_PR : ICO_IS}<div><div class="t">${esc(i.title)}</div><small>${esc(i.repo)}#${i.number} · ${esc(i.role)}${i.comments ? " · 💬 " + i.comments : ""}</small></div></div>`).join("")}</div>`
        : '<div class="skx-lbl">Відкритих PR та issues немає — чисто ✓</div>');
    });
    async function loadGh() { try { ghWork = await api("/github/work"); ghErr = ""; } catch (e) { ghErr = /не підключено/i.test(e.message) ? "GitHub не підключено" : e.message; } refreshType("ghwork"); }

    /* Новини */
    const NK = "skynet.w.news";
    let newsSources = [], newsData = {};
    add("news", { name: "Новини", desc: "Суспільне, Українська правда, BBC, DOU, вакансії DOU, Hacker News", size: "m",
      icon: '<path d="M4 4h13v16H6a2 2 0 0 1-2-2z"/><path d="M17 8h3v10a2 2 0 0 1-2 2"/><path d="M8 8h5M8 12h5M8 16h3"/>' }, (b) => {
      const cur = LS(NK, "suspilne"), d = newsData[cur];
      const chips = newsSources.map((s) => `<button data-news="${s.id}" class="${s.id === cur ? "on" : ""}">${esc(s.name)}</button>`).join("");
      const body = !d ? '<div class="skw-load"><i></i><i></i><i></i></div>' : d.err ? `<div class="skx-lbl">${esc(d.err)}</div>`
        : d.items.slice(0, 8).map((i) => `<a data-open="${esc(i.url)}">${esc(i.title)}<small>${i.ts ? ago(i.ts * 1000) : ""}${d.stale ? " · офлайн-копія" : ""}</small></a>`).join("");
      set(b, "n" + cur + JSON.stringify(d || null) + newsSources.length, `<div class="skx-chips">${chips}</div><div class="skx-news">${body}</div>`);
    });
    async function loadNews(force) {
      const cur = LS(NK, "suspilne");
      if (!newsSources.length) { try { newsSources = await api("/news/sources"); } catch (_) {} }
      if (!force && newsData[cur] && Date.now() - (newsData[cur].at || 0) < 5 * 60e3) return refreshType("news");
      try { newsData[cur] = { ...(await api("/news/" + cur)), at: Date.now() }; } catch (e) { newsData[cur] = { err: e.message, at: Date.now() }; }
      refreshType("news");
    }

    const has = (t) => !!document.querySelector(`#homeWidgets .skw[data-t="${t}"]`);
    setInterval(async () => {
      if (has("telegram")) { try { tgItems = await api("/inbox?channel=telegram&limit=8"); } catch (_) {} refreshType("telegram"); }
      if (has("discord")) loadDiscord();
    }, 12e3);
    setInterval(() => { if (has("ghwork")) loadGh(); if (has("news")) loadNews(true); }, 10 * 60e3);
    setTimeout(() => { if (has("ghwork")) loadGh(); if (has("news")) loadNews(); if (has("discord")) linkState("discord").then(loadDiscord); }, 1500);
    addEventListener("skw-added", (e) => { const t = e.detail; if (t === "ghwork") loadGh(); if (t === "news") loadNews(); if (t === "discord") linkState("discord").then(loadDiscord); });

    document.addEventListener("click", (e) => {
      const t = e.target.closest && e.target.closest("#homeWidgets [data-gosettings],#homeWidgets [data-reply],#homeWidgets [data-news],#homeWidgets .skx-gh,#homeWidgets .skx-news a"); if (!t) return;
      if (t.dataset.gosettings != null) return goSettings();
      if (t.dataset.news) { LSset(NK, t.dataset.news); refreshType("news"); loadNews(); return; }
      if (t.dataset.reply != null) {
        const same = replyTo && replyTo.chat_id === t.dataset.reply && replyTo.channel === t.dataset.ch;
        replyTo = same ? null : { channel: t.dataset.ch, chat_id: t.dataset.reply, who: t.dataset.who };
        refreshType(t.dataset.ch);
        setTimeout(() => document.querySelector(`#homeWidgets [data-sendmsg="${t.dataset.ch}"]`)?.focus(), 50);
      }
    });
    document.addEventListener("change", (e) => { if (e.target.matches && e.target.matches("#homeWidgets [data-dcch]")) { dcCur = e.target.value; LSset("skynet.w.dc", dcCur); dcItems = []; refreshType("discord"); loadDiscord(); } });
    document.addEventListener("keydown", async (e) => {
      const t = e.target; if (!t.matches || !t.matches("#homeWidgets [data-sendmsg]") || e.key !== "Enter" || !t.value.trim()) return;
      const channel = t.dataset.sendmsg, chat_id = channel === "discord" ? dcCur : replyTo && replyTo.chat_id;
      if (!chat_id) return;
      const text = t.value.trim(); t.disabled = true;
      try {
        await api("/inbox/reply", { method: "POST", body: JSON.stringify({ channel, chat_id, text }) });
        t.value = ""; try { toast("Надіслано"); } catch (_) {}
        if (channel === "discord") loadDiscord(); else { replyTo = null; refreshType("telegram"); }
      } catch (err) { try { toast(err.message); } catch (_) {} }
      finally { t.disabled = false; }
    });

    /* ================= Без дублів: кожен віджет показує те, чого немає деінде ================= */
    const Wx = window.SkWidgets;
    const css3 = document.createElement("style");
    css3.textContent = `
.skx-zones{display:flex;flex-direction:column;gap:7px;flex:none}.skx-prog,.skx-fc,.skx-facts,.skx-np,.skx-pb,.skx-ctl{flex:none}.skx-zone{display:grid;grid-template-columns:1fr auto;align-items:baseline;gap:8px}
.skx-zone small{color:var(--mut);font-size:12px}.skx-zone b{font-size:19px;font-weight:400;font-variant-numeric:tabular-nums}.skx-zone .d{color:var(--mut);font-size:10.5px;margin-left:6px}
.skx-zone.me b{color:var(--acc)}
.skx-prog{display:grid;grid-template-columns:52px 1fr 32px;gap:8px;align-items:center;font-size:11px;color:var(--mut)}
.skx-fc{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:6px;text-align:center}
.skx-fc div{display:flex;flex-direction:column;gap:3px;padding:8px 2px;border-radius:12px;background:color-mix(in srgb,var(--ink) 5%,transparent)}
.skx-fc small{color:var(--mut);font-size:11px}.skx-fc i{font-style:normal;font-size:18px}.skx-fc b{font-size:13px;font-weight:600}
.skx-facts{display:flex;gap:14px;font-size:12px;color:var(--mut)}.skx-facts b{color:var(--ink);font-weight:600}
.skx-np{display:grid;grid-template-columns:76px 1fr;gap:12px;align-items:center}
.skx-cov{width:76px;height:76px;border-radius:14px;background:color-mix(in srgb,var(--acc) 22%,transparent) center/cover no-repeat;display:grid;place-items:center;color:var(--acc);box-shadow:0 8px 22px -12px #000}
.skx-np b{display:block;font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.skx-np span{display:block;font-size:12px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.skx-pb{height:4px;border-radius:4px;background:color-mix(in srgb,var(--ink) 12%,transparent);overflow:hidden}.skx-pb i{display:block;height:100%;background:var(--acc)}
.skx-ctl{display:flex;gap:6px;align-items:center}.skx-ctl button{width:32px;height:32px;border-radius:50%;border:0;background:color-mix(in srgb,var(--ink) 8%,transparent);color:var(--ink);cursor:pointer;display:grid;place-items:center}
.skx-ctl button.main{background:var(--acc);color:#1a1410;width:36px;height:36px}.skx-ctl button:hover{filter:brightness(1.15)}.skx-ctl svg{width:14px;height:14px;fill:currentColor;stroke:none}
.skx-agenda{display:flex;flex-direction:column;gap:4px;overflow:auto;min-height:0;flex:1;scrollbar-width:thin}
.skx-ag{display:grid;grid-template-columns:44px 1fr 22px;gap:8px;align-items:center;padding:5px 6px;border-radius:9px}.skx-ag:hover{background:color-mix(in srgb,var(--ink) 6%,transparent)}
.skx-ag time{font-size:11.5px;color:var(--acc);font-weight:600}.skx-ag.done span{text-decoration:line-through;opacity:.5}.skx-ag span{font-size:12.5px;line-height:1.3}
.skx-ag button{width:20px;height:20px;border-radius:6px;border:1px solid var(--line);background:none;color:var(--acc);cursor:pointer;font-size:12px;line-height:1;padding:0}`;
    document.head.append(css3);
    const P2 = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;

    /* Світовий час (великий годинник уже є на столі) */
    const ZONES = [["Київ", "Europe/Kyiv"], ["Лондон", "Europe/London"], ["Нью-Йорк", "America/New_York"], ["Токіо", "Asia/Tokyo"], ["Дубай", "Asia/Dubai"]];
    Wx.TYPES.time = { ...Wx.TYPES.time, name: "Світовий час", desc: "Час у різних містах і прогрес дня, тижня, року" };
    Wx.W.time = (b, s) => {
      const d = new Date(), n = s === "s" ? 3 : s === "m" ? 4 : 5;
      const fmt = (tz) => d.toLocaleTimeString("uk-UA", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
      const dateIn = (tz) => d.toLocaleDateString("en-CA", { timeZone: tz });
      const shift = (tz) => (dateIn(tz) === dateIn("Europe/Kyiv") ? "" : dateIn(tz) > dateIn("Europe/Kyiv") ? "завтра" : "вчора");
      const day = ((d.getHours() * 60 + d.getMinutes()) / 1440) * 100, wd = ((((d.getDay() + 6) % 7) + day / 100) / 7) * 100;
      const yr = ((d - new Date(d.getFullYear(), 0, 1)) / (new Date(d.getFullYear() + 1, 0, 1) - new Date(d.getFullYear(), 0, 1))) * 100;
      const bar = (l, v) => `<div class="skx-prog"><span>${l}</span><div class="skx-bar"><i style="width:${v.toFixed(1)}%"></i></div><span>${Math.round(v)}%</span></div>`;
      Wx.set(b, "z" + fmt("Europe/Kyiv") + s, `<div class="skx-zones">${ZONES.slice(0, n).map(([nm, tz], i) => `<div class="skx-zone${i === 0 ? " me" : ""}"><small>${nm}<span class="d">${i ? shift(tz) : ""}</span></small><b>${fmt(tz)}</b></div>`).join("")}</div>${s !== "s" ? bar("День", day) + bar("Тиждень", wd) + (s === "l" ? bar("Рік", yr) : "") : ""}`);
    };

    /* Прогноз (поточна температура вже є біля годинника) */
    Wx.TYPES.weather = { ...Wx.TYPES.weather, name: "Прогноз", desc: "5 днів уперед, вітер і вологість" };
    Wx.W.weather = (b, s) => {
      const c = (ST.wxcache || {})[ST.wcity || "vas"];
      if (!c) { if (!b.dataset.sig) b.innerHTML = '<div class="skw-load"><i></i><i></i><i></i></div>'; try { window.loadWeather && window.loadWeather(); } catch (_) {} return; }
      const days = (c.fc || []).slice(0, s === "s" ? 3 : 5);
      Wx.set(b, "f" + JSON.stringify(c) + s, `<div class="skx-fc">${days.map((f) => `<div><small>${esc(f[0])}</small><i>${f[2]}</i><b>${f[1]}°</b></div>`).join("")}</div>
        <div class="skx-facts"><span>Вітер <b>${c.w ?? "—"}</b> км/год</span><span>Вологість <b>${c.h ?? "—"}</b>%</span></div>${s === "l" ? `<div class="skx-row"><button class="skx-btn" data-city="vas">Васильків</button><button class="skx-btn" data-city="kyiv">Київ</button></div>` : ""}`);
    };

    /* Зараз грає: обкладинка + керування (платівка вже є в лівій панелі) */
    Wx.TYPES.music = { ...Wx.TYPES.music, name: "Зараз грає", desc: "Обкладинка, трек і керування" };
    Wx.W.music = (b, s) => {
      const M = window.SkMedia, n = M && M.current();
      if (!n) return Wx.set(b, "np0" + s + (M && M.error ? 1 : 0), `<div class="skx-np"><div class="skx-cov">${P2('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>').replace("<svg", '<svg width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8"')}</div><div><b>${M && M.error ? "Windows не віддає музику" : "Нічого не грає"}</b><span ${M && M.error ? `title="${esc(M.error)}"` : ""}>${M && M.error ? "Служба медіа зависла — перезапусти Провідник" : "Увімкни музику — вона з’явиться тут"}</span></div></div><div class="skx-row"><button class="skx-btn" data-ownmusic>Свої файли</button></div>`);
      const pct = n.duration ? Math.min(100, (n.position / n.duration) * 100) : 0;
      const cov = n.cover ? `style="background-image:url('${String(n.cover).replace(/'/g, "%27")}')"` : "";
      const play = n.playing ? '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>' : '<path d="M8 5l11 7-11 7z"/>';
      Wx.set(b, [n.src, n.title, n.playing, Math.round(pct / 2), n.cover ? 1 : 0, s].join("|"), `<div class="skx-np"><div class="skx-cov" ${cov}></div><div><b>${esc(n.title)}</b><span>${esc(n.artist || n.app || "")}</span></div></div>
        <div class="skx-pb"><i style="width:${pct.toFixed(1)}%"></i></div>
        <div class="skx-ctl"><button data-m="prev" aria-label="Попередній">${P2('<path d="M6 5v14M19 5l-10 7 10 7z"/>')}</button><button class="main" data-m="toggle" aria-label="Грати або пауза">${P2(play)}</button><button data-m="next" aria-label="Наступний">${P2('<path d="M18 5v14M5 5l10 7-10 7z"/>')}</button></div>`);
    };

    /* План дня: той самий розклад, що й в острівці й у агента */
    let agenda = null;
    const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    Wx.TYPES.tasks = { ...Wx.TYPES.tasks, name: "План дня", desc: "Задачі на сьогодні з часом — спільні з агентом і островом" };
    Wx.W.tasks = (b, s) => {
      if (agenda === null) { if (!b.dataset.sig) b.innerHTML = '<div class="skw-load"><i></i><i></i><i></i></div>'; loadAgenda(); return; }
      const max = s === "s" ? 3 : s === "m" ? 5 : 9;
      Wx.set(b, "a" + JSON.stringify(agenda) + s, `<div class="skx-lbl">${agenda.filter((a) => a.done).length} / ${agenda.length} виконано</div>
        <div class="skx-agenda">${agenda.slice(0, max).map((a) => `<div class="skx-ag${a.done ? " done" : ""}"><time>${a.at ? a.at.slice(11, 16) : "день"}</time><span>${esc(a.title)}</span><button data-agdone="${a.id}" data-was="${a.done ? 1 : 0}" title="${a.done ? "Повернути" : "Виконано"}">${a.done ? "↺" : "✓"}</button></div>`).join("") || '<div class="skx-lbl">На сьогодні вільно</div>'}</div>
        ${s !== "s" ? '<input class="skw-in2" data-agadd placeholder="18:30 Дзвінок з Олегом — Enter" maxlength="120">' : ""}`);
    };
    let loadingAg = false;
    async function loadAgenda() {
      if (loadingAg) return; loadingAg = true;
      try {
        const wait = new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 6000)); // backend мовчить: показуємо порожній план, а не вічні крапки
        const [rows, all] = await Promise.race([wait, Promise.all([api("/tasks/agenda?day=" + ymd(new Date())), api("/tasks?done=true")])]);
        const doneIds = new Set(all.filter((t) => t.done).map((t) => t.id));
        agenda = rows.map((r) => ({ id: r.id, title: r.title, at: r.at, done: doneIds.has(r.id) }));
      } catch (_) { agenda = agenda || []; }
      loadingAg = false; refreshType("tasks");
    }
    setInterval(() => { if (document.querySelector('#homeWidgets .skw[data-t="tasks"]')) loadAgenda(); }, 30e3);
    document.addEventListener("click", async (e) => {
      const t = e.target.closest && e.target.closest("#homeWidgets [data-agdone]"); if (!t) return;
      try { await api("/tasks/" + t.dataset.agdone, { method: "PATCH", body: JSON.stringify({ done: t.dataset.was !== "1" }) }); } catch (_) {}
      loadAgenda();
    });
    document.addEventListener("keydown", async (e) => {
      const t = e.target; if (!t.matches || !t.matches("#homeWidgets [data-agadd]") || e.key !== "Enter" || !t.value.trim()) return;
      const m = t.value.trim().match(/^(\d{1,2}[:.]\d{2})\s+(.+)$/), body = { title: m ? m[2] : t.value.trim(), date: ymd(new Date()) };
      if (m) body.time = m[1].replace(".", ":").padStart(5, "0");
      t.disabled = true;
      try { await api("/tasks", { method: "POST", body: JSON.stringify(body) }); t.value = ""; } catch (err) { try { toast(err.message); } catch (_) {} }
      t.disabled = false; loadAgenda();
    });
    setTimeout(() => window.renderHomeWidgets && window.renderHomeWidgets(false), 0);


    /* ---- події ---- */
    document.addEventListener("click", (e) => {
      const t = e.target.closest && e.target.closest("#homeWidgets [data-fx],#homeWidgets [data-cal],#homeWidgets [data-open],#homeWidgets [data-rmlink],#homeWidgets [data-cdset],#homeWidgets [data-cdreset],#homeWidgets [data-dice]"); if (!t) return;
      const d = t.dataset;
      if (d.fx) {
        const s = fstate();
        if (d.fx === "toggle") { if (s.endsAt) { s.left = Math.max(0, s.endsAt - Date.now()); s.endsAt = null; } else s.endsAt = Date.now() + s.left; }
        else if (d.fx === "reset") { s.endsAt = null; s.left = (s.mode === "work" ? 25 : 5) * 60e3; }
        else { s.mode = s.mode === "work" ? "break" : "work"; s.endsAt = null; s.left = (s.mode === "work" ? 25 : 5) * 60e3; }
        fsave(s); refreshType("focus");
      } else if (d.cal) { calOff += +d.cal; refreshType("calendar"); }
      else if (d.rmlink != null) { e.stopPropagation(); const l = LS(LK, []); l.splice(+d.rmlink, 1); LSset(LK, l); refreshType("links"); }
      else if (d.open) openExternal(d.open);
      else if (d.cdset != null) { const box = t.closest(".skw-b"), title = box.querySelector("[data-cdt]").value.trim() || "Подія", at = box.querySelector("[data-cdd]").value; if (at) { LSset(CD, { title, at }); refreshType("countdown"); } }
      else if (d.cdreset != null) { LSset(CD, null); refreshType("countdown"); }
      else if (d.dice) { const n = +d.dice, v = 1 + Math.floor(Math.random() * n); last = { label: n === 2 ? "монета" : "d" + n, v: n === 2 ? (v === 1 ? "Орел" : "Решка") : v, t: Date.now() }; refreshType("dice"); }
    });
    document.addEventListener("keydown", (e) => {
      const t = e.target; if (!t.matches || e.key !== "Enter") return;
      if (t.matches("#homeWidgets [data-calc]") && t.value.trim()) { let r; try { r = String(calc(t.value.trim())); } catch (_) { r = "помилка"; } const h = LS(CK, []); h.push([t.value.trim(), r]); LSset(CK, h.slice(-20)); refreshType("calc"); }
      if (t.matches("#homeWidgets [data-link]") && t.value.trim()) {
        let u = t.value.trim(); if (!/^https?:\/\//i.test(u)) u = "https://" + u;
        try { const x = new URL(u); const l = LS(LK, []); l.push({ t: x.hostname.replace(/^www\./, ""), u: x.href }); LSset(LK, l.slice(-12)); refreshType("links"); } catch (_) { try { toast("Некоректна адреса"); } catch (__) {} }
      }
    });
    setInterval(() => { refreshType("focus"); }, 1000);
    loadStats();
    if (window.renderHomeWidgets) window.renderHomeWidgets(false); // віджети, збережені на столі, тепер мають відомі типи
  };
  if (window.SkWidgets) start(); else addEventListener("skw-ready", start, { once: true });
})();
