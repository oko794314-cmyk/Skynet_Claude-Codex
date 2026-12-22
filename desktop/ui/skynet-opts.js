/* Налаштування: розділи з пошуком зліва, прості рядки справа. Тут лише те, що справді працює: немає в ядрі — немає й на екрані.
   Підміняє старий розділ «set» цілком; ST.settab лишається спільним, щоб посилання з інших місць відкривали потрібну сторінку. */
(() => {
  "use strict";
  const esc = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const api = (p, o) => window.SkBackend.ready.then(() => window.SkBackend.api(p, o));
  const put = (p, body, method = "PUT") => api(p, { method, body: JSON.stringify(body) });
  const say = (t) => { try { toast(t); } catch (_) {} };
  const keep = () => { try { save(); } catch (_) {} };
  const I = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const PAGES = {};
  const page = (id, view, load) => { PAGES[id] = { view, load }; };
  const NAV = [
    ["iface", "Вигляд", '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17M12 8l6-1.8M12 12h8.5M12 16l6 1.8"/>'],
    ["agent", "Агент", '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M18 16v4M16 18h4"/>'],
    ["voice", "Голос", '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>'],
    ["access", "Теки й дозволи", '<path d="M12 3l8 3v5c0 5-3.3 8.2-8 10-4.7-1.8-8-5-8-10V6z"/>'],
    ["models", "Моделі", '<rect x="6" y="6" width="12" height="12" rx="3"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>'],
    ["binds", "Клавіші", '<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8"/>'],
    ["island", "Острівець", '<path d="M4 4h16M7 4v3a4 4 0 0 0 4 4h2a4 4 0 0 0 4-4V4"/><path d="M10 7.5h.01M14 7.5h.01"/>'],
    ["memory", "Пам'ять і файли", '<path d="M4 7a2 2 0 0 1 2-2h4l2 2.5h6a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>'],
    ["integr", "Інтеграції", '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>'],
    ["about", "Про Скайнет", '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>'],
  ];
  const known = (id) => (NAV.some((t) => t[0] === id) ? id : "iface");
  const SUB = { agent: "Хто він для тебе і як відповідає", models: "Чим агент думає", voice: "Як ви розмовляєте вголос", access: "Що йому можна без запитань", iface: "Кольори, шпалери, вікна", island: "Смужка вгорі екрана", binds: "Комбінації клавіш", memory: "Що він бачить і пам'ятає", integr: "Зв'язок з іншими сервісами", about: "Версія та твої дані" };
  const headHtml = (id) => `<h2>${NAV.find((t) => t[0] === id)[1]}</h2><p>${SUB[id]}</p>`;
  const tile = (go, k, v, note) => `<button class="op-tile" data-act="go" data-v="${go}"><small>${k}</small><b>${v}</b><span>${note}</span></button>`;

  /* ---------- цеглинки ---------- */
  const row = (name, ctl, note = "") => `<div class="op-row"><div class="op-n"><span>${name}</span>${note ? `<small>${note}</small>` : ""}</div><div class="op-c">${ctl}</div></div>`;
  const group = (title, inner) => `<section class="op-g"><h3>${title}</h3>${inner}</section>`;
  const seg = (key, list, cur) => `<div class="op-seg" role="group">${list.map(([v, l]) => `<button data-seg="${key}" data-v="${esc(v)}" aria-pressed="${String(v) === String(cur)}">${l}</button>`).join("")}</div>`;
  const sw = (key, on, label) => `<button class="op-sw" role="switch" data-sw="${key}" aria-checked="${!!on}" aria-label="${esc(label)}"><i></i></button>`;
  const btn = (act, label, more = "") => `<button class="op-b" data-act="${act}" ${more}>${label}</button>`;
  const opts = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? " selected" : ""}>${esc(l)}</option>`).join("");
  const pick = (attr, label, list, cur) => `<select class="op-in" ${attr} aria-label="${esc(label)}">${opts(list, cur)}</select>`;
  const wait = '<div class="op-empty">Завантажую…</div>', none = (t) => `<div class="op-empty">${t}</div>`, MAIN = 'data-main="1"';

  /* ---------- стан і дії, спільні для пульта та сторінок ---------- */
  const DEFA = 26, DEFB = 25;
  const desk = () => ST.desks[ST.desk] || (ST.desks[ST.desk] = {});
  const deskDone = () => { keep(); try { paint(); renderSide(); renderDesks(); } catch (_) {} };
  const voiceOn = () => (ST.agentVoice || "male") !== "off";
  const vmode = () => (["ptt", "phrase"].includes(ST.voiceMode) ? ST.voiceMode : "button");
  const setMode = (v) => { ST.voiceMode = v; keep(); try { window.SkVoice.applyMode(); } catch (_) {} };
  const evening = () => { try { return !!eveEff(); } catch (_) { return !!ST.evening; } };
  const speak = (v) => { if (v) ST.agentVoice = ST.voiceLast || "male"; else { ST.voiceLast = ST.agentVoice || "male"; ST.agentVoice = "off"; } keep(); };
  const C = {}; // відповіді ядра: сторінка відкривається одразу зі старим станом, а свіжий приходить слідом
  /* ================= Вигляд ================= */
  const HUES = [230, 210, 190, 165, 150, 120, 80, 48, 34, 20, 335, 300];
  const hues = (key, cur, def, s, l) => `<div class="op-hues"><button data-hue="${key}" data-v="" aria-pressed="${cur == null}" style="--c:${key === "acc" ? `hsl(${def} 77% 73%)` : `hsl(${def} 18% 22%)`}" aria-label="Стандартний" title="Стандартний"></button>${HUES.map((h) => `<button data-hue="${key}" data-v="${h}" aria-pressed="${cur === h}" style="--c:hsl(${h} ${s}% ${l}%)" aria-label="Відтінок ${h}"></button>`).join("")}</div>
    <input class="op-rng op-spec" type="range" min="0" max="360" value="${cur == null ? def : cur}" data-huer="${key}" aria-label="Свій відтінок">`;
  const VIS = () => { try { return visualSettings; } catch (_) { return null; } };
  page("iface", (el) => {
    const d = desk(), vis = VIS(), th = ST.eveAuto ? "auto" : ST.evening ? "eve" : "day";
    const time = (k, def, l) => `<input class="op-in op-time" type="time" data-time="${k}" value="${esc(ST[k] || def)}" aria-label="${l}">`;
    const face = (window.SkClock && window.SkClock.face()) || "digits", sky = ST.sky || "mount", acc = d.acc == null ? null : +d.acc;
    const faces = [["digits", "Цифри"], ["hands", "Стрілки"], ["words", "Словами"], ["horizon", "Горизонт"]];
    const skies = [["mount", "Гори"], ["forest", "Ліс"], ["sea", "Море"], ["night", "Ніч"]];
    const dots = [[null, 26, "Персиковий"], [45, 45, "Жовтий"], [130, 130, "Зелений"], [208, 208, "Блакитний"], [335, 335, "Рожевий"]];
    el.innerHTML = `<div class="lv-top"><div class="lv-prev" data-sky="${sky}" aria-hidden="true"><div class="lv-clock">${window.SkClock ? window.SkClock.html(face) : ""}</div><i></i></div>`
      + group("Годинник", `<div class="lv-faces">${faces.map(([v, n]) => `<button data-face="${v}" aria-pressed="${v === face}"><span class="lv-f">${window.SkClock ? window.SkClock.html(v) : ""}</span><small>${n}</small></button>`).join("")}</div>`
        + row("Показувати секунди", sw("sec", !!ST.sec, "Показувати секунди"), "годинник на Головній")
        + row("Світовий час", "", [["Київ", "Europe/Kyiv"], ["Лондон", "Europe/London"], ["Нью-Йорк", "America/New_York"], ["Токіо", "Asia/Tokyo"]].map(([n, z]) => `${n} ${new Date().toLocaleTimeString("uk", { hour: "2-digit", minute: "2-digit", timeZone: z })}`).join(", "))
        + row("Казати час уголос", sw("chime", !!ST.chime, "Казати час уголос"), "щогодини, з 9:00 до 21:00")) + `</div>`
      + group("Твій колір", `<div class="lv-dots">${dots.map(([v, h, n]) => `<button data-hue="acc" data-v="${v == null ? "" : v}" aria-pressed="${acc === v}" style="--c:hsl(${h} 75% 73%)" title="${n}" aria-label="${n}"></button>`).join("")}</div>`
        + row("Затемнення фону", `<input class="op-rng" type="range" min="0" max="80" value="${ST.dim || 0}" style="--v:${(ST.dim || 0) / 0.8}%" oninput="this.style.setProperty('--v', this.value / 0.8 + '%')" data-dim aria-label="Затемнення фону">`))
      + group("Фон", `<div class="lv-skies">${skies.map(([v, n]) => `<button data-sky="${v}" aria-pressed="${v === sky}"><span>${n}</span></button>`).join("")}</div>`)
      + group(`Стіл «${esc(d.n || "Головний")}»`,
        row("Назва стола", `<input class="op-in" data-desk-name maxlength="24" value="${esc(d.n || "")}" aria-label="Назва стола">`)
        + row("Тема", seg("theme", [["day", "Звичайна"], ["eve", "Вечірня"], ["auto", "За часом"]], th))
        + (th === "auto" ? row("Вечір триває", time("eveFrom", "18:00", "Початок") + '<span class="op-v">до</span>' + time("eveTo", "06:00", "Кінець")) : "")
        + row("Привітання маскота", sw("greet", ST.greet !== false, "Привітання маскота"), "після запуску пропонує, чим зайнятись")
        + row("Інші столи", btn("desks", "Показати"), "у кожного свої кольори"))
    + group("Вікна", row("Місто для погоди", pick('data-sel="city"', "Місто для погоди", [["vas", "Васильків"], ["kyiv", "Київ"]], ST.wcity || "vas"))
      + row("Легкий режим", sw("lite", !!(window.SkPerf && window.SkPerf.lite()), "Легкий режим"), "менше ефектів, для слабкого комп'ютера")
      + row("Тьмяніти без дії", pick('data-sel="idle"', "Тьмяніти без дії", [[0, "Ніколи"], [10000, "Через 10 с"], [20000, "Через 20 с"], [60000, "Через хвилину"], [300000, "Через 5 хв"]], ST.idleDim == null ? 20000 : ST.idleDim))
      + (vis ? row("Прозорість вікон", `<input class="op-rng" type="range" min="0" max="75" value="${100 - vis.opacity}" data-vis="opacity" aria-label="Прозорість вікон">`, "для вікон, які відірвано від головного")
        + row("Розмиття шпалер", `<input class="op-rng" type="range" min="0" max="20" value="${vis.bgBlur}" data-vis="bgBlur" aria-label="Розмиття шпалер">`) : ""));
  });

  /* ================= Агент, Моделі, Пам'ять, Інтеграції ================= */
  const getProv = async () => { C.prov = await api("/providers").catch(() => []); };
  page("agent", (el) => {
    const m = ST.amodel && ST.amodel.m, cu = C.custom || [], modes = { ask: "питає про кожну дію", smart: "дрібне робить сам", trusted: "має довіру на час" };
    el.innerHTML = `<div class="op-tiles">${tile("models", "Модель", esc(m ? String(m).split("/").pop() : "Не обрана"), "думає й відповідає")}${tile("access", "Самостійність", esc(C.perm ? { ask: "Питає все", smart: "Розумно", trusted: "Довіряю" }[C.perm.mode] || C.perm.mode : "…"), esc(C.perm ? modes[C.perm.mode] || "" : ""))}${tile("voice", "Розмова", { button: "Кнопка", ptt: "Рація", phrase: "Фраза" }[vmode()], "як почати говорити")}</div>`
      + group("Як відповідати", `<div class="op-chips">${["Коротко", "По-простому", "З гумором", "На «ти»", "Без води"].map((c) => `<button type="button" data-chip="${c}">${c}</button>`).join("")}</div><textarea class="op-in op-ta" data-persona rows="4" placeholder="Наприклад: відповідай коротко, жартуй, звертайся на «ти»" aria-label="Як відповідати">${esc(ST.persona || "")}</textarea>`)
      + (cu.length ? group("Інструменти, які агент зробив сам", cu.map((t) => row(esc(t.name), btn("cdel", "Видалити", `data-v="${esc(t.name)}"`), esc(String(t.description || "").slice(0, 120)))).join("")) : "");
  }, async () => {
    const [perm, custom] = await Promise.all([api("/agent/permissions").catch(() => C.perm), api("/agent/custom-tools").catch(() => [])]);
    Object.assign(C, { perm, custom });
  });
  page("models", (el) => {
    const on = (C.prov || []).filter((p) => p.connected), m = ST.amodel && ST.amodel.m;
    el.innerHTML = group("Модель агента", row(esc(m ? String(m).split("/").pop() : "Не обрана"), on.length ? btn("model", "Обрати", MAIN) : "", "нею агент думає й відповідає"))
      + group("Підключені сервіси", !C.prov ? wait : (on.length ? on.map((p) => row(esc(p.name), `<span class="op-ok">підключено</span>${btn("prdrop", "Відключити", `data-v="${esc(p.id)}"`)}`)).join("") : none("Без ключа агент не відповідає. Найпростіше почати з безкоштовного Google Gemini.")) + `<div class="op-foot">${btn("prov", "Додати сервіс", on.length ? "" : MAIN)}</div>`);
  }, getProv);
  page("memory", (el) => {
    const mem = C.mem;
    el.innerHTML = group("Теки, які бачить агент", !C.folders ? wait : C.folders.map((f, i) => row(esc(f.name), sw("folder:" + i, f.on, f.name), esc(f.path))).join(""))
      + group("Що пам'ятає про тебе", !mem ? wait : mem.length ? `<div class="op-list">${mem.map((f) => row(esc(f.text), btn("forget", "Забути", `data-v="${f.id}"`))).join("")}</div>` : none("Поки нічого. Скажи в чаті: «запам'ятай, що…»"));
  }, async () => {
    const [mem, folders] = await Promise.all([api("/agent/memory").catch(() => []), api("/agent/folders").catch(() => ({ folders: [] }))]);
    Object.assign(C, { mem, folders: folders.folders });
  });
  page("integr", (el) => {
    const tg = C.tg;
    const bot = !tg ? wait : tg.connected ? row("Бот" + (tg.bot ? " @" + esc(tg.bot) : ""), `<span class="op-ok">підключено</span>${btn("tgoff", "Відключити")}`, "повідомлення надсилає лише з твого дозволу")
      : `<div class="op-form"><input class="op-in" data-tok type="password" placeholder="Токен бота від @BotFather" autocomplete="off" spellcheck="false" aria-label="Токен бота">${btn("tgon", "Підключити", MAIN)}</div><div class="op-msg" data-msg></div>`;
    el.innerHTML = group("Telegram", bot) + (tg && !tg.connected ? `<ol class="op-steps"><li><b>1</b><span>Напиши в Telegram боту <em>@BotFather</em> команду <em>/newbot</em></span></li><li><b>2</b><span>Придумай назву й скопіюй токен, який він дасть</span></li><li><b>3</b><span>Встав токен сюди й натисни «Підключити»</span></li></ol>` : "");
  }, async () => { C.tg = await api("/integrations/telegram").catch(() => ({})); });

  /* ================= Голос ================= */
  const VOICES = [["male", "Микита"], ["female", "Лада"], ["female2", "Тетяна"], ["online_male", "Остап"], ["online_female", "Поліна"], ["jarvis", "Джарвіс, спокійний"], ["friday", "П'ятниця, жвава"], ["alfred", "Альфред, поважний"], ["eva", "Єва, світла"]];
  const keyName = (k) => String(k).replace("ControlRight", "права Ctrl").replace("ControlLeft", "ліва Ctrl").replace("AltRight", "права Alt").replace("ShiftRight", "права Shift").replace(/Key([A-Z])/, "$1").replace(/Digit(\d)/, "$1").replace("Space", "пробіл").replace("Backquote", "`").replace(/\+/g, " + ");
  let vmsg = ["", ""], smsg = ["", ""], grab = "";
  const cloud = (id) => (C.cloud || []).find((c) => c.id === id) || {};
  page("voice", (el) => {
    const v = ST.agentVoice || "male", m = vmode(), eng = C.eng, on = v !== "off";
    const list = [...VOICES, ...((cloud("openai").connected && cloud("openai").voices) || []).map((x) => [x.id, "OpenAI " + x.name]), ...(C.eleven || []).map((x) => [x.id, "ElevenLabs " + x.name])];
    if (on && !list.some((x) => x[0] === v)) list.push([v, v]);
    const text = (k, def, l) => `<input class="op-in" data-txt="${k}" value="${esc(ST[k] == null ? def : ST[k])}" aria-label="${l}">`;
    const engs = eng ? eng.options || [] : [], cur = engs.find((o) => o.id === (eng && eng.model));
    el.innerHTML = group("Голос відповідей", row("Озвучувати відповіді", sw("speak", on, "Озвучувати відповіді"), "коли говориш з агентом голосом")
        + (on ? row("Голос", pick('data-sel="voice"', "Голос", list, v) + btn("listen", "Послухати"), "потрібен інтернет") : "") + `<div class="op-msg ${vmsg[0]}">${esc(vmsg[1])}</div>`)
      + group("Як почати розмову", row("Спосіб", seg("vmode", [["button", "Кнопка"], ["ptt", "Рація"], ["phrase", "Фраза"]], m), { button: "натисни мікрофон у чаті", ptt: "тримаєш клавішу і говориш", phrase: "мікрофон чекає на фразу, запис не зберігається" }[m])
        + (m === "ptt" ? row("Клавіша рації", btn("ptt", grab === "ptt" ? "Натисни клавішу…" : esc(keyName(ST.pttKey || "ControlRight")))) : "")
        + (m === "phrase" ? row("Щоб почати", text("wakePhrase", "Skynet привіт", "Фраза початку")) + row("Щоб завершити", text("endPhrase", "Skynet відбій", "Фраза завершення")) + `<div class="op-msg" data-wst>${esc((window.SkVoice && window.SkVoice.wakeStatus) || "")}</div>` : ""))
      + group("Розпізнавання мови", !eng ? wait : row("Модель", pick('data-sel="eng"', "Модель розпізнавання", engs.map((o) => [o.id, o.name.split(" — ")[0]]), eng.model) + btn("etest", "Перевірити"), esc(((cur || {}).name || "").split(" — ")[1] || "")) + `<div class="op-msg ${smsg[0]}">${esc(smsg[1])}</div>`)
      + ((C.cloud || []).length ? group("Хмарні голоси", C.cloud.map((c) => row(esc(c.name), c.connected ? `<span class="op-ok">підключено</span>${btn("cdrop", "Відключити", `data-v="${esc(c.id)}"`)}` : `<input class="op-in" type="password" data-ckey="${esc(c.id)}" placeholder="Ключ API" autocomplete="off" aria-label="Ключ ${esc(c.name)}">${btn("cadd", "Підключити", `data-v="${esc(c.id)}"`)}`)).join("")) : "");
  }, async () => {
    const [eng, cl] = await Promise.all([api("/voice/engine").catch(() => ({ options: [] })), api("/voice/cloud").catch(() => [])]);
    Object.assign(C, { eng, cloud: cl });
    C.eleven = cloud("elevenlabs").connected ? await api("/voice/cloud/elevenlabs/voices").catch(() => []) : [];
  });
  async function listen() {
    const b = window.SkBackend; await b.ready;
    const r = await fetch(b.state.url + "/voice/speak", { method: "POST", headers: { Authorization: "Bearer " + b.state.token, "Content-Type": "application/json" }, body: JSON.stringify({ text: "Привіт! Я Скайнет. Чим можу допомогти?", voice: ST.agentVoice || "male" }) });
    if (!r.ok) throw new Error(((await r.json().catch(() => ({}))).error || {}).message || "Озвучка зараз недоступна");
    await new Audio(URL.createObjectURL(await r.blob())).play();
  }

  /* ================= Доступ ================= */
  const CATS = [["files", "Файли"], ["browser", "Браузер агента"], ["windows", "Програми й вікна"], ["input", "Миша й клавіатура"], ["web", "Інтернет"], ["media", "Музика"], ["tasks", "Задачі"], ["memory", "Пам'ять"], ["macro", "Макроси"], ["custom", "Скрипти"]];
  const RULES = [["allow", "Дозволено"], ["ask_user", "Питати"], ["deny", "Заборонено"]], DEFR = { read_only: "allow", low: "allow", high: "ask_user", critical: "ask_user" };
  let find = "", trust = false;
  const tname = (t) => { const l = window.SkNodes && window.SkNodes.labels && window.SkNodes.labels[t.name]; return (l && l[0]) || (t.label !== t.name && t.label) || String(t.description || t.name).split(/[.(:]/)[0]; };
  const toolRows = () => {
    if (!C.tools) return wait;
    const q = find.trim().toLowerCase(), list = C.tools.filter((t) => t.risk !== "read_only" && (!q || `${tname(t)} ${t.description} ${t.name}`.toLowerCase().includes(q)));
    return list.length ? list.map((t) => row(esc(tname(t)), pick(`data-rule="${esc(t.name)}"`, tname(t), RULES, t.rule || DEFR[t.risk]))).join("") : none("Такої дії немає");
  };
  /* ---- Теки: що агентові можна відкривати, а що ні. Перевіряє ядро, тут лише вибір ---- */
  const leaf = (p) => String(p).replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
  const ICF = '<svg viewBox="0 0 64 48" aria-hidden="true"><path d="M2 8a6 6 0 0 1 6-6h15l7 7h26a6 6 0 0 1 6 6v4H2z" opacity=".75"/><rect x="2" y="13" width="60" height="33" rx="7"/></svg>';
  function folders() {
    const a = C.access;
    if (!a) return group("Теки", wait);
    const only = a.mode === "only", other = { allowed: "blocked", blocked: "allowed" };
    const NAMES = { Desktop: "Робочий стіл", Documents: "Документи", Downloads: "Завантаження", Pictures: "Фото", Music: "Музика", Videos: "Відео" };
    const open = only ? a.allowed : (a.common || []).filter((p) => !a.blocked.includes(p));
    const items = { allowed: open, blocked: a.blocked };
    const tile = (path, list) => `<div class="fd" draggable="true" data-fd="${esc(path)}" data-list="${list}" title="${esc(path)}">${ICF}<b>${esc(NAMES[leaf(path)] || leaf(path))}</b><small>${list === "allowed" ? "читати й змінювати" : "закрита"}</small>
      <span>${!only && list === "allowed" ? `<button data-act="fmove" data-v="${esc(path)}" data-list="${list}" title="Закрити">⇄</button>` : ""}${only ? `<button data-act="fmove" data-v="${esc(path)}" data-list="${list}" title="${list === "allowed" ? "Закрити" : "Дозволити"}">⇄</button>` : ""}${only || list === "blocked" ? `<button data-act="fdel" data-v="${esc(path)}" data-list="${list}" title="Прибрати зі списку" aria-label="Прибрати ${esc(leaf(path))}">×</button>` : ""}</span></div>`;
    const panel = (list, title, empty, foot) => `<div class="fd-panel ${list}" data-drop="${list}"><h4>${title}</h4><div class="fd-grid">${items[list].map((p) => tile(p, list)).join("")}${only || list === "blocked" ? `<button class="fd add" data-act="fadd" data-v="${list}"><i>+</i><b>Додати теку</b></button>` : ""}</div>${items[list].length ? "" : `<p>${empty}</p>`}${foot}</div>`;
    const limited = only || a.blocked.length;
    return group("Теки", `<div class="fd-two">${panel("allowed", "Можна", "Поки лише робоча тека й нотатки Скайнета.", `<p class="fd-note">Файл із закритої теки я не відкрию і не зміню своїми файловими інструментами.</p>`)}${panel("blocked", "Не можна", "Перетягни теку сюди, і я в неї не зайду.", only ? "<p>Усе, чого немає ліворуч, теж закрите.</p>" : "")}</div>
      <div class="op-row op-col">${seg("amode", [["all", "Усе, крім закритих"], ["only", "Лише дозволені"]], a.mode)}</div>
      ${limited ? row("Термінал і скрипти", sw("term", a.terminal, "Термінал і скрипти"), a.terminal ? "увімкнено: команда може дістатися й до закритої теки" : "вимкнено, доки є закриті теки, бо команда могла б їх обійти") : ""}
      ${none("Файл із закритої теки агент не прочитає і не змінить своїми файловими інструментами. Те, що видно на екрані, ця заборона не ховає.")}`);
  }
  async function putAccess(next) { C.access = await put("/agent/access", { mode: next.mode, allowed: next.allowed, blocked: next.blocked, terminal: next.terminal }); }
  function moveFolder(path, from, to) {
    const a = JSON.parse(JSON.stringify(C.access));
    if (from) a[from] = a[from].filter((p) => p !== path);
    if (to && !a[to].includes(path) && !(to === "allowed" && a.mode !== "only")) a[to].push(path);
    return putAccess(a);
  }
  function pickFolder(list) {
    const box = document.createElement("div"); box.className = "lk-pick";
    box.innerHTML = `<div role="dialog" aria-label="Обрати теку"><h3>${list === "blocked" ? "Яку теку закрити" : "Яку теку дозволити"}</h3><p class="fd-path"></p><ul></ul><button class="done">Обрати цю теку</button><button class="fd-cancel">Скасувати</button></div>`;
    document.body.appendChild(box);
    let cur = null;
    const close = () => { box.remove(); removeEventListener("keydown", key, true); };
    const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    addEventListener("keydown", key, true);
    const go = async (path) => {
      try { cur = await api("/agent/access/dirs?path=" + encodeURIComponent(path || "")); } catch (e) { return say(e.message); }
      box.querySelector(".fd-path").textContent = cur.path;
      box.querySelector("ul").innerHTML = (cur.parent ? `<li><button data-go="${esc(cur.parent)}">← Вище</button></li>` : cur.drives.map((d) => `<li><button data-go="${esc(d)}">Диск ${esc(d)}</button></li>`).join(""))
        + cur.dirs.map((n) => `<li><button data-go="${esc(cur.path.replace(/[\\/]+$/, "") + "\\" + n)}">${esc(n)}</button></li>`).join("");
      box.querySelector("ul").scrollTop = 0;
    };
    box.onclick = async (e) => {
      const g = e.target.closest("[data-go]"); if (g) return go(g.dataset.go);
      if (e.target === box || e.target.closest(".fd-cancel")) return close();
      if (e.target.closest(".done") && cur) { try { await moveFolder(cur.path, "", list); close(); draw(); } catch (er) { say(er.message); } }
    };
    go("");
  }
  page("access", (el) => {
    const p = C.perm, t = p && p.trusted, mode = trust ? "trusted" : p && p.mode;
    const text = { ask: "Перед кожною дією, що щось змінює, питає тебе.", smart: "Файли й вікна чіпає сам. Повідомлення, введення тексту й команди робить лише з дозволу.", trusted: t ? `Довіра діє ще ${Math.max(1, Math.round(t.seconds_left / 60))} хв.` : "Обери, що дозволити і на скільки." }[mode] || "";
    const form = mode === "trusted" && !t ? `<div class="op-checks">${CATS.map(([v, n]) => `<label><input type="checkbox" value="${v}"${["files", "browser", "windows", "web"].includes(v) ? " checked" : ""}>${n}</label>`).join("")}</div><div class="op-foot">${pick("data-tmin", "На скільки", [[15, "15 хвилин"], [30, "30 хвилин"], [60, "1 година"], [240, "4 години"]], 60)}${btn("tgo", "Увімкнути довіру", MAIN)}</div>` : t ? `<div class="op-foot">${btn("tstop", "Зупинити довіру")}</div>` : "";
    el.innerHTML = folders() + group("Самостійність", !p ? wait : `<div class="op-row op-col">${seg("mode", [["ask", "Питати все"], ["smart", "Розумно"], ["trusted", "Довіряю"]], mode)}<small class="op-d">${text}</small></div>${form}`)
      + group("Завжди питає", none("Оплата, повідомлення людям, видалення файлів і системні команди. Паролі, картки й коди з SMS не вводить ніколи."))
      + group("Дозволи окремих дій", `<input class="op-in op-find" data-find type="search" placeholder="Знайти дію" value="${esc(find)}" aria-label="Знайти дію"><div class="op-list" data-tools>${toolRows()}</div>`);
  }, async () => {
    const [perm, tools, access] = await Promise.all([api("/agent/permissions").catch(() => C.perm), api("/agent/tools").catch(() => ({ tools: [] })), api("/agent/access").catch(() => C.access)]);
    Object.assign(C, { perm, tools: tools.tools, access });
  });

  /* ================= Клавіші ================= */
  const ACTS = [["voice", "Розмова голосом"], ["window", "Показати або сховати вікно"], ["desk", "Наступний стіл"], ["phrase", "Надіслати фразу в чат"]];
  const caps = (k) => String(k || "").split("+").filter(Boolean).map((x) => `<kbd>${esc({ Super: "Win", Space: "Пробіл", Escape: "Esc" }[x] || x)}</kbd>`).join("");
  page("binds", (el) => {
    const bs = bindDefaults();
    const one = (b) => `<div class="op-row op-bind"><button class="op-keys" data-act="bkey" data-v="${esc(b.id)}" aria-label="Змінити комбінацію">${grab === b.id ? "<em>Натисни комбінацію…</em>" : caps(b.keys)}</button>
      ${pick(`data-bact="${esc(b.id)}"`, "Дія", ACTS, b.action)}${btn("bdel", "Прибрати", `data-v="${esc(b.id)}"`)}
      ${b.action === "phrase" ? `<input class="op-in op-wide" data-bx="${esc(b.id)}" value="${esc(b.extra || "")}" placeholder="Яку фразу надіслати" aria-label="Фраза">` : ""}</div>`;
    el.innerHTML = '<section class="op-g kb-card" data-kbd></section>' + group("Працюють у будь-якій програмі", (bs.length ? bs.map(one).join("") : none("Поки жодної комбінації")) + `<div class="op-foot">${btn("badd", "Додати комбінацію", MAIN)}</div>`)
      + group("У вікні Скайнета", [["Ctrl+N", "Новий чат"], ["Ctrl+B", "Шторка дня"], ["Escape", "Закрити те, що відкрито"]].map(([k, n]) => row(n, `<span class="op-keys op-still">${caps(k)}</span>`)).join(""))
      + none("Комбінацію для сценарію задають у самому сценарії.");

    if (window.SkKeys) window.SkKeys.mount(el.querySelector("[data-kbd]"));
  });
  function capture(id, done, cancel) { // чекаємо на натискання просто в сторінці, без окремого вікна
    grab = id; draw();
    const off = () => { removeEventListener("keydown", on, true); removeEventListener("pointerdown", out, true); grab = ""; };
    const out = () => { off(); if (cancel) cancel(); setTimeout(draw, 0); };
    const on = (e) => { e.preventDefault(); e.stopImmediatePropagation(); if (e.code === "Escape") return out(); if (done(e) === false) return; off(); draw(); };
    addEventListener("keydown", on, true); setTimeout(() => grab === id && addEventListener("pointerdown", out, true), 0);
  }
  const bindKey = (id, fresh) => capture(id, (e) => {
    if (/^(Control|Alt|Shift|Meta)/.test(e.code)) return false;
    const k = e.code.replace(/^(Key|Digit)/, "").replace("Backquote", "`").replace("Minus", "-").replace("Equal", "="), x = bindDefaults().find((q) => q.id === id);
    if (x) { x.keys = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super", k].filter(Boolean).join("+"); keep(); syncBinds(true); }
  }, fresh && (() => ACT.bdel({ dataset: { v: id } })));

  /* ================= Острівець ================= */
  const flag = (k, def) => (localStorage.getItem("skynet.island." + k) ?? def) === "1";
  const ISLE = [["eyes", "Очі", "стежать за курсором, а під час гри просто дивляться", "1"], ["wave", "Рідкі краї під музику", "край хвилюється, поки щось грає", "1"], ["lyrics", "Тексти пісень", "назва й виконавець ідуть на lrclib.net", "1"]];
  page("island", (el) => {
    const on = !(window.SkIslandDesk && !window.SkIslandDesk.enabled);
    el.innerHTML = `<div class="op-isle${on ? "" : " off"}${flag("eyes", "1") ? " eyes" : ""}${flag("wave", "1") ? " wave" : ""}${flag("lyrics", "1") ? " ly" : ""}" aria-hidden="true"><div class="isl"><span class="e"><i></i><i></i></span><span class="c"></span><span class="t"><span>Назва пісні · Виконавець</span><span>рядок із <em>пісні</em> під музику</span></span><span class="h">${new Date().toTimeString().slice(0, 5)}</span></div></div>`
      + group("Острівець", row("Показувати", sw("isle", on, "Показувати острівець"), "угорі екрана, поверх інших програм"))
      + group("Що в ньому", ISLE.map(([k, n, h, def]) => row(n, sw("isle:" + k, flag(k, def), n), h)).join(""))
      + (window.SkPet ? group("Маскот", row("Живе на робочому столі", sw("pet", window.SkPet.enabled, "Маскот на робочому столі"), "ходить екраном, сидить на вікнах, реагує на роботу агента") + row("Розмір", seg("petsize", [["s", "Малий"], ["m", "Середній"], ["l", "Великий"]], window.SkPet.size))) : "");
  });

  /* ================= Про Скайнет ================= */
  page("about", (el) => {
    const s = (window.SkUpdate && window.SkUpdate.state) || {}, i = s.info || {};
    const txt = s.busy ? s.msg || "Оновлюю…" : s.err || (s.available ? "Є нова версія" : s.msg || (i.current ? "Версія " + i.current : i.note || "Остання версія"));
    el.innerHTML = `<div class="op-tiles">${tile("memory", "Пам'ять", "Теки й факти", "що агент бачить")}${tile("binds", "Клавіші", "Комбінації", "швидкий доступ")}${tile("island", "Острівець", "Смужка вгорі", "музика, очі, текст")}</div>` + group("Оновлення", row(esc(txt), btn("updcheck", "Перевірити") + (s.available && !s.busy ? btn("updgo", "Встановити", MAIN) : "")))
      + group("Де лежать дані", none("Чати, нотатки й пам'ять зберігаються на цьому комп'ютері. Ключі лежать у файлі .env поруч із програмою або у сховищі Windows."));
  });

  /* ---------- сторінка ---------- */
  let host = null, seq = 0;
  // вікно може зʼєднуватися зі сторінкою вже після mount, тому isConnected тут не питаємо

  const pane = () => host && host.querySelector(".op-pane");
  let query = "";
  const SYN = { "Годинник": "час годинник стрілки цифри", "Твій колір": "колір акцент тема", "Фон": "шпалери фон картинка гори ліс море ніч", "Теки": "тека папка файли доступ заборона", "Самостійність": "дозвіл питати" };
  function results() { // пошук іде по тих самих сторінках і показує самі перемикачі: міняти можна прямо тут
    const q = query.toLowerCase(), out = [], tmp = document.createElement("div");
    for (const [id, name] of NAV) {
      PAGES[id].view(tmp);
      tmp.querySelectorAll(".op-g").forEach((g) => {
        const h = g.querySelector("h3"), title = h ? h.textContent : "";
        if (`${title} ${SYN[title] || ""}`.toLowerCase().includes(q)) return out.push([id, name, title, g.innerHTML.replace(/<h3>.*?<\/h3>/, "")]);
        const rows = [...g.querySelectorAll(".op-row")].filter((r) => { const n = r.querySelector(".op-n"); return n && n.textContent.toLowerCase().includes(q); });
        if (rows.length) out.push([id, name, title, rows.map((r) => r.outerHTML).join("")]);
      });
    }
    const y = host.scrollTop;
    pane().innerHTML = out.length ? out.slice(0, 12).map(([id, page_, title, html]) => `<section class="op-g lv-found"><h3>${title}<button data-hit="${id}" data-n="${esc(title)}">${esc(page_)} ›</button></h3>${html}</section>`).join("") : none("Нічого не знайшлось");
    host.scrollTop = y;
  }
  async function search(v) {
    query = v.trim(); if (!query) return open(ST.settab);
    results();
    if (!search.ready) { search.ready = true; await Promise.all(Object.values(PAGES).map((p) => p.load && p.load().catch(() => {}))); if (query) results(); }
  }
  function jump(id, name) {
    query = ""; host.querySelector("[data-q]").value = ""; open(id);
    const x = [...pane().querySelectorAll(".op-row .op-n > span, h3")].find((e) => e.textContent.trim() === name), line = x && (x.closest(".op-row") || x);
    if (line) { line.scrollIntoView({ block: "center" }); line.classList.add("op-flash"); setTimeout(() => line.classList.remove("op-flash"), 1600); }
  }
  function draw() {
    const el = pane(); if (!el) return;
    if (query) return results();
    const f = document.activeElement;
    if (f && el.contains(f) && /^(TEXTAREA|INPUT)$/.test(f.tagName) && !/^(range|checkbox)$/.test(f.type)) return; // людина друкує: не чіпаємо сторінку
    const y = host.scrollTop, ly = [...el.querySelectorAll(".op-list")].map((x) => x.scrollTop), key = f && el.contains(f) && ["act", "v", "seg", "sw", "sel", "lev", "knob", "huer", "hue", "rule"].filter((k) => f.dataset[k] != null).map((k) => `[data-${k}="${CSS.escape(f.dataset[k])}"]`).join("");
    PAGES[ST.settab].view(el); host.scrollTop = y; el.querySelectorAll(".op-list").forEach((x, i) => { x.scrollTop = ly[i] || 0; });
    if (key) { const n = el.querySelector(key); if (n) n.focus({ preventScroll: true }); }
  }
  async function reload() { const n = ++seq, p = PAGES[ST.settab]; if (!p.load) return; try { await p.load(); } catch (_) {} if (n === seq) draw(); }
  function open(id, anim) {
    ST.settab = known(id); keep(); if (!pane()) return;
    query = ""; const box = host.querySelector("[data-q]"); if (box) box.value = "";
    host.querySelectorAll("[data-nav]").forEach((b) => { if (b.dataset.nav === ST.settab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    grab = ""; host.scrollTop = 0; const el = pane(); host.querySelector(".op-head").innerHTML = headHtml(ST.settab); PAGES[ST.settab].view(el);
    if (anim && !matchMedia("(prefers-reduced-motion:reduce)").matches) el.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "cubic-bezier(.23,1,.32,1)" });
    reload();
  }

  /* дія повертає false, якщо сама перемалювала сторінку */
  const ACT = {
    fadd: (b) => { pickFolder(b.dataset.v); return false; },
    fdel: (b) => moveFolder(b.dataset.v, b.dataset.list, ""),
    fmove: (b) => moveFolder(b.dataset.v, b.dataset.list, b.dataset.list === "allowed" ? "blocked" : "allowed"),
    go: (b) => { open(b.dataset.v, true); return false; }, desks: () => { window.SkDesks && window.SkDesks.open(); return false; }, prov: () => { openProv(); return false; },
    model: (b) => { const r = b.getBoundingClientRect(); openModelMenu(r.left, Math.min(innerHeight - 340, r.bottom + 6)); return false; },
    prdrop: async (b) => { await api("/providers/" + encodeURIComponent(b.dataset.v), { method: "DELETE" }); try { await window.SkBackend.syncProvider(); } catch (_) {} },
    forget: (b) => api("/agent/memory/" + b.dataset.v, { method: "DELETE" }), cdel: (b) => api("/agent/custom-tools/" + encodeURIComponent(b.dataset.v), { method: "DELETE" }),
    tgoff: () => api("/integrations/telegram", { method: "DELETE" }),
    tgon: async () => { const i = pane().querySelector("[data-tok]"), v = i.value.trim(); if (!v) throw new Error("Спочатку встав токен"); await put("/integrations/telegram", { token: v }); i.value = ""; i.blur(); },
    listen: async () => { vmsg = ["", "Готую…"]; draw(); try { await listen(); vmsg = ["", ""]; } catch (e) { vmsg = ["err", e.message]; } draw(); return false; },
    etest: async () => { smsg = ["", "Читаю фразу й слухаю…"]; draw(); try { const r = await api("/voice/engine/test", { method: "POST" }); smsg = r.ok ? ["ok", `Почув: «${r.text}»`] : ["err", "Нічого не розпізнав"]; } catch (e) { smsg = ["err", e.message]; } draw(); return false; },
    cadd: async (b) => { const k = pane().querySelector(`[data-ckey="${b.dataset.v}"]`).value.trim(); if (!k) throw new Error("Спочатку встав ключ"); await put("/voice/cloud/" + b.dataset.v, { key: k }); },
    cdrop: (b) => api("/voice/cloud/" + b.dataset.v, { method: "DELETE" }),
    ptt: () => { capture("ptt", (e) => { const mod = /^(Control|Alt|Shift|Meta)/.test(e.code); ST.pttKey = mod ? e.code : (e.ctrlKey ? "Ctrl+" : "") + (e.altKey ? "Alt+" : "") + (e.shiftKey ? "Shift+" : "") + e.code; setMode("ptt"); }); return false; },
    bkey: (b) => { bindKey(b.dataset.v); return false; },
    badd: () => { const id = "b" + Date.now().toString(36); bindDefaults().push({ id, keys: "", action: "voice", label: "", icon: "zap", extra: "" }); bindKey(id, true); return false; },
    bdel: (b) => { const bs = bindDefaults(), i = bs.findIndex((x) => x.id === b.dataset.v); if (i >= 0) bs.splice(i, 1); keep(); syncBinds(false); },
    tgo: async () => { const el = pane(); await put("/agent/trusted", { minutes: +el.querySelector("[data-tmin]").value, categories: [...el.querySelectorAll(".op-checks input:checked")].map((i) => i.value), paths: [], domains: [] }, "POST"); trust = false; },
    tstop: () => api("/agent/trusted", { method: "DELETE" }),
    updcheck: () => window.SkUpdate.check(true), updgo: () => { window.SkUpdate.install(); },
  };
  const SEG = { petsize: (v) => { window.SkPet.resize(v); draw(); },
    amode: (v) => putAccess({ ...C.access, mode: v }),
    theme: (v) => { ST.eveAuto = v === "auto"; setEvening(v === "eve"); }, bg: (v) => { desk().bgm = v; deskDone(); }, vmode: (v) => setMode(v),
    mode: async (v) => { trust = v === "trusted" && !(C.perm && C.perm.trusted); if (v !== "trusted") C.perm = await put("/agent/permissions", { mode: v }); },
  };
  async function act(fn, b) {
    b.classList.add("busy");
    try { const r = fn(b), later = r && r.then; if ((await r) !== false) { draw(); if (later) reload(); } }
    catch (e) { const m = b.dataset.act === "tgon" && pane().querySelector("[data-msg]"); if (m) { m.className = "op-msg err"; m.textContent = e.message; } else say(e.message); }
    finally { b.classList.remove("busy"); }
  }
  /* перемикач рухається одразу, а якщо ядро відмовило, повертається назад */
  function flip(t, run) {
    const v = t.getAttribute("aria-checked") !== "true"; t.setAttribute("aria-checked", v);
    Promise.resolve().then(() => run(v)).catch((e) => { t.setAttribute("aria-checked", !v); say(e.message); });
  }
  function click(e) {
    const t = e.target.closest("button"); if (!t) return; const d = t.dataset;
    if (d.nav) return open(d.nav, true);
    if (d.chip) { const box = pane().querySelector("[data-persona]"), v = box.value.trim(); if (!v.toLowerCase().includes(d.chip.toLowerCase())) box.value = v ? v.replace(/[.,]?$/, ", ") + d.chip.toLowerCase() : d.chip; ST.persona = box.value; keep(); return; }
    if (d.hit) return jump(d.hit, d.n);
    if (d.face) { ST.clock = d.face; keep(); window.SkClock && window.SkClock.apply(); return draw(); }
    if (d.sky) { ST.sky = d.sky; desk().bgm = "mount"; deskDone(); window.SkClock && window.SkClock.apply(); return draw(); }
    if (d.sw === "sec") return flip(t, (v) => { ST.sec = v; keep(); window.SkClock && window.SkClock.apply(); setTimeout(draw, 170); });
    if (d.sw === "greet") return flip(t, (v) => { ST.greet = v; keep(); });
    if (d.sw === "term") return flip(t, async (v) => { await putAccess({ ...C.access, terminal: v }); draw(); });
    if (d.sw === "speak") return flip(t, (v) => { speak(v); setTimeout(draw, 170); });
    if (d.sw === "lite") return flip(t, (v) => window.SkPerf.lite(v));
    const isle = () => pane().querySelector(".op-isle");
    if (d.sw === "pet") return flip(t, (v) => window.SkPet.set(v));
    if (d.sw === "isle") return flip(t, (v) => { isle().classList.toggle("off", !v); return window.SkIslandDesk && window.SkIslandDesk.set(v); });
    if (d.sw && d.sw.startsWith("isle:")) return flip(t, (v) => { isle().classList.toggle({ eyes: "eyes", wave: "wave", lyrics: "ly" }[d.sw.slice(5)], v); localStorage.setItem("skynet.island." + d.sw.slice(5), v ? "1" : "0"); });
    if (d.sw) return flip(t, async (v) => { const i = +d.sw.split(":")[1]; C.folders[i].on = v; try { await put("/agent/folders", { paths: C.folders.filter((f) => f.on).map((f) => f.path) }); } catch (err) { C.folders[i].on = !v; throw err; } });
    if (d.seg) return act(() => SEG[d.seg](d.v), t);
    if (d.hue) { desk()[d.hue] = d.v === "" ? null : +d.v; deskDone(); return draw(); }
    if (d.act) act(ACT[d.act], t);
  }
  function change(e) {
    const t = e.target, d = t.dataset;
    if (d.sel === "idle") { ST.idleDim = +t.value; keep(); }
    else if (d.sel === "city") { ST.wcity = t.value; keep(); try { loadWeather(); } catch (_) {} }
    else if (d.deskName != null) { desk().n = t.value.trim() || desk().n; deskDone(); draw(); }
    else if (d.sel === "voice") { ST.agentVoice = t.value; vmsg = ["", ""]; keep(); }
    else if (d.sel === "eng") { smsg = ["", "Перемикаю…"]; draw(); put("/voice/engine", { model: t.value }).then(() => { smsg = ["ok", "Готово. Перша фраза піде трохи довше."]; }, (err) => { smsg = ["err", err.message]; }).then(reload); }
    else if (d.time) { ST[d.time] = t.value; deskDone(); }
    else if (d.txt) { ST[d.txt] = t.value.trim(); setMode(vmode()); }
    else if (d.huer) draw();
    else if (d.rule) { const x = C.tools.find((q) => q.name === d.rule), decision = t.value === DEFR[x.risk] ? null : t.value; put(`/agent/tools/${encodeURIComponent(x.name)}/rule`, { decision }).then(() => { x.rule = t.value; }, (err) => { say(err.message); draw(); }); }
    else if (d.bact) { bindDefaults().find((q) => q.id === d.bact).action = t.value; keep(); syncBinds(true); draw(); }
    else if (d.bx) { bindDefaults().find((q) => q.id === d.bx).extra = t.value.trim(); keep(); }
  }
  let ht = 0, hs = 0, pt = 0;
  const hueLive = (key, v) => { desk()[key] = +v; if (!ht) ht = requestAnimationFrame(() => { ht = 0; try { paint(); } catch (_) {} }); clearTimeout(hs); hs = setTimeout(deskDone, 250); };
  function input(e) {
    const t = e.target, d = t.dataset;
    if (d.dim != null) { ST.dim = +t.value; window.SkClock && window.SkClock.apply(); clearTimeout(pt); pt = setTimeout(keep, 300); }
    else if (d.huer) hueLive(d.huer, t.value);
    else if (d.vis) { const v = VIS(); if (v) { v[d.vis] = d.vis === "opacity" ? 100 - t.value : +t.value; saveVisualSettings(); } }
    else if (d.persona != null) { ST.persona = t.value; clearTimeout(pt); pt = setTimeout(keep, 300); }
    else if (d.find != null) { find = t.value; pane().querySelector("[data-tools]").innerHTML = toolRows(); }
    else if (d.q != null) search(t.value);
  }
  function mount(el) {
    host = el;
    el.innerHTML = `<div class="op-in-wrap"><nav class="op-nav" aria-label="Розділи налаштувань"><input class="op-in op-q" data-q type="search" placeholder="Що змінити?" autocomplete="off" aria-label="Пошук у налаштуваннях">${NAV.map(([id, n, ic]) => `<button data-nav="${id}" title="${n}">${I(ic)}<span>${n}</span></button>`).join("")}</nav><div class="op-main"><header class="op-head"></header><div class="op-pane"></div></div></div>`;
    el.addEventListener("click", click); el.addEventListener("change", change); el.addEventListener("input", input);
    el.addEventListener("dragstart", (e) => { const f = e.target.closest && e.target.closest("[data-fd]"); if (f) e.dataTransfer.setData("text/fd", JSON.stringify([f.dataset.fd, f.dataset.list])); });
    el.addEventListener("dragover", (e) => { const z = e.target.closest("[data-drop]"); if (z && e.dataTransfer.types.includes("text/fd")) { e.preventDefault(); z.classList.add("over"); } });
    el.addEventListener("dragleave", (e) => { const z = e.target.closest("[data-drop]"); if (z && !z.contains(e.relatedTarget)) z.classList.remove("over"); });
    el.addEventListener("drop", (e) => {
      const z = e.target.closest("[data-drop]"), raw = e.dataTransfer.getData("text/fd"); if (!z || !raw) return;
      e.preventDefault(); e.stopPropagation(); z.classList.remove("over");
      const [path, from] = JSON.parse(raw); if (from !== z.dataset.drop) moveFolder(path, from, z.dataset.drop).then(draw, (er) => say(er.message));
    });
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target.dataset.tok != null) el.querySelector('[data-act="tgon"]').click();
      if (e.key === "Enter" && e.target.dataset.q != null) { const h = el.querySelector("[data-hit]"); if (h) h.click(); }
    });
    open(ST.settab);
  }
  addEventListener("sk-wake", (e) => { const s = pane() && pane().querySelector("[data-wst]"); if (s) s.textContent = e.detail || ""; });
  const bf = bodyFor, wb = wireBody;
  bodyFor = function (t) { return t.app === "set" ? '<div class="op" data-quiet></div>' : bf(t); };
  wireBody = function (t, body) { if (t.app !== "set") return wb(t, body); body.dataset.tid = t.id; body.classList.add("flush"); mount(body.querySelector(".op")); };
  // раніше після кожної зміни моделі перемальовувався весь розділ: досить оновити відкриту сторінку
  refreshSetChats = function () { if (pane()) reload(); };
  window.SkOpts = { open, draw };
})();
