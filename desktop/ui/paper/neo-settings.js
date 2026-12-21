/* Скайнет · необруталізм: вкладки Налаштувань, що керують ядром по-справжньому.
   Агент (пам'ять, правила інструментів, журнал), Голос, Доступи (з режимом довіри на час), Інтеграції.
   Кожна вкладка читає й пише ті самі адреси ядра, що й класичне вікно. */
(() => {
  "use strict";
  const { $, $$, esc, icon, LS, api, B, Models, toast, modal, render } = Neo;
  const offline = (el, what) => { el.innerHTML = `<div class="empty">${esc(what)} видно, коли Скайнет запущено на ПК.</div>`; };
  const when = (t) => { const d = new Date(typeof t === "number" && t < 1e12 ? t * 1000 : t); return isNaN(d) ? "" : d.toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };

  /* ================= АГЕНТ ================= */
  const RULE = { allow: ["Сам", "var(--mint)"], ask_user: ["Питати", "var(--butter)"], deny: ["Ніколи", "var(--peach)"] };
  const RISK = { read_only: "лише читає", low: "дрібне", medium: "змінює", high: "ризиковане", critical: "критичне" };
  const TONES = [
    ["Коротко й по ділу", "Відповідай максимально коротко, без вступів і зайвих пояснень. Спершу результат."],
    ["Друг", "Говори на «ти», по-дружньому, з легким гумором, але без зайвої балаканини."],
    ["Суворий помічник", "Говори стримано й чітко, як дисциплінований асистент. Без жартів і емодзі."],
    ["Вчитель", "Пояснюй просто й крок за кроком, наводь приклади, питай, чи все зрозуміло."],
    ["Джарвіс", "Звертайся ввічливо й трохи іронічно, як вишуканий дворецький-ШІ. Називай мене «шефе»."],
  ];
  render.agent = async (el) => {
    el.innerHTML = `<section class="card persona" style="margin-bottom:16px"><h2>${icon("chat")}Як я з тобою говорю</h2>
        <div class="muted" style="margin-bottom:10px">Напиши своїми словами, який у мене характер. Я додам це до кожної розмови. Правила безпеки важливіші за цей текст.</div>
        <div class="opts" id="tones" style="margin-bottom:12px">${TONES.map(([n], i) => `<button class="chip" data-tone="${i}">${esc(n)}</button>`).join("")}</div>
        <label class="sr" for="persona">Характер агента</label>
        <textarea class="field" id="persona" rows="4" maxlength="1500" placeholder="Напр.: Говори на ти, жартуй мало, відповідай українською. Перед важливою дією нагадуй, що саме збираєшся зробити.">${esc(LS.get("persona", ""))}</textarea>
        <div class="row" style="margin-top:10px;justify-content:space-between"><span class="muted" id="pcnt"></span><span class="muted" id="psaved"></span></div></section>
      <div class="grid g2" style="align-items:start">
      <section class="card"><h2>${icon("brain")}Що я про тебе пам'ятаю</h2><div class="list" id="facts"><div class="empty">Завантажую…</div></div>
        <div class="muted" style="margin-top:10px">Скажи в чаті «запам'ятай…», і факт з'явиться тут. Зайве видаляй.</div></section>
      <section class="card"><h2>${icon("clock")}Що я робив</h2><div class="list" id="journal"><div class="empty">Завантажую…</div></div></section>
      <section class="card" style="grid-column:1/-1"><h2>${icon("wand")}Мої вміння<span class="grow"></span></h2>
        <div class="row" style="gap:8px;margin-bottom:12px;flex-wrap:wrap"><label class="search grow" style="max-width:340px"><span class="sr">Пошук уміння</span>${icon("search")}<input id="tq" placeholder="Пошук уміння"></label>
          <div class="opts" id="tf"><button class="opt" aria-pressed="true" data-tf="">Усі</button><button class="opt" aria-pressed="false" data-tf="ask_user">Питаю</button><button class="opt" aria-pressed="false" data-tf="deny">Заборонені</button></div></div>
        <div class="tools-grid" id="tools"><div class="empty">Завантажую…</div></div></section></div>`;
    const pa = $("#persona", el), cnt = () => { $("#pcnt", el).textContent = pa.value.length + " / 1500"; };
    let pt = 0; cnt();
    pa.addEventListener("input", () => { cnt(); clearTimeout(pt); pt = setTimeout(() => { LS.set("persona", pa.value); $("#psaved", el).textContent = "збережено"; }, 400); });
    $$("[data-tone]", el).forEach((b) => b.addEventListener("click", () => { pa.value = TONES[+b.dataset.tone][1]; pa.dispatchEvent(new Event("input")); }));
    if (!(await Neo.ready)) { ["facts", "journal", "tools"].forEach((id) => offline($("#" + id, el), "Пам'ять і вміння")); return; }
    const paintFacts = async () => {
      const box = $("#facts", el); if (!box) return;
      let facts = []; try { facts = await api("/agent/memory"); } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
      box.innerHTML = facts.length ? facts.map((f) => `<div class="li" style="background:var(--paper)"><span class="grow" style="font-weight:700">${esc(f.text)}</span><button class="btn sm ico" data-forget="${f.id}" aria-label="Забути">${icon("trash")}</button></div>`).join("") : `<div class="empty">Поки нічого не запам'ятав.</div>`;
      $$("[data-forget]", box).forEach((b) => b.addEventListener("click", async () => { try { await api("/agent/memory/" + b.dataset.forget, { method: "DELETE" }); toast("Забув"); paintFacts(); } catch (e) { toast(e.message); } }));
    };
    const paintJournal = async () => {
      const box = $("#journal", el); if (!box) return;
      let rows = []; try { rows = (await api("/agent/journal?limit=30")).slice(-12).reverse(); } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
      box.innerHTML = rows.length ? rows.map((r) => `<div class="li" style="background:var(--paper)"><span class="badge" style="background:${r.outcome === "ok" ? "var(--mint)" : "var(--peach)"}">${r.outcome === "ok" ? "ок" : esc(r.outcome)}</span><span class="grow" style="min-width:0"><b style="display:block">${esc(r.tool)}</b><span class="muted" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.summary)}</span></span><span class="muted">${when(r.at)}</span></div>`).join("") : `<div class="empty">Ще не було дій.</div>`;
    };
    let tools = [], tf = "", tq = "";
    const paintTools = () => {
      const box = $("#tools", el); if (!box) return;
      const list = tools.filter((t) => (!tf || t.rule === tf) && (!tq || (t.label + " " + t.name + " " + t.description).toLowerCase().includes(tq)));
      box.innerHTML = list.length ? list.slice(0, 120).map((t) => `<div class="tool"><div class="grow" style="min-width:0"><b>${esc(t.label || t.name)}</b><span class="muted">${esc(t.description || "")}</span></div>
        <div class="rule">${t.always_confirm ? `<span class="badge" style="background:var(--peach)" title="Гроші, надсилання людям, видалення: питаю завжди">${icon("lock")}завжди питаю</span>` : Object.keys(RULE).map((r) => `<button class="opt sm" data-tool="${esc(t.name)}" data-rule="${r}" aria-pressed="${t.rule === r}" style="${t.rule === r ? "background:" + RULE[r][1] : ""}">${RULE[r][0]}</button>`).join("")}</div>
        <span class="muted risk">${esc(RISK[t.risk] || t.risk || "")}</span></div>`).join("") : `<div class="empty">Нічого не знайшов.</div>`;
      $$("[data-rule]", box).forEach((b) => b.addEventListener("click", async () => {
        const t = tools.find((x) => x.name === b.dataset.tool); const r = b.dataset.rule;
        try { await api("/agent/tools/" + encodeURIComponent(t.name) + "/rule", { method: "PUT", body: JSON.stringify({ decision: r }) }); t.rule = r; paintTools(); toast(`«${t.label || t.name}»: ${RULE[r][0].toLowerCase()}`); } catch (e) { toast(e.message); }
      }));
    };
    $("#tq", el).addEventListener("input", (e) => { tq = e.target.value.trim().toLowerCase(); paintTools(); });
    $$("[data-tf]", el).forEach((b) => b.addEventListener("click", () => { tf = b.dataset.tf; $$("[data-tf]", el).forEach((x) => x.setAttribute("aria-pressed", x === b)); paintTools(); }));
    paintFacts(); paintJournal();
    try { tools = (await api("/agent/tools")).tools || []; paintTools(); } catch (e) { $("#tools", el).innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  };

  /* ================= ГОЛОС ================= */
  const SPEAK = [["male", "Остап"], ["female", "Поліна"], ["jarvis", "Джарвіс"], ["friday", "Пятниця"], ["alfred", "Альфред"], ["eva", "Єва"]];
  const LANGS = [["uk", "Українська"], ["ru", "Російська"], ["en", "Англійська"], ["pl", "Польська"]];
  render.voice = async (el) => {
    const v = LS.get("voice", "male"), lang = LS.get("sttLang", "uk"), auto = LS.get("voiceAutoSend", false);
    el.innerHTML = `<div class="grid g2" style="align-items:start">
      <section class="card"><h2>${icon("sound")}Як я говорю</h2>
        <div class="set-row"><b>Голос</b><div class="opts">${SPEAK.map(([id, n]) => `<button class="opt" data-voice="${id}" aria-pressed="${v === id}">${n}</button>`).join("")}</div></div>
        <div class="set-row"><b>Спробувати</b><button class="btn sm m" id="vTest">${icon("play")}Послухати</button></div>
        <div class="muted">Озвучка відповідей: кнопка ${icon("sound")} під повідомленням у чаті. Потрібен інтернет.</div></section>
      <section class="card"><h2>${icon("mic")}Як я слухаю</h2>
        <div class="set-row"><b>Мова</b><div class="opts">${LANGS.map(([id, n]) => `<button class="opt" data-lang="${id}" aria-pressed="${lang === id}">${n}</button>`).join("")}</div></div>
        <div class="set-row"><b>Одразу надсилати</b><button class="toggle" id="vAuto" aria-pressed="${auto}" aria-label="Надсилати після диктовки"></button></div>
        <div class="set-row"><b>Розпізнавання</b><div class="opts" id="eng"><span class="muted">Завантажую…</span></div></div>
        <div class="set-row"><b>Перевірка</b><button class="btn sm" id="eTest">${icon("check")}Перевірити</button><span class="muted" id="eRes"></span></div></section>
      <section class="card" style="grid-column:1/-1"><h2>${icon("globe")}Хмарне розпізнавання</h2><div class="muted" style="margin-bottom:10px">Groq швидкий і добре знає українську. Mistral, Fireworks і Deepgram: запасні варіанти. Ключ лишається на цьому ПК.</div><div class="grid g2" id="cloud"></div></section></div>`;
    $$("[data-voice]", el).forEach((b) => b.addEventListener("click", () => { LS.set("voice", b.dataset.voice); $$("[data-voice]", el).forEach((x) => x.setAttribute("aria-pressed", x === b)); }));
    $$("[data-lang]", el).forEach((b) => b.addEventListener("click", async () => {
      LS.set("sttLang", b.dataset.lang); $$("[data-lang]", el).forEach((x) => x.setAttribute("aria-pressed", x === b));
      try { await api("/settings/stt_language", { method: "PUT", body: JSON.stringify({ value: b.dataset.lang }) }); } catch (_) {}
    }));
    $("#vAuto", el).addEventListener("click", (e) => { const on = !LS.get("voiceAutoSend", false); LS.set("voiceAutoSend", on); e.currentTarget.setAttribute("aria-pressed", on); });
    let audio = null;
    $("#vTest", el).addEventListener("click", async () => {
      if (!B.online) return toast("Озвучка працює, коли ядро на зв'язку");
      try { const r = await Neo.raw("/voice/speak", { method: "POST", body: JSON.stringify({ text: "Привіт! Я Скайнет. Так звучить мій голос.", voice: LS.get("voice", "male") }) });
        if (!r.ok) { const j = await r.json().catch(() => null); throw new Error((j && j.detail && j.detail.message) || "Озвучка недоступна"); }
        if (audio) audio.pause(); audio = new Audio(URL.createObjectURL(await r.blob())); audio.play(); } catch (e) { toast(e.message); }
    });
    if (!(await Neo.ready)) { offline($("#eng", el), "Рушії"); offline($("#cloud", el), "Хмарні рушії"); return; }
    const paintEng = async () => {
      let e; try { e = await api("/voice/engine"); } catch (err) { $("#eng", el).innerHTML = `<span class="muted">${esc(err.message)}</span>`; return; }
      const cur = e.model;
      $("#eng", el).innerHTML = (e.options || []).map((o) => `<button class="opt" data-eng="${esc(o.id)}" aria-pressed="${cur === o.id}" title="${esc(o.name)}">${esc(o.name.split(" — ")[0])}</button>`).join("");
      $$("[data-eng]", el).forEach((b) => b.addEventListener("click", async () => { try { await api("/voice/engine", { method: "PUT", body: JSON.stringify({ model: b.dataset.eng }) }); toast("Рушій змінено"); paintEng(); } catch (err) { toast(err.message); } }));
    };
    $("#eTest", el).addEventListener("click", async (e) => { const b = e.currentTarget; b.disabled = true; $("#eRes", el).textContent = "Перевіряю…"; try { const r = await api("/voice/engine/test", { method: "POST" }); $("#eRes", el).textContent = r.text ? "Почув: «" + r.text + "»" : (r.message || "Працює"); } catch (err) { $("#eRes", el).textContent = err.message; } b.disabled = false; });
    const paintCloud = async () => {
      let list = []; try { list = await api("/voice/cloud"); } catch (err) { $("#cloud", el).innerHTML = `<div class="empty">${esc(err.message)}</div>`; return; }
      $("#cloud", el).innerHTML = list.map((c) => `<div class="li" style="background:var(--paper)"><span class="ic-box" style="background:${c.connected ? "var(--mint)" : "var(--soft)"}">${icon(c.connected ? "check" : "key")}</span><b class="grow">${esc(c.name)}</b>
        ${c.connected ? `<button class="btn sm" data-ctest="${esc(c.id)}">Перевірити</button><button class="btn sm" data-coff="${esc(c.id)}">Відключити</button>` : `<button class="btn sm y" data-con="${esc(c.id)}">Підключити</button>`}</div>`).join("");
      $$("[data-con]", el).forEach((b) => b.addEventListener("click", () => keyModal("Ключ " + b.dataset.con, "API-ключ", async (key) => { await api("/voice/cloud/" + b.dataset.con, { method: "PUT", body: JSON.stringify({ key }) }); paintCloud(); paintEng(); })));
      $$("[data-coff]", el).forEach((b) => b.addEventListener("click", async () => { try { await api("/voice/cloud/" + b.dataset.coff, { method: "DELETE" }); paintCloud(); paintEng(); } catch (err) { toast(err.message); } }));
      $$("[data-ctest]", el).forEach((b) => b.addEventListener("click", async () => { try { const r = await api("/voice/cloud/" + b.dataset.ctest + "/test", { method: "POST" }); toast(r.text ? "Почув: «" + r.text + "»" : "Працює"); } catch (err) { toast(err.message); } }));
    };
    paintEng(); paintCloud();
  };
  function keyModal(title, label, save) {
    modal(title, `<label class="muted" for="kk">${esc(label)}</label><input class="field" id="kk" type="password" autocomplete="off" placeholder="вставь ключ"><div class="muted">Ключ зберігається лише на цьому ПК.</div><button class="btn dark" id="kok">Перевірити й зберегти</button>`, (m, close) => {
      const go = async (e) => { const k = $("#kk", m).value.trim(); if (!k) return; const b = $("#kok", m); b.disabled = true; b.textContent = "Перевіряю…"; try { await save(k); close(); toast("Підключено"); } catch (err) { toast(err.message); b.disabled = false; b.textContent = "Перевірити й зберегти"; } };
      $("#kok", m).addEventListener("click", go); $("#kk", m).addEventListener("keydown", (e) => { if (e.key === "Enter") go(); }); $("#kk", m).focus();
    });
  }

  /* ================= ДОСТУПИ ================= */
  const MODES = [
    { id: "ask", title: "Питати завжди", ico: "hand", bg: "var(--butter)", txt: "Перед кожною дією на ПК питаю дозволу." },
    { id: "smart", title: "Розумно", ico: "brain", bg: "var(--lilac)", txt: "Прості дії роблю сам, ризиковані питаю." },
    { id: "trusted", title: "Довіряю на час", ico: "star", bg: "var(--mint)", txt: "Для вибраних речей і на скільки скажеш: без питань." },
  ];
  const CATS = [["files", "Файли"], ["browser", "Браузер"], ["windows", "Вікна й програми"], ["input", "Миша й клавіатура"], ["web", "Інтернет-пошук"], ["media", "Музика й гучність"], ["tasks", "Задачі"], ["memory", "Пам'ять"]];
  render.access = async (el) => {
    el.innerHTML = `<div class="grid g3" id="modes"></div><div id="trust"></div>
      <div class="grid g2" style="margin-top:16px;align-items:start">
        <section class="card"><h2>${icon("lock")}Завжди питаю</h2><div class="list">${["Оплата й покупки", "Надіслати повідомлення людям", "Видалити файли", "Вхід в акаунти"].map((t) => `<div class="li" style="background:var(--paper)"><span class="ic-box" style="background:var(--peach)">${icon("lock")}</span><b class="grow">${t}</b><span class="badge" style="background:var(--peach)">завжди</span></div>`).join("")}</div>
          <div class="muted" style="margin-top:10px">Ці правила не вимикаються навіть у режимі довіри. Секрети на скріншотах зафарбовуються завжди.</div></section>
        <section class="card"><h2>${icon("folder")}Де я шукаю файли</h2><div class="list" id="fl"><div class="empty">Завантажую…</div></div></section>
      </div>`;
    let st = { mode: "ask" };
    const online = await Neo.ready;
    try { st = await api("/agent/permissions"); } catch (_) { st = { mode: LS.get("demoMode", "ask") }; }
    const paint = () => {
      const box = $("#modes", el); if (!box) return;
      const on = st.trusted ? "trusted" : st.mode === "trusted" ? "trusted" : st.mode;
      box.innerHTML = MODES.map((m) => `<button class="mode ${on === m.id ? "on" : ""}" data-mode="${m.id}" aria-pressed="${on === m.id}"><span class="ic-box" style="background:${m.bg}">${icon(m.ico)}</span><b>${m.title}</b><span class="muted">${m.txt}</span>${on === m.id ? `<span class="badge on-mark" style="background:#fff">${icon("check")}зараз</span>` : ""}</button>`).join("");
      $$("[data-mode]", box).forEach((b) => b.addEventListener("click", async () => {
        const mode = b.dataset.mode;
        try {
          if (st.trusted && mode !== "trusted") st = await api("/agent/trusted", { method: "DELETE" });
          st = await api("/agent/permissions", { method: "PUT", body: JSON.stringify({ mode }) });
        } catch (e) { if (online) { toast(e.message); return; } st = { mode }; LS.set("demoMode", mode); }
        paint(); if (mode !== "trusted") toast("Режим: " + MODES.find((x) => x.id === mode).title);
      }));
      paintTrust();
    };
    const paintTrust = () => {
      const t = $("#trust", el); if (!t) return;
      if (st.trusted) {
        const left = Math.max(0, Math.round(st.trusted.seconds_left / 60));
        t.innerHTML = `<section class="card trust on"><div class="row" style="flex-wrap:wrap;gap:10px"><span class="ic-box" style="background:var(--mint)">${icon("star")}</span><b class="grow">Довіряю ще ${left} хв: ${st.trusted.categories.map((c) => esc((CATS.find((x) => x[0] === c) || [c, c])[1])).join(", ")}</b><button class="btn sm p" id="tOff">${icon("x")}Скасувати довіру</button></div></section>`;
        $("#tOff", t).addEventListener("click", async () => { try { st = await api("/agent/trusted", { method: "DELETE" }); st = await api("/agent/permissions", { method: "PUT", body: JSON.stringify({ mode: "ask" }) }); paint(); toast("Довіру скасовано"); } catch (e) { toast(e.message); } });
        return;
      }
      if (st.mode !== "trusted") { t.innerHTML = ""; return; }
      const pick = new Set(LS.get("trustCats", ["browser", "windows", "media"])); let mins = LS.get("trustMin", 30);
      t.innerHTML = `<section class="card trust"><h2>${icon("star")}Чому довіряєш і на скільки</h2>
        <div class="opts" id="tc">${CATS.map(([id, n]) => `<button class="opt" data-cat="${id}" aria-pressed="${pick.has(id)}">${n}</button>`).join("")}</div>
        <div class="row" style="margin-top:14px;flex-wrap:wrap;gap:10px"><div class="opts" id="tm">${[15, 30, 60, 120].map((m) => `<button class="opt" data-min="${m}" aria-pressed="${mins === m}">${m < 60 ? m + " хв" : m / 60 + " год"}</button>`).join("")}</div><span class="grow"></span><button class="btn dark" id="tGo">${icon("check")}Довіряти</button></div>
        <div class="muted" style="margin-top:10px">Гроші, повідомлення людям і видалення однаково питаю.</div></section>`;
      $$("[data-cat]", t).forEach((b) => b.addEventListener("click", () => { const c = b.dataset.cat; pick.has(c) ? pick.delete(c) : pick.add(c); b.setAttribute("aria-pressed", pick.has(c)); }));
      $$("[data-min]", t).forEach((b) => b.addEventListener("click", () => { mins = +b.dataset.min; $$("[data-min]", t).forEach((x) => x.setAttribute("aria-pressed", x === b)); }));
      $("#tGo", t).addEventListener("click", async () => {
        if (!pick.size) return toast("Обери хоча б одне");
        LS.set("trustCats", [...pick]); LS.set("trustMin", mins);
        if (!online) return toast("Довіра вмикається, коли ядро на зв'язку");
        try { st = await api("/agent/trusted", { method: "POST", body: JSON.stringify({ minutes: mins, categories: [...pick] }) }); paint(); toast("Довіряю на " + mins + " хв"); } catch (e) { toast(e.message); }
      });
    };
    paint();
    const fl = $("#fl", el);
    if (!online) { offline(fl, "Теки"); return; }
    const paintF = async (data) => {
      let f = data; if (!f) { try { f = await api("/agent/folders"); } catch (e) { fl.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; } }
      const list = f.folders || [];
      fl.innerHTML = list.map((x, i) => `<div class="li" style="background:var(--paper)"><span class="ic-box" style="background:${x.on ? "var(--sky)" : "var(--soft)"}">${icon("folder")}</span><span class="grow" style="min-width:0"><b style="display:block">${esc(x.name)}</b><span class="muted" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.path)}</span></span><button class="toggle" data-fi="${i}" aria-pressed="${!!x.on}" aria-label="${esc(x.name)}"></button></div>`).join("")
        + `<form class="row" id="fAdd" style="gap:8px"><label class="sr" for="fPath">Шлях до теки</label><input class="field" id="fPath" placeholder="D:\\Проєкти"><button class="btn sm y" type="submit">${icon("plus")}Додати</button></form>`;
      const put = async (paths) => { try { paintF(await api("/agent/folders", { method: "PUT", body: JSON.stringify({ paths }) })); } catch (e) { toast(e.message); } };
      $$("[data-fi]", fl).forEach((b) => b.addEventListener("click", () => { const i = +b.dataset.fi; put(list.filter((x, k) => (k === i ? !x.on : x.on)).map((x) => x.path)); }));
      $("#fAdd", fl).addEventListener("submit", (e) => { e.preventDefault(); const p = $("#fPath", fl).value.trim(); if (p) put([...list.filter((x) => x.on).map((x) => x.path), p]); });
    };
    paintF();
  };

  /* ================= ІНТЕГРАЦІЇ ================= */
  render.integrations = async (el) => {
    el.innerHTML = `<div class="grid g3" id="ints"><div class="empty">Завантажую…</div></div>`;
    if (!(await Neo.ready)) { offline($("#ints", el), "Інтеграції"); return; }
    const ITEMS = [
      { id: "telegram", name: "Telegram", bg: "var(--sky)", txt: "Пиши Скайнету з телефона через свого бота.", how: "Токен бота від @BotFather" },
      { id: "discord", name: "Discord", bg: "var(--lilac)", txt: "Бот у твоєму сервері.", how: "Токен бота" },
      { id: "github", name: "GitHub", bg: "var(--mint)", txt: "Репозиторії, задачі й PR.", how: "Токен доступу" },
    ];
    const paint = async () => {
      const st = {}; await Promise.all(ITEMS.map(async (it) => { try { st[it.id] = await api("/integrations/" + it.id); } catch (_) { st[it.id] = { connected: false }; } }));
      const box = $("#ints", el); if (!box) return;
      box.innerHTML = ITEMS.map((it) => { const s = st[it.id] || {}; return `<article class="card plug"><div class="top-row"><span class="ic-box" style="background:${it.bg};font:800 15px var(--head)">${it.name[0]}</span><h3>${it.name}</h3>${s.connected ? `<span class="badge" style="background:var(--mint)">підключено</span>` : ""}</div>
        <div class="muted">${it.txt}${s.bot ? ` Бот: <b>@${esc(s.bot)}</b>` : ""}${s.login ? ` Акаунт: <b>${esc(s.login)}</b>` : ""}</div>
        <div class="act">${s.connected ? (it.id === "telegram" ? `<button class="btn sm" data-off="${it.id}">Відключити</button>` : "") : `<button class="btn sm y" data-on="${it.id}">${icon("key")}Підключити</button>`}</div></article>`; }).join("");
      $$("[data-on]", box).forEach((b) => b.addEventListener("click", () => { const it = ITEMS.find((x) => x.id === b.dataset.on); keyModal("Підключити " + it.name, it.how, async (token) => { await api("/integrations/" + it.id, { method: "PUT", body: JSON.stringify({ token }) }); paint(); }); }));
      $$("[data-off]", box).forEach((b) => b.addEventListener("click", async () => { try { await api("/integrations/" + b.dataset.off, { method: "DELETE" }); paint(); toast("Відключено"); } catch (e) { toast(e.message); } }));
    };
    paint();
  };
})();
