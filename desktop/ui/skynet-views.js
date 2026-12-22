/* Екрани з макета, які живуть поверх Головної: програми кульками, ранок, «Я вдома», стрічка дня. Лише справжні дані. */
(function () {
  "use strict";
  const home = document.getElementById("home");
  if (!home || !window.SkClock) return;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const api = (p, o) => window.SkBackend.api(p, o);
  const say = (m) => { try { toast(m); } catch (_) {} };
  const hhmm = (d) => String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  const got = (p) => api(p).catch(() => null);

  let box = null;
  function close() { if (!box) return; const b = box; box = null; b.classList.add("out"); setTimeout(() => b.remove(), 200); removeEventListener("keydown", onKey, true); }
  function onKey(e) { if (e.key === "Escape" && box) { e.stopPropagation(); e.preventDefault(); close(); } }
  function open(kind, ask) {
    close();
    box = document.createElement("div"); box.className = "lv-view " + kind; box.setAttribute("role", "dialog");
    box.innerHTML = '<div class="lv-mount"></div><button class="lv-x" aria-label="Закрити" title="Закрити (Esc)">×</button><div class="lv-body"><p class="lv-wait">Хвилинку…</p></div>';
    document.body.appendChild(box);
    addEventListener("keydown", onKey, true);
    box.querySelector(".lv-x").onclick = close;
    VIEWS[kind](box.querySelector(".lv-body"), box, ask).catch((e) => { if (box) box.querySelector(".lv-body").innerHTML = `<p class="lv-wait">Не вийшло: ${esc(e.message)}</p>`; });
  }

  /* ---------- програми: чим частіше відкриваєш, тим більша кулька ---------- */
  const PLACES = [[50, 50], [31, 36], [70, 34], [37, 72], [64, 71], [50, 20], [18, 58], [83, 57], [50, 88]];
  async function bubbles(el) {
    const cat = await api("/system/apps"), use = ST.appUse || {};
    const usual = ["Chrome", "Telegram", "Spotify", "Visual Studio Code", "Figma", "Blender", "Steam", "Discord", "Калькулятор", "Провідник"].map((w) => (cat.find((a) => a.name.toLowerCase().includes(w.toLowerCase()) && !/support|uninstall|видал|help|довід|center/i.test(a.name)) || {}).name).filter(Boolean);
    const names = [...new Set([...Object.keys(use).sort((a, b) => use[b] - use[a]), ...window.SkApps.pins(), ...usual])].filter((n) => cat.some((a) => a.name === n)).slice(0, 9);
    const h = new Date().getHours(), at = Object.entries(ST.appHours || {}).map(([n, r]) => [n, (r[h] || 0) + (r[(h + 23) % 24] || 0) + (r[(h + 1) % 24] || 0)]).sort((a, b) => b[1] - a[1])[0];
    const top = Math.max(1, ...names.map((n) => use[n] || 0));
    el.innerHTML = `<h1>Чим частіше відкриваєш,<br>тим більша кулька</h1><div class="lv-bubbles">${names.map((n, i) => {
      const any = names.some((x) => use[x]), s = any ? Math.round(104 + 96 * Math.sqrt((use[n] || 0) / top)) : 132;
      return `<button data-app="${esc(n)}" class="${i === 0 && use[n] ? "top" : ""}" style="left:${PLACES[i][0]}%;top:${PLACES[i][1]}%;width:${s}px;height:${s}px;--i:${i}">${window.SkApps.mark(n)}<span>${esc(window.SkApps.short(n))}</span></button>`;
    }).join("")}</div>${at && at[1] >= 3 ? `<button class="lv-hint" data-app="${esc(at[0])}">${window.SkApps.mark(at[0])}<span>Зазвичай о цій порі ти відкриваєш ${esc(window.SkApps.short(at[0]))}.</span></button>` : ""}<footer><small>Тягай кульки, як зручно. Alt і Пробіл відкривають це з будь-якої сторінки Скайнета.</small><button class="lv-btn" data-pins>Закріпити свої</button></footer>`;
    /* кульки можна тягати: стають, де відпустиш, і місце запам'ятовується */
    const field = el.querySelector(".lv-bubbles"), spots = ST.bubbles || (ST.bubbles = {});
    let drag = null, moved = false;
    field.querySelectorAll("[data-app]").forEach((b) => { const at = spots[b.dataset.app]; if (at) { b.style.left = at[0] + "%"; b.style.top = at[1] + "%"; } });
    field.onpointerdown = (e) => {
      const b = e.target.closest("[data-app]"); moved = false; if (!b || e.button) return;
      const r = field.getBoundingClientRect(), s = b.getBoundingClientRect();
      drag = { b, r, x: e.clientX, y: e.clientY, dx: s.x + s.width / 2 - e.clientX, dy: s.y + s.height / 2 - e.clientY, half: s.width / 2 };
      b.setPointerCapture(e.pointerId);
    };
    field.onpointermove = (e) => {
      if (!drag || (!moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6)) return;
      moved = true; drag.b.classList.add("drag");
      const fit = (v, size) => Math.max(drag.half, Math.min(size - drag.half, v)) / size * 100;
      drag.b.style.left = fit(e.clientX + drag.dx - drag.r.x, drag.r.width) + "%"; drag.b.style.top = fit(e.clientY + drag.dy - drag.r.y, drag.r.height) + "%";
    };
    field.onpointerup = field.onpointercancel = () => {
      if (drag && moved) { spots[drag.b.dataset.app] = [parseFloat(drag.b.style.left), parseFloat(drag.b.style.top)]; save(); drag.b.classList.remove("drag"); }
      drag = null;
    };
    el.onclick = (e) => {
      if (moved) { moved = false; return; }
      const b = e.target.closest("[data-app]"); if (b) { close(); return window.SkApps.launch(b.dataset.app); }
      if (e.target.closest("[data-pins]")) { close(); window.SkApps.picker(); }
    };
  }

  /* ---------- ранок: справи дня на хребті гір ---------- */
  async function morning(el, view) {
    const [agenda, wx] = await Promise.all([got("/tasks/agenda"), Promise.resolve(document.getElementById("wxT")?.textContent || "")]);
    const todo = (agenda || []).filter((t) => !t.done), timed = todo.filter((t) => t.at), h = new Date().getHours();
    const n = todo.length, word = n % 10 === 1 && n % 100 !== 11 ? "справа" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 > 20) ? "справи" : "справ";
    const first = timed[0], temp = /\d/.test(wx) ? ` За вікном ${wx}.` : "";
    const text = (n ? `${n} ${word} на сьогодні${first ? `, перша о ${first.at.slice(11, 16)}` : ""}.` : "На сьогодні нічого не заплановано.") + temp;
    const hello = h >= 5 && h < 12 ? "Доброго ранку" : h < 18 ? "Твій день" : "Добрий вечір";
    // хребет гір: час доби зліва направо, з 6:00 до 24:00, картки справ стоять на ньому
    const ridge = [[0, 725], [40, 712], [110, 690], [170, 684], [225, 655], [300, 620], [360, 595], [412, 552], [470, 580], [520, 592], [570, 625], [620, 640], [680, 600], [750, 560], [822, 512], [880, 560], [930, 610], [990, 660], [1030, 678], [1085, 655], [1135, 625], [1190, 615], [1240, 605], [1290, 620], [1340, 628], [1390, 660], [1440, 690]];
    const yAt = (x) => { for (let i = 1; i < ridge.length; i++) if (x <= ridge[i][0]) { const [p, q] = [ridge[i - 1], ridge[i]]; return p[1] + ((x - p[0]) / (q[0] - p[0])) * (q[1] - p[1]); } return 690; };
    const X = (h) => Math.min(1330, Math.max(110, 120 + ((h - 6) / 18) * 1200)), path = "M" + ridge.map((p) => p.join(" ")).join("L");
    const clock = new Date().getHours() + new Date().getMinutes() / 60;
    let last = -999, high = false;
    const pins = timed.slice(0, 6).map((t) => { const x = X(+t.at.slice(11, 13) + +t.at.slice(14, 16) / 60), y = yAt(x); high = x - last < 190 ? !high : false; last = x;
      return `<div class="pin" style="left:${x}px;top:${y}px;--up:${high ? 160 : 70}px"><div class="fig-card"><b>${t.at.slice(11, 16)}</b><span>${esc(t.title)}</span></div></div>`; }).join("");
    const deg = parseInt(wx, 10), dress = isNaN(deg) ? "" : deg < 0 ? " Вдягни теплу куртку." : deg < 10 ? " Візьми куртку." : deg > 24 ? " Буде спекотно." : "";
    const free = todo.filter((t) => !t.at);
    const info = [
      ["M4 6h16v12H4zM4 7l8 6 8-6", free.length ? "Без часу: " + free.slice(0, 2).map((t) => t.title).join(", ") : n ? "Усі справи мають свій час" : "Додай справу в плані дня або скажи мені"],
      ["M7 18a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.7 1.2A3.4 3.4 0 0 1 17 18z", isNaN(deg) ? "Погода зараз недоступна" : `За вікном ${wx}.${dress}`],
      ["M3 8h15v8H3zM21 11v2M11 9l-2 3h3l-2 3", "Заряд дивлюся…"],
    ];
    el.innerHTML = `<div class="fig fm"><h1>${hello}</h1><p class="sub">${esc(text)}</p><button class="fig-btn p" data-say>Розкажи вголос</button>
      <svg viewBox="0 0 1440 900"><path class="fill" d="${path}L1440 900L0 900Z"/><path class="line" d="${path}"/><circle class="nowdot" cx="${X(clock)}" cy="${yAt(X(clock))}" r="6"/></svg>
      ${pins}${info.map(([d, t], i) => `<div class="fig-card info" style="left:${71 + i * 439}px"><svg viewBox="0 0 24 24"><path d="${d}"/></svg><span data-info="${i}">${esc(t)}</span></div>`).join("")}</div>`;
    const power = el.querySelector('[data-info="2"]');
    if (navigator.getBattery) navigator.getBattery().then((b) => { const k = Math.round(b.level * 100); power.textContent = b.charging ? (k >= 99 ? "Комп'ютер заряджений, живиться від мережі" : `Заряджається, зараз ${k}%`) : `Заряд ${k}%${k < 25 ? ", варто під'єднати зарядку" : ""}`; });
    else power.textContent = "Заряд цей комп'ютер не повідомляє";
    el.querySelector("[data-say]").onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try {
        const s = window.SkBackend; await s.ready;
        const list = timed.map((t) => `О ${t.at.slice(11, 16)} — ${t.title}.`).join(" ");
        const r = await fetch(s.state.url + "/voice/speak", { method: "POST", headers: { Authorization: "Bearer " + s.state.token, "Content-Type": "application/json" }, body: JSON.stringify({ text: `${hello}. ${text} ${list}`, voice: ST.agentVoice && ST.agentVoice !== "off" ? ST.agentVoice : "male" }) });
        if (!r.ok) throw new Error("Озвучка зараз недоступна");
        const a = new Audio(URL.createObjectURL(await r.blob())); view.addEventListener("remove", () => a.pause()); new MutationObserver((_, o) => { if (!view.isConnected) { a.pause(); o.disconnect(); } }).observe(document.body, { childList: true }); await a.play();
      } catch (er) { say(er.message); }
      b.disabled = false;
    };
  }

  /* ---------- «Я вдома»: чим зайнятись до 23:00 ---------- */
  async function evening(el) {
    const [agenda, scn] = await Promise.all([got("/tasks/agenda"), got("/scenarios")]);
    const now = hhmm(new Date()), next = (agenda || []).filter((t) => !t.done && (!t.at || t.at.slice(11, 16) >= now))[0];
    const cards = [];
    if (next) cards.push({ t: next.title, d: next.at ? `У плані о ${next.at.slice(11, 16)}.` : "Є в плані на сьогодні.", act: "plan" });
    (scn || []).filter((s) => s.enabled).slice(0, next ? 2 : 3).forEach((s) => cards.push({ t: s.name, d: "Запущу твій сценарій.", id: s.id }));
    cards.push({ t: "Поговорити", d: "Напиши, що хочеться, і придумаємо.", act: "chat" });
    const list = cards.slice(0, 3);
    const ICON = { study: "M12 6c-2-1.500-5-1.500-8-.500v13c3-1 6-1 8 .500 2-1.500 5-1.500 8-.500v-13c-3-1-6-1-8 .500zM12 6v13", work: "M4 8h16v11H4zM9 8V5h6v3M4 13h16", plan: "M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3", chat: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z", run: "M7 8h10a5 5 0 0 1 4 8c-1 2-3 2-4 0l-1-1H8l-1 1c-1 2-3 2-4 0a5 5 0 0 1 4-8zM8 10v4M6 12h4M16 11h.01M18 13h.01" };
    const AT = list.length === 1 ? [[570, 300]] : [[160, 470], [570, 300], [980, 470]];
    el.innerHTML = `<div class="fig fe"><h1>Ти вдома.<br>Вечір твій до 23:00.</h1><p>${next ? "Спершу справа з плану, далі як захочеш." : "На сьогодні нічого термінового."}</p>
      <svg viewBox="0 0 1440 900"><path d="M200 690C200 116 1240 116 1240 690"/><circle cx="310" cy="425" r="8"/><circle cx="720" cy="260" r="8" class="lil"/><circle cx="1120" cy="415" r="8"/></svg>
      ${list.map((c, i) => `<button class="fig-card opt${i === 1 || list.length === 1 ? " mid" : ""}" style="left:${AT[i][0]}px;top:${AT[i][1]}px;--i:${i}" data-i="${i}"><b><svg viewBox="0 0 24 24"><path d="${ICON[!c.id ? c.act : /навч|урок|study/i.test(c.t) ? "study" : /робот|work/i.test(c.t) ? "work" : "run"]}"/></svg>${esc(c.t)}</b><span>${esc(c.d)}</span></button>`).join("")}
      <img src="look/mascot.png" alt=""><time style="left:180px">${now}</time><time style="left:1222px">23:00</time>
      <div class="row"><button class="fig-btn p" data-pickone>Обери сам</button><button class="fig-btn" data-no>Не сьогодні</button></div></div>`;
    const run = async (c) => {
      close();
      if (c.id) { try { await api(`/scenarios/${c.id}/run`, { method: "POST", body: JSON.stringify({ text: "" }) }); say("Запущено: " + c.t); } catch (er) { say(er.message); } }
      else if (c.act === "chat") document.getElementById("ask").focus();
      else say("Почни з цього: " + c.t);
    };
    el.onclick = (e) => {
      const o = e.target.closest("[data-i]"); if (o) return run(list[+o.dataset.i]);
      if (e.target.closest("[data-no]")) return close();
      if (e.target.closest("[data-pickone]")) { const all = [...el.querySelectorAll(".opt")], k = Math.floor(Math.random() * all.length); all.forEach((x, i) => x.classList.toggle("chosen", i === k)); setTimeout(() => run(list[k]), 800); }
    };
  }

  /* ---------- стрічка дня: журнал дій агента ---------- */
  async function feed(el) {
    const rows = (await api("/agent/journal?limit=200")) || [];
    const day = new Date().toDateString();
    const stamp = (s) => new Date(String(s).replace(" ", "T"));
    const today = rows.filter((r) => stamp(r.at).toDateString() === day);
    const list = (today.length ? today : rows).slice(-40);
    const names = (t) => { const l = window.SkNodes && window.SkNodes.labels && window.SkNodes.labels[t]; return (l && l[0]) || t.replace(/_/g, " "); };
    const head = today.length ? "Що я зробив сьогодні" : list.length ? "Сьогодні ще нічого. Ось останнє" : "Поки порожньо";
    el.innerHTML = `<div class="fig ff"><div class="fig-card lv-detail"></div><div class="ffside"><h1>${head}</h1><p>${list.length ? "Тисни на картку внизу, щоб побачити, чим усе скінчилось." : "Щойно агент щось зробить на комп'ютері, це з'явиться тут."}</p><div class="acts"></div></div>
      <div class="lv-tape">${list.map((r, i) => `<button data-i="${i}" class="${r.outcome === "ok" ? "" : "bad"}"><time>${hhmm(stamp(r.at))}</time><b>${esc(names(r.tool))}</b></button>`).join("")}</div><div class="ruler"><i></i></div></div>`;
    const show = (i) => {
      const r = list[i]; if (!r) return;
      el.querySelectorAll(".lv-tape button").forEach((b, k) => b.setAttribute("aria-pressed", k === i));
      const state = r.outcome === "ok" ? "Зроблено" : { "відмова": "Не дозволено", "помилка": "Помилка", "пауза": "Пауза", "зупинено": "Зупинено" }[r.outcome] || r.outcome;
      const note = r.outcome === "зупинено" ? "Ти натиснув «Стоп», тому цього не зроблено." : r.outcome === "пауза" ? "Агента було поставлено на паузу, тому цього не зроблено." : r.summary.replace(/^(OK|ПОМИЛКА|ВІДМОВА):?\s*/, "");
      el.querySelector(".lv-detail").innerHTML = `<small>${hhmm(stamp(r.at))} · ${state}</small><h2>${esc(names(r.tool))}</h2><p>${esc(note)}</p>`;
      el.querySelector(".acts").innerHTML = r.undo ? '<button class="fig-btn p" data-undo>↶&nbsp; Повернути, як було</button>' : "";
      el.querySelector(".ruler i").style.left = (list.length > 1 ? (i / (list.length - 1)) * 100 : 50) + "%";
      const u = el.querySelector("[data-undo]");
      if (u) u.onclick = async () => { u.disabled = true; try { await api("/agent/journal/undo/" + r.undo, { method: "POST" }); r.undo = null; u.textContent = "Повернуто"; say("Повернуто, як було"); } catch (er) { u.disabled = false; say(er.message); } };
      el.querySelector(`.lv-tape [data-i="${i}"]`).scrollIntoView({ inline: "center", block: "nearest" });
    };
    el.querySelector(".lv-tape").onclick = (e) => { const b = e.target.closest("[data-i]"); if (b) show(+b.dataset.i); };
    if (list.length) show(list.length - 1); else el.querySelector(".lv-detail").remove();
  }

  /* ---------- прибрати робочий стіл: «було» і «стане», нічого не видаляється ---------- */
  const FOLDER = '<svg viewBox="0 0 120 100"><path d="M4 16a12 12 0 0 1 12-12h28l14 14h46a12 12 0 0 1 12 12v54a12 12 0 0 1-12 12H16A12 12 0 0 1 4 84z"/></svg>';
  const FILE = '<svg viewBox="0 0 46 58"><path d="M6 0h24l16 16v36a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6V6a6 6 0 0 1 6-6z"/><path class="ear" d="M30 0l16 16H30z"/></svg>';
  async function tidy(el) {
    const [state, rows] = await Promise.all([api("/system/tidy"), got("/agent/journal?limit=40")]);
    const waiting = Object.values(state.plan).flat().length, done = !waiting && state.done;
    const groups = done ? state.done.groups : state.plan, names = Object.keys(groups), total = done ? state.done.moved : waiting;
    const files = Math.min(36, total), spot = (i) => `left:${3 + (i % 6) * 16 + ((i * 37) % 7)}%;top:${3 + Math.floor(i / 6) * 15.5 + ((i * 53) % 5)}%;opacity:${0.45 + ((i * 29) % 6) / 11}`;
    const n10 = total % 10, n100 = total % 100, word = n10 === 1 && n100 !== 11 ? "файл" : n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 > 20) ? "файли" : "файлів";
    const day = new Date().toDateString(), tape = (rows || []).filter((r) => new Date(String(r.at).replace(" ", "T")).toDateString() === day).slice(-7);
    const label = (t) => (window.SkNodes && window.SkNodes.labels && window.SkNodes.labels[t] && window.SkNodes.labels[t][0]) || t.replace(/_/g, " ");
    const title = done ? "Прибрав твій робочий стіл" : total ? "Прибрати твій робочий стіл?" : "На столі вже чисто";
    const text = done ? `${total} ${word} лежать у теках (${names.length}). Я нічого не видаляв.` : total ? `${total} ${word} розкладу по теках (${names.length}). Нічого не видаляю, ярлики лишаю на місці.` : "Окремих файлів, які варто розкласти, немає.";
    el.innerHTML = `<div class="fig ft"><div class="fig-card split" style="--cut:${total ? 50 : 8}%">
        <div class="after">${names.slice(0, 4).map((g) => `<button data-folder="${esc(g)}">${FOLDER}<span>${esc(g)}</span><small>${groups[g].length}</small></button>`).join("")}</div>
        <div class="before">${Array.from({ length: files }, (_, i) => `<i style="${spot(i)}" title="${esc(Object.values(groups).flat()[i] || "")}">${FILE}</i>`).join("")}</div>
        <b class="tag was">Було</b><b class="tag now">${done ? "Стало" : "Стане"}</b><div class="cut" role="slider" aria-label="Було і стане" tabindex="0"><i>‹ ›</i></div></div>
      <div class="ffside"><h1>${title}</h1><p>${esc(text)}</p><div class="acts">
        ${done ? '<button class="fig-btn p" data-back>↶&nbsp; Повернути як було</button><button class="fig-btn" data-folder="">Відкрити папки</button>' : total ? '<button class="fig-btn p" data-go>Прибрати</button>' : ""}
        ${state.done && !done ? '<button class="fig-btn" data-back>↶&nbsp; Повернути минуле прибирання</button>' : ""}
        <button class="fig-btn" data-friday aria-pressed="${!!ST.tidyFriday}">${ST.tidyFriday ? "✓ Нагадую щоп'ятниці" : "Нагадувати щоп'ятниці"}</button></div></div>
      <div class="lv-tape">${tape.map((r) => `<button data-feed><time>${hhmm(new Date(String(r.at).replace(" ", "T")))}</time><b>${esc(label(r.tool))}</b></button>`).join("")}</div>${tape.length ? '<div class="ruler"><i style="left:100%"></i></div>' : ""}</div>`;
    const split = el.querySelector(".split"), cut = el.querySelector(".cut");
    let at = total ? 50 : 8;
    const set = (v) => { at = Math.max(4, Math.min(96, v)); split.style.setProperty("--cut", at + "%"); };
    cut.onpointerdown = (e) => { cut.setPointerCapture(e.pointerId); cut.onpointermove = (m) => { const r = split.getBoundingClientRect(); set(((m.clientX - r.x) / r.width) * 100); }; };
    cut.onpointerup = () => { cut.onpointermove = null; };
    cut.onkeydown = (e) => { if (e.key === "ArrowLeft") set(at - 5); if (e.key === "ArrowRight") set(at + 5); };
    const again = () => tidy(el).catch((e) => say(e.message));
    el.onclick = async (e) => {
      const b = e.target.closest("button"); if (!b) return;
      try {
        if (b.matches("[data-go]")) { b.disabled = true; const r = await api("/system/tidy", { method: "POST" }); if (r.skipped) say(`Не вдалося перенести: ${r.skipped}`); return again(); }
        if (b.matches("[data-back]")) { b.disabled = true; const r = await api("/system/tidy/undo", { method: "POST" }); say(r.left ? `Повернуто ${r.restored}, ще ${r.left} не вийшло` : "Повернуто, як було"); return again(); }
        if (b.matches("[data-folder]")) await api("/system/tidy/open", { method: "POST", body: JSON.stringify({ folder: b.dataset.folder }) });
        if (b.matches("[data-friday]")) { ST.tidyFriday = !ST.tidyFriday; save(); b.textContent = ST.tidyFriday ? "✓ Нагадую щоп'ятниці" : "Нагадувати щоп'ятниці"; b.setAttribute("aria-pressed", ST.tidyFriday); }
        if (b.matches("[data-feed]")) open("feed");
      } catch (er) { b.disabled = false; say(er.message); }
    };
  }

  /* ---------- «зроби тихіше і екран тепліший»: дві смуги, видно «було» і «стане» ---------- */
  async function tune(el, view, ask) {
    const q = (ask || "зроби тихіше і екран тепліший").toLowerCase();
    const [vol, warm] = await Promise.all([got("/system/volume"), got("/system/warmth")]);
    const was = { vol: vol && vol.level != null ? Math.round(vol.level * 100) : null, warm: warm && warm.available ? warm.percent : null };
    const to = (v, down, up, step) => (v == null ? null : Math.max(0, Math.min(100, down.test(q) ? v - step : up.test(q) ? v + step : v)));
    const now = { vol: to(was.vol, /тихіше/, /гучніше|голосніше/, 25), warm: to(was.warm, /холодніш/, /тепліш/, 45) };
    const put = { vol: (v) => api("/system/volume", { method: "POST", body: JSON.stringify({ level: v }) }), warm: (v) => api("/system/warmth", { method: "PUT", body: JSON.stringify({ percent: v }) }) };
    const card = (k, name, d, x) => now[k] == null ? "" : `<div class="fig-card tc" style="left:${x}px"><header><svg viewBox="0 0 24 24"><path d="${d}"/></svg><b>${name}</b><span>${was[k]} → <strong data-v="${k}">${now[k]}</strong></span></header>
      <div class="tc-bar" style="--v:${now[k]}%"><u></u><em style="left:${was[k]}%"></em><input type="range" min="0" max="100" value="${now[k]}" data-k="${k}" aria-label="${name}"></div></div>`;
    const words = esc(ask || "зроби тихіше і екран тепліший").replace(/(тихіше|гучніше|голосніше|тепліший|тепліше|холодніший|холодніше)/gi, "<em>$1</em>");
    el.innerHTML = `<div class="fig ftn"><div class="panel"></div><h1>${words}</h1><svg class="links" viewBox="0 0 1440 900"><path d="M545 305C545 350 478 345 478 396"/><path d="M1015 305C1015 350 962 345 962 396"/></svg>
      ${card("vol", "Гучність", "M4 9v6h4l5 4V5L8 9zM17 9c1.5 2 1.5 4 0 6", 248)}${card("warm", "Тепло екрана", "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.500 17.500 19 19M19 5l-1.500 1.500M6.500 17.500 5 19", 732)}
      <div class="row"><button class="fig-btn p" data-keep>↵&nbsp; Залишити так</button><button class="fig-btn" data-undo>Повернути</button><button class="fig-btn" data-eve aria-pressed="${!!ST.eveTune}">${ST.eveTune ? "✓ Так щовечора" : "Завжди так увечері"}</button></div>
      <p>${now.warm == null ? "Тепло екрана на цьому комп'ютері недоступне." : "Зміни видно одразу. Повзунок можна потягнути рукою."}</p></div>`;
    const apply = async (k, v) => { try { await put[k](v); } catch (e) { say(e.message); } };
    for (const k of ["vol", "warm"]) if (now[k] != null && now[k] !== was[k]) apply(k, now[k]);
    let timer = 0;
    el.oninput = (e) => { const k = e.target.dataset.k; if (!k) return; now[k] = +e.target.value; e.target.parentElement.style.setProperty("--v", now[k] + "%"); el.querySelector(`[data-v="${k}"]`).textContent = now[k]; clearTimeout(timer); timer = setTimeout(() => apply(k, now[k]), 90); };
    el.onclick = async (e) => {
      if (e.target.closest("[data-keep]")) return close();
      if (e.target.closest("[data-undo]")) { for (const k of ["vol", "warm"]) if (was[k] != null) await apply(k, was[k]); return close(); }
      const b = e.target.closest("[data-eve]");
      if (b) { ST.eveTune = ST.eveTune ? null : { vol: now.vol, warm: now.warm }; save(); b.textContent = ST.eveTune ? "✓ Так щовечора" : "Завжди так увечері"; b.setAttribute("aria-pressed", !!ST.eveTune); }
    };
  }

  /* ---------- квитки: лише приклад, як виглядатиме підтвердження. Нічого не купується ---------- */
  async function tickets(el) {
    const COLS = [[300, 3], [523, 7], [971, 2]], taken = new Set([0, 17, 33, 41, 46, 58, 63, 70]);
    let n = 0, seats = "";
    for (let row = 0; row < 7; row++) for (const [x, count] of COLS) for (let i = 0; i < count; i++, n++) {
      const pick = row === 4 && x === 523 && (i === 2 || i === 3), bow = x === 523 ? -10 : 0;
      seats += `<button class="seat${pick ? " on" : ""}" ${taken.has(n) && !pick ? "disabled" : ""} style="left:${(x + i * 56) * 0.75}px;top:${(497 + row * 56 + bow) * 0.75}px" data-seat="${row + 1}:${n}" aria-label="Ряд ${row + 1}" aria-pressed="${pick}"></button>`;
    }
    el.innerHTML = `<div class="fig ftk"><div class="hall"><div class="bar">←&nbsp;&nbsp;↻<span>приклад, вибір місць</span></div><h2>Субота, 19:20</h2><p>Зал 3, український дубляж</p>
        <svg viewBox="0 0 900 40" class="screen"><path d="M60 32Q450 -4 840 32"/></svg></div>${seats}<p class="foot" data-where></p><strong class="sum" data-sum></strong>
      <div class="tk-side"><h1>Квитки на суботу</h1><ol><li class="ok">Знайшов сеанси</li><li class="ok">Ти вибрав 19:20</li><li class="ok">Вибрав два місця поруч</li><li class="now">Чекаю на твоє слово</li><li>Надішлю квитки в чат</li></ol>
        <img src="look/mascot.png" alt=""><div class="fig-card pay"><h3 data-ask></h3><p>Це приклад: оплату не підключено.</p><div class="slide"><span>Потягни, щоб оплатити</span><button aria-label="Потягни, щоб оплатити">»</button></div></div></div></div>`;
    const count = () => {
      const on = [...el.querySelectorAll(".seat.on")], sum = on.length * 180;
      el.querySelector("[data-sum]").textContent = sum + " ₴"; el.querySelector("[data-ask]").textContent = sum ? `Оплатити ${sum} ₴?` : "Обери місця";
      el.querySelector("[data-where]").textContent = on.length ? "Ряд " + [...new Set(on.map((s) => s.dataset.seat.split(":")[0]))].join(" і ") + ", місць: " + on.length : "Місця не вибрані";
    };
    el.onclick = (e) => { const s = e.target.closest(".seat"); if (!s) return; s.classList.toggle("on"); s.setAttribute("aria-pressed", s.classList.contains("on")); count(); };
    const knob = el.querySelector(".slide button"), track = el.querySelector(".slide");
    const done = () => { track.classList.add("done"); track.querySelector("span").textContent = "Не списано нічого: це приклад"; };
    knob.onpointerdown = (e) => {
      const x0 = e.clientX, k = track.getBoundingClientRect().width / track.offsetWidth, max = track.offsetWidth - knob.offsetWidth - 10;
      let at = 0; knob.setPointerCapture(e.pointerId);
      knob.onpointermove = (m) => { at = Math.max(0, Math.min(max, (m.clientX - x0) / k)); knob.style.translate = at + "px 0"; };
      knob.onpointerup = () => { knob.onpointermove = knob.onpointerup = null; if (at > max * 0.9) done(); else knob.style.translate = "0 0"; };
    };
    knob.onkeydown = (e) => { if (e.key === "Enter") { knob.style.translate = track.offsetWidth - knob.offsetWidth - 10 + "px 0"; done(); } };
    count();
  }

  const VIEWS = { bubbles, morning, evening, feed, tidy, tune, tickets };
  window.SkViews = { open, close };
  // щоп'ятниці лише відкриває екран: переносить тільки натиск кнопки
  setTimeout(() => { const d = new Date(), key = d.toDateString(); if (ST.tidyFriday && d.getDay() === 5 && ST.tidyAsked !== key) { ST.tidyAsked = key; save(); open("tidy"); } }, 4000);
  document.getElementById("dock").addEventListener("click", close, true);

  /* входи: кнопки вгорі Головної, Alt+Пробіл і прості фрази в полі */
  const bar = document.createElement("nav"); bar.className = "lv-entry";
  bar.innerHTML = [["feed", "Стрічка дня"], ["tidy", "Прибрати стіл"], ["morning", "Брифінг"], ["evening", "Я вдома"], ["bubbles", "Програми"]].map(([k, n]) => `<button data-view="${k}">${n}</button>`).join("");
  document.body.appendChild(bar);
  bar.onclick = (e) => { const b = e.target.closest("[data-view]"); if (b) open(b.dataset.view); };
  addEventListener("keydown", (e) => { if (e.altKey && e.code === "Space") { e.preventDefault(); box && box.classList.contains("bubbles") ? close() : open("bubbles"); } });
  const PHRASE = [[/^(я )?вдома[.!]?$/i, "evening"], [/^(доброго ранку|ранок|брифінг)[.!]?$/i, "morning"], [/^(стрічка( дня)?|що ти зробив)[?.!]?$/i, "feed"], [/^прибери( мій)?( робочий)? стіл[.!]?$/i, "tidy"], [/^(зроби )?.*(тихіше|гучніше|тепліш|холодніш).*(екран|тихіше|гучніше)?[.!]?$/i, "tune"], [/^(квитки|квитки в кіно)[.!]?$/i, "tickets"]];
  const catchPhrase = (e) => {
    if (e.type === "keydown" && e.key !== "Enter") return;
    const a = document.getElementById("ask"), hit = PHRASE.find(([re]) => re.test(a.value.trim()));
    if (!hit) return;
    e.preventDefault(); e.stopImmediatePropagation(); const said = a.value.trim(); a.value = ""; a.blur(); open(hit[1], said);
  };
  document.addEventListener("keydown", (e) => { if (e.target.id === "ask") catchPhrase(e); }, true);
  document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("#go")) catchPhrase(e); }, true);
})();

/* Нотатки за макетом: стос папок із корінцями, верхня розгорнута кремовою карткою. Редактор (openSheet) лишається той самий. */
(function () {
  "use strict";
  if (typeof mountRiffle !== "function" || typeof NB === "undefined") return;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const BOX = /^\s*(?:\[( |x|х)?\]|- \[( |x|х)\])\s*(.*)$/i, RICH = /<(b|i|u|s|ul|ol|li|img|a|font|span|h\d|strong|em|mark)\b/i;
  let cur = 0;
  function draw(el) {
    cur = Math.max(0, Math.min(cur, NB.length - 1));
    const n = NB[cur], lines = String(n.x || "").split("\n").filter((l) => l.trim());
    const show = NB.map((_, k) => k).filter((k) => k !== cur); // видно всі папки, а не лише п'ять
    el.innerHTML = `<div class="nt"><header class="nf-head"><h1>Нотатки</h1><p>Тягни за корінець, і картка вилазить зі стосу.</p></header><button class="nf-new">+&nbsp; Нова картка</button><div class="nt-stack" style="--n:${show.length}">${show.map((k, i) => `<button class="nt-back" data-n="${k}" style="--d:${show.length - i};--x:${(i * 37) % 70}%"><span>${esc(NB[k].t)}</span></button>`).join("")}</div>
      <article class="nt-card" tabindex="0" aria-label="Відкрити «${esc(n.t)}»"><em>${esc(n.t)}</em><h3>${esc(lines[0] ? lines[0].replace(BOX, "$3") : "Тут ще порожньо")}</h3>
      <div class="nt-lines">${lines.slice(1, 7).map((l) => { const m = l.match(BOX); if (!m) return `<p>${esc(l)}</p>`; const on = /[xх]/i.test(m[1] || m[2] || ""); return `<label class="${on ? "on" : ""}"><input type="checkbox" data-line="${esc(l)}"${on ? " checked" : ""}${RICH.test(n.h || "") ? " disabled" : ""}><span>${esc(m[3])}</span></label>`; }).join("") || (lines[0] ? "" : "<p>Натисни на картку і пиши. Рядок, що починається з [ ], стане галочкою.</p>")}</div>
      ${lines.length ? "" : '<div class="nt-tpl"><span>Почни з готового</span><button data-tpl="0">Список покупок</button><button data-tpl="1">Справи на сьогодні</button><button data-tpl="2">Ідея</button></div>'}<footer><button data-open>Відкрити</button>${lines.length ? '<button class="ai" data-ai>✦&nbsp; Напиши сценарій за цим</button>' : ""}</footer><figure class="nf-shot"><i></i><span>${esc(n.t)}</span></figure></article></div>`;
    el.onclick = (e) => {
      if (e.target.closest(".nf-new")) { const b = el.closest(".notesHost, body").querySelector("[data-addfolder]"); if (b) b.click(); return; }
      const tab = e.target.closest("[data-n]"); if (tab) { if (e.detail === 0 || !pulled) pull(el, +tab.dataset.n); pulled = false; return; }
      const box = e.target.closest("input[data-line]");
      if (box) {
        const all = String(n.x || "").split("\n"), i = all.indexOf(box.dataset.line);
        if (i >= 0) { const m = all[i].match(BOX); all[i] = (box.checked ? "[x] " : "[ ] ") + m[3]; n.x = all.join("\n"); n.h = all.map(esc).join("<br>"); saveNB(); draw(el); }
        return;
      }
      if (e.target.closest("label")) return;
      const tpl = e.target.closest("[data-tpl]");
      if (tpl) { n.x = ["Покупки на тиждень\n[ ] Хліб\n[ ] Молоко\n[ ] Кава", "Справи на сьогодні\n[ ] Найважливіше\n[ ] Відповісти на повідомлення\n[ ] Прогулятись", "Нова ідея\nЩо це:\nНавіщо:\nПерший крок:"][+tpl.dataset.tpl]; n.h = n.x.split("\n").map(esc).join("<br>"); saveNB(); return draw(el); }
      if (e.target.closest("[data-ai]")) { openApp("chat"); setTimeout(() => { const t = [...document.querySelectorAll(".sk-cmp textarea")].find((x) => x.offsetParent); if (t) { t.value = `Ось моя нотатка «${n.t}»:\n${n.x}\n\nНапиши сценарій за цим.`; t.dispatchEvent(new Event("input", { bubbles: true })); t.focus(); } }, 400); return; }
      if (e.target.closest(".nt-card")) openSheet(cur, el);
    };
    el.onkeydown = (e) => { if (e.key === "Enter" && e.target.classList.contains("nt-card")) openSheet(cur, el); };
    // тягнеш корінець угору — папка їде за рукою; відпустив вище порога — картка витягується
    el.onpointerdown = (e) => {
      const tab = e.target.closest(".nt-back"); if (!tab || e.button) return;
      const y = e.clientY; let dy = 0; pulled = false; tab.setPointerCapture(e.pointerId); tab.classList.add("held");
      tab.onpointermove = (m) => { dy = Math.max(-140, Math.min(0, m.clientY - y)); tab.style.translate = `0 ${dy}px`; };
      tab.onpointerup = tab.onpointercancel = () => {
        tab.onpointermove = tab.onpointerup = tab.onpointercancel = null; tab.classList.remove("held"); tab.style.translate = "";
        if (dy < -8) { pulled = true; if (dy < -36) pull(el, +tab.dataset.n); }
      };
    };
  }
  let pulled = false;
  function pull(el, k) {
    cur = k; draw(el);
    const card = el.querySelector(".nt-card");
    if (card && !matchMedia("(prefers-reduced-motion:reduce)").matches)
      card.animate([{ opacity: 0, transform: "translateY(-90px) scale(.9)" }, { opacity: 1, offset: 0.4 }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.22,.9,.24,1)" });
  }
  mountRiffle = function (el) { el._gs = null; el._go = () => draw(el); draw(el); };
  const add = document.addEventListener.bind(document);
  add("click", (e) => { if (e.target.closest && e.target.closest("[data-addfolder]")) cur = NB.length - 1; }, true);
})();
