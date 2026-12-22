/* Skynet: налаштування агента — месенджери й інструменти з правилами дозволів. Усе живе в backend. */
(() => {
  "use strict";
  const css = document.createElement("style");
  css.textContent = `
.sk-ag .sk-agrow{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--line)}
.sk-ag .sk-agrow:first-of-type{border-top:0}
.sk-ag .sk-agrow b{font-size:13px;font-weight:600}.sk-ag .sk-agrow small{display:block;color:var(--mut);font-size:11.5px;line-height:1.35;margin-top:2px}
.sk-ag input.sk-tok{width:100%;box-sizing:border-box;height:34px;border-radius:10px;border:1px solid var(--line);background:transparent;color:var(--ink);padding:0 10px;font:inherit;font-size:12.5px}
.sk-ag .sk-agbtns{display:flex;gap:8px;margin-top:10px;align-items:center;flex-wrap:wrap}
.sk-ag .sk-agmsg{font-size:12px;color:var(--mut)}.sk-ag .sk-agmsg.err{color:#e8836f}.sk-ag .sk-agmsg.ok{color:#9fd6a6}
.sk-ag select{height:30px;border-radius:9px;border:1px solid var(--line);background:color-mix(in srgb,var(--ink) 4%,transparent);color:var(--ink);padding:0 8px;font:inherit;font-size:12px}
.sk-ag .skag-list{max-height:300px;overflow:auto;scrollbar-width:thin;margin-top:4px}
.sk-ag .risk{display:inline-block;font-size:10.5px;padding:1px 7px;border-radius:99px;border:1px solid var(--line);color:var(--mut);margin-left:6px;vertical-align:1px}
.sk-ag .sk-trust{display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;margin:8px 0;font-size:12.5px;color:var(--ink)}.sk-ag .sk-trust label{display:flex;gap:6px;align-items:center;cursor:pointer}
.sk-ag .sk-code{margin:4px 0 8px;padding:10px;border-radius:10px;background:color-mix(in srgb,var(--ink) 6%,transparent);font:11.5px/1.45 ui-monospace,Consolas,monospace;white-space:pre-wrap;max-height:260px;overflow:auto;color:var(--ink)}
.sk-ag .risk.high,.sk-ag .risk.critical{color:#e8b86f;border-color:color-mix(in srgb,#e8b86f 45%,transparent)}`;
  document.head.append(css);

  const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const api = (p, o) => window.SkBackend.api(p, o);
  const RISK = { read_only: "читання", low: "низький", high: "від твого імені", critical: "критичний" };
  const DEFAULT_RULE = { read_only: "allow", low: "allow", high: "ask_user", critical: "ask_user" };
  const RULE_LABEL = { allow: "Дозволено", ask_user: "Питати", deny: "Заборонено" };

  const MESSENGERS = [
    { id: "telegram", title: "Telegram", ph: "Токен бота від @BotFather", at: "@", hint: "Агент бачить повідомлення, які пишуть боту, і відповідає лише з твого дозволу." },
    { id: "discord", title: "Discord", ph: "Токен бота з discord.com/developers", at: "", hint: "Бот читає й пише в текстові канали серверів, куди його додали (увімкни Message Content Intent)." },
  ];
  async function telegramCard(card) {
    const box = card.querySelector("[data-tg]");
    const rows = await Promise.all(MESSENGERS.map(async (m) => ({ m, st: await api("/integrations/" + m.id).catch(() => null) })));
    if (rows.every((r) => !r.st)) { box.innerHTML = '<div class="sk-agmsg err">Backend недоступний</div>'; return; }
    box.innerHTML = rows.map(({ m, st }) => st && st.connected
      ? `<div class="sk-agrow"><div><b>${m.title} · підключено${st.bot ? " · " + m.at + esc(st.bot) : ""}</b><small>${m.hint}</small></div><button class="sk-mini" data-off="${m.id}">Відключити</button></div>`
      : `<div class="sk-agrow" style="grid-template-columns:1fr"><div><b>${m.title}</b><small>${m.hint}</small></div></div>
         <input class="sk-tok" data-tok="${m.id}" type="password" placeholder="${m.ph}" autocomplete="off" spellcheck="false">
         <div class="sk-agbtns"><button class="sk-mini on" data-on="${m.id}">Підключити ${m.title}</button><span class="sk-agmsg" data-msg="${m.id}"></span></div>`).join("");
    box.querySelectorAll("[data-on]").forEach((b) => b.addEventListener("click", async () => {
      const id = b.dataset.on, input = box.querySelector(`[data-tok="${id}"]`), msg = box.querySelector(`[data-msg="${id}"]`), v = input.value.trim();
      if (!v) { msg.className = "sk-agmsg err"; msg.textContent = "Встав токен бота"; return; }
      b.disabled = true; msg.className = "sk-agmsg"; msg.textContent = "Перевіряю…";
      try { await api("/integrations/" + id, { method: "PUT", body: JSON.stringify({ token: v }) }); input.value = ""; telegramCard(card); }
      catch (err) { msg.className = "sk-agmsg err"; msg.textContent = err.message; b.disabled = false; }
    }));
    box.querySelectorAll("[data-off]").forEach((b) => b.addEventListener("click", async () => { await api("/integrations/" + b.dataset.off, { method: "DELETE" }).catch(() => {}); telegramCard(card); }));
  }

  async function toolsCard(card) {
    const box = card.querySelector("[data-tools]");
    let data;
    try { data = await api("/agent/tools"); } catch (err) { box.innerHTML = `<div class="sk-agmsg err">${esc(err.message)}</div>`; return; }
    const rows = data.tools.filter((t) => t.risk !== "read_only").map((t) => {
      const cur = t.rule || DEFAULT_RULE[t.risk];
      const ua = window.SkNodes && window.SkNodes.labels && window.SkNodes.labels[t.name];
      const short = String(t.description || "").split(/(?<=[.!?])\s/)[0].slice(0, 90); // одне речення, не абзац
      return `<div class="sk-agrow"><div><b>${esc((ua && ua[0]) || (t.label !== t.name && t.label) || t.name)}<span class="risk ${t.risk}">${RISK[t.risk]}</span></b><small title="${esc(t.name)}">${esc(short)}</small></div>
        <select data-rule="${esc(t.name)}">${["allow", "ask_user", "deny"].map((r) => `<option value="${r}"${r === cur ? " selected" : ""}>${RULE_LABEL[r]}</option>`).join("")}</select></div>`;
    }).join("");
    box.innerHTML = `<div class="skag-list">${rows}</div>${data.problems.length ? `<div class="sk-agmsg err" style="margin-top:8px">${data.problems.map(esc).join("<br>")}</div>` : ""}`;
    box.onchange = async (e) => {
      const sel = e.target.closest("[data-rule]"); if (!sel) return;
      const t = data.tools.find((x) => x.name === sel.dataset.rule);
      const decision = sel.value === DEFAULT_RULE[t.risk] ? null : sel.value; // типове значення = правило не потрібне
      try { await api(`/agent/tools/${encodeURIComponent(t.name)}/rule`, { method: "PUT", body: JSON.stringify({ decision }) }); } catch (err) { try { toast(err.message); } catch (_) {} }
    };
  }

  /* ===== Голос і розпізнавання: підключення сервісів, вибір голосу й рушія, справжні перевірки ===== */
  function voiceCard(card) {
    const box = card.querySelector("[data-voice]");
    if (!document.getElementById("sk-vc-css")) {
      const st = document.createElement("style"); st.id = "sk-vc-css";
      st.textContent = `
.sk-vc{display:grid;gap:12px}.sk-vc h4{margin:6px 0 0;font-size:13px;font-weight:650}.sk-vc small{color:var(--mut);font-size:11.5px;line-height:1.45}
.sk-vstat{display:grid;grid-template-columns:1fr 1fr;gap:8px}.sk-vstat>div{padding:9px 11px;border-radius:12px;border:1px solid var(--line);background:color-mix(in srgb,var(--acc) 8%,transparent)}
.sk-vstat b{display:block;font-size:13px;margin-top:2px}.sk-vstat small{display:block}
.sk-vp{border:1px solid var(--line);border-radius:12px;padding:10px 11px;display:grid;gap:8px;transition:border-color .2s,background .2s}
.sk-vp.on{border-color:color-mix(in srgb,var(--acc) 70%,transparent);background:color-mix(in srgb,var(--acc) 7%,transparent)}
.sk-vp .hd{display:flex;align-items:center;gap:9px}.sk-vp .dot{flex:none;width:14px;height:14px;border-radius:50%;border:2px solid var(--mut);box-sizing:border-box}
.sk-vp.on .dot{border-color:var(--acc);background:radial-gradient(circle,var(--acc) 45%,transparent 50%)}
.sk-vp .hd b{flex:1;font-size:12.5px}.sk-vp .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.sk-vp select,.sk-vp input{flex:1;min-width:120px;max-width:100%;height:30px;border-radius:9px;border:1px solid var(--line);background:transparent;color:var(--ink);padding:0 8px;font:inherit;font-size:12.5px}
.sk-vp select option,.sk-vp select optgroup{background:#1c1814;color:#f1e9e0}
.sk-vk{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.sk-vk.ok{color:var(--acc);font-size:12px}
.sk-vm{min-height:14px;font-size:11.5px;color:var(--mut)}.sk-vm.err{color:#e8836f}.sk-vm.good{color:var(--acc)}
.sk-vc .sk-mini:disabled{opacity:.45;cursor:default}`;
      document.head.append(st);
    }
    const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const LOCAL = [["male", "Микита"], ["female", "Лада"], ["female2", "Тетяна"]];
    const MS = [["online_male", "Остап"], ["online_female", "Поліна"], ["jarvis", "Джарвіс — низький, спокійний (стиль)"], ["friday", "П'ятниця — жвава, впевнена (стиль)"], ["alfred", "Альфред — поважний дворецький (стиль)"], ["eva", "Єва — світла, привітна (стиль)"]];
    const cur = () => (typeof ST !== "undefined" && ST.agentVoice) || "male"; // ST — глобальний let, а не window.ST
    const provOf = (v) => (v === "off" ? "off" : String(v).startsWith("eleven:") ? "elevenlabs" : String(v).startsWith("openai:") ? "openai" : LOCAL.some(([id]) => id === v) ? "local" : "microsoft");
    const picks = () => { ST.voicePick = ST.voicePick || {}; return ST.voicePick; };
    const setVoice = (v) => { ST.agentVoice = v; picks()[provOf(v)] = v; try { save(); } catch (_) {} };
    const D = { cloud: [], eng: null, eleven: [], elevenErr: "", loaded: false, fail: "" };
    const M = {}, KEYS = {}; // повідомлення по розділах і набрані, але ще не підключені ключі
    const msg = (k, cls, t) => { M[k] = { cls, t }; };
    const cinfo = (id) => D.cloud.find((p) => p.id === id) || { id, name: id, connected: false, voices: [] };
    const api = (p, o) => window.SkBackend.api(p, o);

    function voiceName(v) {
      const all = [...LOCAL, ...MS, ...D.eleven.map((x) => [x.id, x.name]), ...(cinfo("openai").voices || []).map((x) => [x.id, x.name])];
      const f = all.find(([id]) => id === v); return f ? f[1] : v;
    }
    const PN = { local: "Базовий голос", microsoft: "Microsoft онлайн", elevenlabs: "ElevenLabs", openai: "OpenAI", off: "Вимкнено" };
    function engLabel() {
      const m = D.eng && D.eng.model; if (!m) return "—";
      const o = (D.eng.options || []).find((x) => x.id === m); return (o ? o.name : m).split(" — ")[0];
    }
    const keyRow = (id) => {
      const p = cinfo(id);
      const m = M[id] ? `<div class="sk-vm ${M[id].cls || ""}">${esc(M[id].t)}</div>` : "";
      return p.connected
        ? `<div class="sk-vk ok">✓ Ключ підключено <button class="sk-mini" data-act="ctest" data-p="${id}">Перевірити ключ</button><button class="sk-mini" data-act="cdrop" data-p="${id}">Відключити</button></div>${m}`
        : `<div class="sk-vk"><input data-ckey="${id}" type="password" placeholder="Вставте ключ API" autocomplete="off" spellcheck="false" value="${esc(KEYS[id] || "")}"><button class="sk-mini on" data-act="cadd" data-p="${id}">Підключити</button></div>${m}`;
    };
    const opt = (v, label, sel) => `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(label)}</option>`;
    const card1 = (prov, title, body, usable, note) => {
      const on = provOf(cur()) === prov;
      return `<div class="sk-vp${on ? " on" : ""}"><div class="hd"><span class="dot"></span><b>${title}</b>${on ? '<small>зараз обрано</small>' : `<button class="sk-mini" data-act="use" data-p="${prov}"${usable ? "" : " disabled"}>Використовувати</button>`}</div>${note ? `<small>${note}</small>` : ""}${body}</div>`;
    };
    function ttsSection() {
      const sel = (prov) => picks()[prov] || (provOf(cur()) === prov ? cur() : "");
      const listen = (prov) => `<button class="sk-mini" data-act="listen" data-p="${prov}">Прослухати</button><span class="sk-vm" data-lm="${prov}"></span>`;
      const eleven = cinfo("elevenlabs"), openai = cinfo("openai");
      const pre = D.eleven.filter((v) => v.premade), rest = D.eleven.filter((v) => !v.premade);
      const eSel = sel("elevenlabs") || (pre[0] || D.eleven[0] || {}).id || "";
      const eBody = keyRow("elevenlabs") + (eleven.connected ? (D.elevenErr ? `<div class="sk-vm err">${esc(D.elevenErr)}</div>` : "") +
        `<div class="row"><select data-vsel="elevenlabs">${pre.length ? `<optgroup label="★ Готові голоси (працюють і на безкоштовному плані)">${pre.map((v) => opt(v.id, v.name, eSel)).join("")}</optgroup>` : ""}${rest.length ? `<optgroup label="Інші (на безкоштовному плані через API можуть не працювати)">${rest.map((v) => opt(v.id, v.name, eSel)).join("")}</optgroup>` : ""}${!D.eleven.length ? '<option value="">— список голосів недоступний —</option>' : ""}${eSel.startsWith("eleven:") && !D.eleven.some((v) => v.id === eSel) ? opt(eSel, "Свій ID: " + eSel.slice(7), eSel) : ""}</select>${listen("elevenlabs")}</div>
        <div class="row"><input data-evoice placeholder="Або свій ID голосу (з бібліотеки ElevenLabs)"><button class="sk-mini" data-act="eid">Обрати за ID</button></div>` : "");
      const oBody = keyRow("openai") + (openai.connected ? `<div class="row"><select data-vsel="openai">${(openai.voices || []).map((v) => opt(v.id, v.name, sel("openai") || "openai:onyx")).join("")}</select>${listen("openai")}</div>` : "");
      return `<h4>1. Озвучка відповідей</h4>
        ${card1("local", "Базові голоси — безкоштовно (потрібен інтернет)", `<div class="row"><select data-vsel="local">${LOCAL.map(([id, n]) => opt(id, n, sel("local") || "male")).join("")}</select>${listen("local")}</div>`, true)}
        ${card1("microsoft", "Microsoft онлайн — природні, безкоштовно", `<div class="row"><select data-vsel="microsoft">${MS.map(([id, n]) => opt(id, n, sel("microsoft") || "online_male")).join("")}</select>${listen("microsoft")}</div>`, true, "Текст відповіді йде в сервіс Microsoft. Джарвіс, П'ятниця й інші — стиль голосу (висота й темп), а не оригінальні голоси акторів.")}
        ${card1("elevenlabs", "ElevenLabs — найприродніші голоси (потрібен ключ)", eBody, eleven.connected && (D.eleven.length > 0 || !!picks().elevenlabs), "Безкоштовний план: через API працюють лише готові голоси (★) і є ліміт символів на місяць.")}
        ${card1("openai", "OpenAI — голоси з хмари (потрібен ключ)", oBody, openai.connected)}
        <div class="row"><button class="sk-mini${cur() === "off" ? " on" : ""}" data-act="off">Вимкнути озвучку</button><span class="sk-vm ${(M.tts || {}).cls || ""}">${esc((M.tts || {}).t || "")}</span></div>
        <small>Озвучка відповідей працює під час голосового чату (кнопка мікрофона в чаті).</small>`;
    }
    function sttSection() {
      const eng = D.eng || { model: "", options: [] }, cl = eng.model.startsWith("cloud:");
      const locals = (eng.options || []).filter((o) => !o.id.startsWith("cloud:"));
      const lSel = !cl && eng.model ? eng.model : "large-v3";
      const row = (id, title, body, active, usable, note) => `<div class="sk-vp${active ? " on" : ""}"><div class="hd"><span class="dot"></span><b>${title}</b>${active ? "<small>зараз обрано</small>" : `<button class="sk-mini" data-act="euse" data-p="${id}"${usable ? "" : " disabled"}>Використовувати</button>`}</div>${note ? `<small>${note}</small>` : ""}${body}</div>`;
      return `<h4>2. Розпізнавання мови</h4>
        ${row("local", "Локально (Whisper) — офлайн, на твоїй відеокарті", `<div class="row"><select data-esel>${locals.map((o) => opt(o.id, o.name, lSel)).join("") || '<option value="">недоступно</option>'}</select></div>`, !cl, locals.length > 0, "Більша модель точніша, але повільніша; після зміни завантажується кілька секунд.")}
        ${row("cloud:groq", "Groq (Whisper large-v3-turbo) — хмара, дуже швидко", keyRow("groq"), eng.model === "cloud:groq", cinfo("groq").connected, "Аудіо фрази надсилається в хмару. Слова наживо не показуються — текст з'являється після паузи.")}
        ${row("cloud:openai", "OpenAI — хмара", keyRow("openai"), eng.model === "cloud:openai", cinfo("openai").connected)}
        <div class="row"><button class="sk-mini on" data-act="etest">Перевірити поточний рушій</button><span class="sk-vm ${(M.stt || {}).cls || ""}">${esc((M.stt || {}).t || "")}</span></div>
        <small>Перевірка: локальний голос читає тестову фразу, а обраний рушій її розпізнає — видно, що саме він «почув».</small>`;
    }
    function render() {
      const focus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.ckey : "";
      box.querySelectorAll("[data-ckey]").forEach((i) => { KEYS[i.dataset.ckey] = i.value; });
      if (D.fail) { box.innerHTML = `<div class="sk-vm err">${esc(D.fail)}</div>`; return; }
      if (!D.loaded) { box.innerHTML = '<div class="sk-vm">Завантажую…</div>'; return; }
      const v = cur(), prov = provOf(v);
      box.innerHTML = `<div class="sk-vc"><div class="sk-vstat"><div><small>Озвучка відповідей</small><b>${esc(PN[prov])}${prov === "off" ? "" : " · " + esc(voiceName(v))}</b></div><div><small>Розпізнавання мови</small><b>${esc(engLabel())}</b></div></div>${ttsSection()}${sttSection()}</div>`;
      if (focus) { const i = box.querySelector(`[data-ckey="${focus}"]`); if (i) { i.focus(); } }
    }
    async function refresh(withVoices = true) {
      try {
        const [cloud, eng] = await Promise.all([api("/voice/cloud"), api("/voice/engine").catch(() => null)]);
        D.cloud = cloud; D.eng = eng; D.fail = ""; D.loaded = true;
        if (withVoices && cinfo("elevenlabs").connected) {
          try { D.eleven = await api("/voice/cloud/elevenlabs/voices"); D.elevenErr = ""; }
          catch (e) { D.eleven = []; D.elevenErr = e.message + ". Можна вставити ID голосу вручну."; }
        } else if (!cinfo("elevenlabs").connected) { D.eleven = []; D.elevenErr = ""; }
      } catch (e) { D.fail = "Налаштування голосу недоступні, поки backend не відповідає."; }
      render();
    }
    const busy = (btn, t) => { if (btn) { btn.disabled = true; btn.dataset.o = btn.textContent; btn.textContent = t; } };
    const free = (btn) => { if (btn && btn.dataset.o) { btn.disabled = false; btn.textContent = btn.dataset.o; } };

    async function speakTest(voice, slot) {
      const b = window.SkBackend; await b.ready;
      const r = await fetch(b.state.url + "/voice/speak", { method: "POST", headers: { Authorization: "Bearer " + b.state.token, "Content-Type": "application/json" }, body: JSON.stringify({ text: "Привіт! Я Скайнет. Чим можу допомогти?", voice }) });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))).error || {}).message || "Озвучка недоступна");
      const a = new Audio(URL.createObjectURL(await r.blob())); await a.play();
    }

    box.addEventListener("click", async (e) => {
      const t = e.target.closest("[data-act]"); if (!t) return;
      const act = t.dataset.act, p = t.dataset.p;
      try {
        if (act === "cadd") {
          const k = box.querySelector(`[data-ckey="${p}"]`).value.trim(); if (!k) { msg(p, "err", "Встав ключ API"); return render(); }
          busy(t, "Підключаю…");
          await api("/voice/cloud/" + p, { method: "PUT", body: JSON.stringify({ key: k }) }); KEYS[p] = "";
          let note = "Ключ збережено в Windows.";
          try { const r = await api("/voice/cloud/" + p + "/test", { method: "POST" }); note = r.detail || note; } catch (err) { msg(p, "err", "Ключ збережено, але перевірка не пройшла: " + err.message); await refresh(); return; }
          await refresh();
          if (p === "elevenlabs") { // одразу обираємо перший придатний голос, щоб після підключення нічого не лишалось «не ввімкненим»
            const first = D.eleven.find((v) => v.premade) || D.eleven[0];
            if (first) { setVoice(first.id); msg("elevenlabs", "good", note + " Голос обрано: " + voiceName(first.id) + ". Натисни «Прослухати»."); }
            else msg("elevenlabs", "err", note + " Але голосів немає: вставте ID голосу вручну.");
          } else if (p === "openai") { setVoice("openai:onyx"); msg("openai", "good", note + " Голос обрано: Onyx. Для розпізнавання OpenAI — розділ 2."); }
          else msg(p, "good", note + " Тепер можна обрати його в розділі «Розпізнавання мови».");
          return render();
        }
        if (act === "cdrop") {
          await api("/voice/cloud/" + p, { method: "DELETE" }); M[p] = null;
          if ((p === "elevenlabs" && provOf(cur()) === "elevenlabs") || (p === "openai" && provOf(cur()) === "openai")) setVoice("male"); // голос зник — повертаємо локальний
          if (D.eng && D.eng.model === "cloud:" + p) { try { await api("/voice/engine", { method: "PUT", body: JSON.stringify({ model: "large-v3" }) }); } catch (_) {} }
          return refresh();
        }
        if (act === "ctest") {
          busy(t, "Перевіряю…");
          try { const r = await api("/voice/cloud/" + p + "/test", { method: "POST" }); msg(p, "good", "✓ " + (r.detail || "Ключ підійшов")); } catch (err) { msg(p, "err", err.message); }
          return render();
        }
        if (act === "use") { // Використовувати цей постачальник озвучки
          const v = picks()[p] || (p === "local" ? "male" : p === "microsoft" ? "online_male" : p === "openai" ? "openai:onyx" : (D.eleven.find((x) => x.premade) || D.eleven[0] || {}).id);
          if (!v) { msg("tts", "err", "Спершу обери голос зі списку"); return render(); }
          setVoice(v); msg("tts", "good", "Обрано: " + voiceName(v)); return render();
        }
        if (act === "off") { setVoice("off"); msg("tts", "", "Озвучку вимкнено"); return render(); }
        if (act === "eid") {
          const id = box.querySelector("[data-evoice]").value.trim().replace(/^eleven:/, ""); if (!/^[A-Za-z0-9]{6,40}$/.test(id)) { msg("elevenlabs", "err", "ID має складатися з латинських літер і цифр"); return render(); }
          setVoice("eleven:" + id); msg("elevenlabs", "good", "Обрано голос за ID. Натисни «Прослухати»."); return render();
        }
        if (act === "listen") {
          const sel = box.querySelector(`[data-vsel="${p}"]`), v = sel && sel.value; if (!v) return;
          const lm = box.querySelector(`[data-lm="${p}"]`); lm.className = "sk-vm"; lm.textContent = "Готую…";
          try { await speakTest(v); lm.textContent = ""; } catch (err) { lm.className = "sk-vm err"; lm.textContent = err.message; }
          return;
        }
        if (act === "euse") {
          const model = p === "local" ? ((box.querySelector("[data-esel]") || {}).value || "large-v3") : p;
          busy(t, "Перемикаю…");
          try { await api("/voice/engine", { method: "PUT", body: JSON.stringify({ model }) }); msg("stt", "good", "Рушій змінено. Перша фраза може йти трохи довше (завантаження моделі)."); } catch (err) { msg("stt", "err", err.message); }
          return refresh(false);
        }
        if (act === "etest") {
          busy(t, "Перевіряю…"); msg("stt", "", "Читаю тестову фразу й розпізнаю…"); render();
          try { const r = await api("/voice/engine/test", { method: "POST" }); msg("stt", r.ok ? "good" : "err", r.ok ? `Почув: «${r.text}» · ${r.ms} мс · ${r.engine}` : "Рушій нічого не розпізнав"); } catch (err) { msg("stt", "err", err.message); }
          return render();
        }
      } catch (err) { msg(p || "tts", "err", err.message); render(); }
    });
    box.addEventListener("change", async (e) => {
      const vs = e.target.closest("[data-vsel]");
      if (vs) { if (vs.value) { M[vs.dataset.vsel] = null; setVoice(vs.value); msg("tts", "good", "Обрано: " + voiceName(vs.value)); render(); } return; } // вибір голосу одразу вмикає його
      if (e.target.closest("[data-esel]")) { try { await api("/voice/engine", { method: "PUT", body: JSON.stringify({ model: e.target.value }) }); msg("stt", "good", "Модель змінено. Перша фраза може йти трохи довше."); } catch (err) { msg("stt", "err", err.message); } refresh(false); }
    });
    box.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset && e.target.dataset.ckey) { const b = box.querySelector(`[data-act="cadd"][data-p="${e.target.dataset.ckey}"]`); if (b) b.click(); } });
    render();
    (async () => { try { await window.SkBackend.ready; } catch (_) {} refresh(); })();
  }

  const CATS = [["files", "Файли й документи"], ["browser", "Браузер агента"], ["windows", "Програми й вікна"], ["input", "Миша й клавіатура"],
    ["web", "Інтернет"], ["media", "Музика й медіа"], ["tasks", "Задачі й розклад"], ["memory", "Пам'ять"], ["macro", "Власні макроси"], ["custom", "Власні скрипти"]];
  async function modesCard(card) {
    const box = card.querySelector("[data-modes]");
    let st;
    try { st = await api("/agent/permissions"); } catch (err) { box.innerHTML = `<div class="sk-agmsg err">${esc(err.message)}</div>`; return; }
    const t = st.trusted, left = t ? Math.max(1, Math.round(t.seconds_left / 60)) : 0;
    const seg = [["ask", "Питати все"], ["smart", "Розумно"], ["trusted", "Довіряю"]].map(([v, n]) => `<button class="sk-mini${st.mode === v ? " on" : ""}" data-mode="${v}">${n}</button>`).join("");
    box.innerHTML = `<div class="sk-agbtns" style="margin-top:0">${seg}</div>
      <div class="sk-agrow" style="grid-template-columns:1fr"><small>${st.mode === "ask" ? "Кожна дія, що щось змінює, — з твого дозволу." : st.mode === "smart" ? "Дрібне (читання, файли, вікна) — саме; повідомлення, ввід, команди — з дозволом." : t ? `Діє ще ~${left} хв: ${esc([...t.categories.map((c) => (CATS.find((x) => x[0] === c) || [c, c])[1]), ...t.tools].join(", "))}${t.paths.length ? " · лише в " + esc(t.paths.join(", ")) : ""}${t.domains.length ? " · сайти " + esc(t.domains.join(", ")) : ""}` : "Обери, що агент робить без запитів і скільки часу."}<br>Надсилання повідомлень, видалення назавжди, команди системи й нові інструменти — завжди з дозволом.</small></div>
      ${st.mode === "trusted" && !t ? `<div class="sk-trust">${CATS.map(([v, n]) => `<label><input type="checkbox" value="${v}"${["files", "browser", "windows", "web"].includes(v) ? " checked" : ""}> ${n}</label>`).join("")}</div>
        <input class="sk-tok" data-tpaths placeholder="Лише в теках (необов'язково), напр. C:\\Users\\…\\Documents">
        <input class="sk-tok" data-tdomains placeholder="Лише сайти (необов'язково), напр. google.com, github.com" style="margin-top:6px">
        <div class="sk-agbtns"><select data-tmin><option value="15">15 хв</option><option value="30">30 хв</option><option value="60" selected>1 год</option><option value="240">4 год</option></select><button class="sk-mini on" data-tgo>Увімкнути довіру</button><span class="sk-agmsg"></span></div>` : ""}
      ${t ? '<div class="sk-agbtns"><button class="sk-mini" data-tstop>Зупинити довіру</button></div>' : ""}`;
    box.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", async () => {
      try { await api("/agent/permissions", { method: "PUT", body: JSON.stringify({ mode: b.dataset.mode }) }); } catch (_) {}
      modesCard(card);
    }));
    box.querySelector("[data-tgo]")?.addEventListener("click", async () => {
      const msg = box.querySelector(".sk-agmsg");
      const categories = [...box.querySelectorAll(".sk-trust input:checked")].map((i) => i.value);
      const split = (sel) => box.querySelector(sel).value.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
      try {
        await api("/agent/trusted", { method: "POST", body: JSON.stringify({ minutes: +box.querySelector("[data-tmin]").value, categories, paths: split("[data-tpaths]"), domains: split("[data-tdomains]") }) });
        modesCard(card);
      } catch (err) { msg.className = "sk-agmsg err"; msg.textContent = err.message; }
    });
    box.querySelector("[data-tstop]")?.addEventListener("click", async () => { await api("/agent/trusted", { method: "DELETE" }).catch(() => {}); modesCard(card); });
  }

  async function customCard(card) {
    const box = card.querySelector("[data-custom]");
    let list;
    try { list = await api("/agent/custom-tools"); } catch (err) { box.innerHTML = `<div class="sk-agmsg err">${esc(err.message)}</div>`; return; }
    const KIND = { macro: "макрос", powershell: "PowerShell", python: "Python", http: "HTTP" };
    box.innerHTML = list.length ? list.map((t) => `<div class="sk-agrow"><div><b>${esc(t.name)} <span class="risk ${t.risk || ""}">${KIND[t.kind] || t.kind} · v${t.version || 1}</span></b><small>${esc(String(t.description || "").slice(0, 120))}</small></div>
        <div style="display:flex;gap:6px"><button class="sk-mini" data-cview="${esc(t.name)}">Код</button><button class="sk-mini" data-cdel="${esc(t.name)}">Видалити</button></div></div><pre class="sk-code" data-cpre="${esc(t.name)}" hidden></pre>`).join("")
      : '<div class="sk-agmsg">Поки немає. Попроси агента: «створи інструмент, який…» — він збере його з наявних або напише скрипт, а ти підтвердиш.</div>';
    box.onclick = async (e) => {
      const v = e.target.closest("[data-cview]"), d = e.target.closest("[data-cdel]");
      if (v) {
        const pre = box.querySelector(`[data-cpre="${v.dataset.cview}"]`);
        if (!pre.hidden) { pre.hidden = true; return; }
        try { pre.textContent = JSON.stringify(await api("/agent/custom-tools/" + encodeURIComponent(v.dataset.cview)), null, 2); pre.hidden = false; } catch (err) { pre.textContent = err.message; pre.hidden = false; }
      }
      if (d) { await api("/agent/custom-tools/" + encodeURIComponent(d.dataset.cdel), { method: "DELETE" }).catch(() => {}); customCard(card); }
    };
  }

  function mount() {
    const grid = document.querySelector("#spane-agent .agent-grid");
    if (!grid || grid.querySelector(".sk-ag")) return;
    const mk = (title, text, attr) => {
      const c = document.createElement("section"); c.className = "agent-block sk-ag";
      c.innerHTML = `<h3>${title}</h3><p>${text}</p><div ${attr}></div>`; return c;
    };
    const tg = mk("Месенджери", "Telegram і Discord: агент читає й пише від твого імені — кожне надсилання підтверджуєш ти.", "data-tg");
    const vc = mk("Голос агента", "Локальна озвучка відповідей під час голосового чату. Працює офлайн.", "data-voice");
    const md = mk("Як самостійно працює агент", "Режим дозволів: від «питати все» до «довіряю на годину». Межа безпеки лишається завжди.", "data-modes");
    const cu = mk("Власні інструменти агента", "Інструменти, які агент створив сам (з твого дозволу). Можна подивитися код і видалити.", "data-custom");
    const tl = mk("Інструменти агента", "Що агент може робити. «Питати» — показати дію й чекати твоє слово; «Дозволено» — без запитів.", "data-tools");
    grid.append(md, cu, vc, tg, tl);
    modesCard(md); customCard(cu); voiceCard(vc); telegramCard(tg); toolsCard(tl);
  }
  // та сама картка голосу (голоси-персонажі, хмарні сервіси, модель розпізнавання) — на сторінці «Голос» у налаштуваннях
  function realVoicePage() { // сторінка «Голос» у налаштуваннях має прототипні картки (без збереження): замінюємо їх справжніми
    const root = document.querySelector("#spane-voice .voice-study");
    if (!root || root.dataset.realVoice || root.querySelector("[data-newvoice]")) return;
    root.dataset.realVoice = "1";
    const rec = root.querySelector(".recognition-card"), sec = document.createElement("section");
    sec.className = "voice-card";
    sec.innerHTML = '<h3>Голос і розпізнавання</h3><p>Голос агента (Джарвіс, П\'ятниця…), модель розпізнавання й хмарні сервіси: ElevenLabs, OpenAI, Groq. Усе зберігається й працює.</p><div data-newvoice></div>';
    if (rec) rec.before(sec); else root.prepend(sec);
    ["recognition-card", "response-card"].forEach((c) => { const el = root.querySelector("." + c); if (el) el.style.display = "none"; });
    // прототипні «Активація» й «Команда зупинки» (нічого не робили) замінюємо справжньою карткою активації
    const act = document.createElement("section"); act.className = "voice-card"; act.innerHTML = "<h3>Активація голосового чату</h3><p>Як починати й завершувати розмову голосом. Режим і фрази зберігаються й діють одразу.</p><div data-actcard></div>";
    sec.after(act);
    root.querySelectorAll("section.voice-card").forEach((s) => { const h = s.querySelector("h3"); if (h && /^(Активація|Команда зупинки)$/.test(h.textContent.trim())) s.style.display = "none"; });
    try { activationCard(act.querySelector("[data-actcard]")); } catch (_) {}
  }
  /* справжня картка активації: за кнопкою / рація (тримаєш клавішу) / за фразою (початок і завершення) */
  function activationCard(el) {
    const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const cur = () => ({ mode: ["ptt", "phrase"].includes(ST.voiceMode) ? ST.voiceMode : "button", ptt: ST.pttKey || "ControlRight", wake: ST.wakePhrase == null ? "Skynet привіт" : ST.wakePhrase, end: ST.endPhrase == null ? "Skynet відбій" : ST.endPhrase });
    const keyLabel = (k) => String(k).replace("ControlRight", "Права Ctrl").replace("ControlLeft", "Ліва Ctrl").replace("AltRight", "Права Alt").replace("ShiftRight", "Права Shift").replace(/Key([A-Z])/, "$1").replace(/Digit(\d)/, "$1").replace("Space", "Пробіл").replace("Backquote", "`").replace(/\+/g, " + ");
    const put = (k, v) => { ST[k] = v; try { save(); } catch (_) {} try { window.SkVoice && window.SkVoice.applyMode(); } catch (_) {} };
    let capturing = false;
    const draw = () => {
      const c = cur();
      el.innerHTML = `<div class="sk-ag"><div class="sk-agcard">
        <div class="sk-agrow"><div><b>Режим</b><small>${{ button: "Голосовий чат вмикається кнопкою мікрофона в полі вводу.", ptt: "Рація: тримаєш клавішу — говориш, відпустив — фраза відправляється. Поки клавіша не натиснута, мікрофон закритий.", phrase: "Skynet слухає лише ключову фразу й вмикає голосовий чат, коли її почує. Інші слова він не розбирає." }[c.mode]}</small></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">${[["button", "За кнопкою"], ["ptt", "Рація"], ["phrase", "За фразою"]].map(([v, n]) => `<button class="sk-mini${c.mode === v ? " on" : ""}" data-vm="${v}">${n}</button>`).join("")}</div></div>
        ${c.mode === "ptt" ? `<div class="sk-agrow"><div><b>Клавіша рації</b><small>Працює у вікні Skynet. Можна одну клавішу (напр. права Ctrl) або комбінацію (Ctrl + Пробіл).</small></div><button class="sk-mini" data-ptt>${capturing ? "Натисни клавішу… (Esc — скасувати)" : esc(keyLabel(c.ptt)) + " · змінити"}</button></div>` : ""}
        ${c.mode === "phrase" ? `<div class="sk-agrow"><div><b>Фраза початку</b><small>Наприклад «Skynet привіт» або «Skynet прокидайся». Українською чи латиницею — Skynet розуміє обидва написання.</small></div><input data-wake value="${esc(c.wake)}" placeholder="Skynet привіт" style="width:190px" autocomplete="off" spellcheck="false"></div>
          <div class="sk-agrow"><div><b>Фраза завершення</b><small>Наприклад «Skynet відбій». Її кажеш під час розмови: чат закриється, а сама фраза агентові не йде.</small></div><input data-end value="${esc(c.end)}" placeholder="Skynet відбій" style="width:190px" autocomplete="off" spellcheck="false"></div>
          <div class="sk-agrow"><div><b>Стан</b><small data-wst>${esc((window.SkVoice && window.SkVoice.wakeStatus) || "Слухач фрази вимкнено або ще запускається")}</small></div></div>` : ""}
        <small style="display:block;color:var(--mut);margin-top:6px;line-height:1.45">Приватність: ${c.mode === "phrase" ? "мікрофон слухає лише фразу; аудіо не зберігається, а короткі уривки розбирає локальна модель на цьому ПК (хмарне розпізнавання для цього режиму не використовується)." : "аудіо не зберігається; мікрофон відкривається лише під час голосового чату" + (c.mode === "ptt" ? " і поки тримаєш клавішу." : ".")}</small>
      </div></div>`;
    };
    el.addEventListener("click", (e) => {
      const vm = e.target.closest("[data-vm]"), pk = e.target.closest("[data-ptt]");
      if (vm) { put("voiceMode", vm.dataset.vm); capturing = false; draw(); return; }
      if (pk && !capturing) {
        capturing = true; draw();
        const on = (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          if (ev.code === "Escape") { capturing = false; removeEventListener("keydown", on, true); draw(); return; }
          const mod = /^(Control|Alt|Shift|Meta)/.test(ev.code), combo = mod ? ev.code : (ev.ctrlKey ? "Ctrl+" : "") + (ev.altKey ? "Alt+" : "") + (ev.shiftKey ? "Shift+" : "") + ev.code;
          capturing = false; removeEventListener("keydown", on, true); put("pttKey", combo); draw();
        };
        addEventListener("keydown", on, true);
      }
    });
    el.addEventListener("change", (e) => {
      if (e.target.matches("[data-wake]")) put("wakePhrase", e.target.value.trim());
      else if (e.target.matches("[data-end]")) put("endPhrase", e.target.value.trim());
    });
    addEventListener("sk-wake", (ev) => { const s = el.querySelector("[data-wst]"); if (s && el.isConnected) s.textContent = ev.detail || "Слухач фрази вимкнено або ще запускається"; });
    draw();
  }
  function mountNew() {
    try { realVoicePage(); } catch (_) {}
    document.querySelectorAll("[data-newvoice]:not([data-m])").forEach((el) => {
      el.dataset.m = "1";
      const wrap = document.createElement("div"); wrap.className = "sk-ag"; wrap.innerHTML = '<div class="sk-agcard"><div data-voice></div></div>';
      el.append(wrap); try { voiceCard(wrap); } catch (_) {}
    });
  }
  // справжні картки (кожна сама ходить у backend) — для нового екрана налаштувань (skynet-settings-v3.js)
  window.SkAgentCards = { modesCard, toolsCard, voiceCard, telegramCard, customCard, activationCard };
  new MutationObserver(() => { try { mount(); } catch (_) {} try { mountNew(); } catch (_) {} }).observe(document.body, { childList: true, subtree: true });
  mount(); mountNew();
})();
