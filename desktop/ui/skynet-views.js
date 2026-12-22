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
  function open(kind) {
    close();
    box = document.createElement("div"); box.className = "lv-view " + kind; box.setAttribute("role", "dialog");
    box.innerHTML = '<div class="lv-mount"></div><button class="lv-x" aria-label="Закрити" title="Закрити (Esc)">×</button><div class="lv-body"><p class="lv-wait">Хвилинку…</p></div>';
    document.body.appendChild(box);
    addEventListener("keydown", onKey, true);
    box.querySelector(".lv-x").onclick = close;
    VIEWS[kind](box.querySelector(".lv-body"), box).catch((e) => { if (box) box.querySelector(".lv-body").innerHTML = `<p class="lv-wait">Не вийшло: ${esc(e.message)}</p>`; });
  }

  /* ---------- програми: чим частіше відкриваєш, тим більша кулька ---------- */
  const PLACES = [[50, 50], [31, 36], [70, 34], [37, 72], [64, 71], [50, 20], [18, 58], [83, 57], [50, 88]];
  async function bubbles(el) {
    const cat = await api("/system/apps"), use = ST.appUse || {};
    const names = [...new Set([...Object.keys(use).sort((a, b) => use[b] - use[a]), ...window.SkApps.pins()])].filter((n) => cat.some((a) => a.name === n)).slice(0, 9);
    const top = Math.max(1, ...names.map((n) => use[n] || 0));
    el.innerHTML = `<h1>Чим частіше відкриваєш,<br>тим більша кулька</h1><div class="lv-bubbles">${names.map((n, i) => {
      const any = names.some((x) => use[x]), s = any ? Math.round(104 + 96 * Math.sqrt((use[n] || 0) / top)) : 132;
      return `<button data-app="${esc(n)}" class="${i === 0 && use[n] ? "top" : ""}" style="left:${PLACES[i][0]}%;top:${PLACES[i][1]}%;width:${s}px;height:${s}px;--i:${i}">${window.SkApps.mark(n)}<span>${esc(window.SkApps.short(n))}</span></button>`;
    }).join("")}</div><footer><small>Тягай кульки, як зручно. Alt і Пробіл відкривають це з будь-якої сторінки Скайнета.</small><button class="lv-btn" data-pins>Закріпити свої</button></footer>`;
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
    // хребет: час доби зліва направо, з 6:00 до 24:00
    const ridge = [[0, 78], [8, 70], [16, 52], [24, 64], [33, 72], [42, 40], [50, 58], [58, 78], [66, 62], [76, 55], [86, 66], [100, 60]];
    const yAt = (x) => { for (let i = 1; i < ridge.length; i++) if (x <= ridge[i][0]) { const [a, b] = [ridge[i - 1], ridge[i]]; return a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]); } return 60; };
    const path = "M" + ridge.map(([x, y]) => `${x * 10} ${y * 3}`).join("L");
    el.innerHTML = `<header><h1>${hello}</h1><p>${esc(text)}</p></header><button class="lv-btn p" data-say>Розкажи вголос</button>
      <div class="lv-ridge"><svg viewBox="0 0 1000 300" preserveAspectRatio="none"><path d="${path}L1000 300L0 300Z" fill="rgba(240,180,134,.14)"/><path d="${path}" fill="none" stroke="var(--acc)" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>
      ${[9, 12, 15, 18, 21].map((t) => `<time style="left:${((t - 6) / 18) * 100}%">${t}:00</time>`).join("")}<i class="lv-now" title="Зараз" style="left:${Math.min(98, Math.max(2, ((new Date().getHours() + new Date().getMinutes() / 60 - 6) / 18) * 100))}%"></i>
      ${timed.slice(0, 6).map((t, i) => { const m = +t.at.slice(11, 13) + +t.at.slice(14, 16) / 60, x = Math.min(94, Math.max(6, ((m - 6) / 18) * 100)); return `<div class="lv-pin" style="left:${x}%;top:${yAt(x)}%;--up:${i % 2 ? 96 : 54}px"><b>${t.at.slice(11, 16)}</b><span>${esc(t.title)}</span></div>`; }).join("")}</div>
      <div class="lv-row">${todo.filter((t) => !t.at).slice(0, 3).map((t) => `<div class="lv-card">${esc(t.title)}</div>`).join("")}</div>`;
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
    el.innerHTML = `<header><h1>Ти вдома.<br>Вечір твій до 23:00.</h1><p>${next ? "Спершу справа з плану, далі як захочеш." : "На сьогодні нічого термінового."}</p></header>
      <div class="lv-arc"><svg viewBox="0 0 1000 340" preserveAspectRatio="none"><path d="M60 330C60 -60 940 -60 940 330" fill="none" stroke="var(--acc)" stroke-opacity=".55" stroke-width="2" stroke-dasharray="2 9" vector-effect="non-scaling-stroke"/></svg>
      ${list.map((c, i) => `<button class="lv-opt${i === 1 || list.length === 1 ? " mid" : ""} n${i}" data-i="${i}"><b>${esc(c.t)}</b><span>${esc(c.d)}</span></button>`).join("")}
      <img src="look/mascot.png" alt=""><time class="a">${now}</time><time class="b">23:00</time></div>
      <div class="lv-row"><button class="lv-btn p" data-pickone>Обери сам</button><button class="lv-btn" data-no>Не сьогодні</button></div>`;
    const run = async (c) => {
      close();
      if (c.id) { try { await api(`/scenarios/${c.id}/run`, { method: "POST", body: JSON.stringify({ text: "" }) }); say("Запущено: " + c.t); } catch (er) { say(er.message); } }
      else if (c.act === "chat") document.getElementById("ask").focus();
      else say("Почни з цього: " + c.t);
    };
    el.onclick = (e) => {
      const o = e.target.closest("[data-i]"); if (o) return run(list[+o.dataset.i]);
      if (e.target.closest("[data-no]")) return close();
      if (e.target.closest("[data-pickone]")) { const all = [...el.querySelectorAll(".lv-opt")], k = Math.floor(Math.random() * all.length); all.forEach((x, i) => x.classList.toggle("chosen", i === k)); setTimeout(() => run(list[k]), 800); }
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
    el.innerHTML = `<header><h1>${head}</h1><p>${list.length ? "Тисни на картку, щоб побачити, чим усе скінчилось." : "Щойно агент щось зробить на комп'ютері, це з'явиться тут."}</p></header>
      <div class="lv-detail"></div><div class="lv-tape">${list.map((r, i) => `<button data-i="${i}" class="${r.outcome === "ok" ? "" : "bad"}"><time>${hhmm(stamp(r.at))}</time><b>${esc(names(r.tool))}</b></button>`).join("")}</div>`;
    const show = (i) => {
      const r = list[i]; if (!r) return;
      el.querySelectorAll(".lv-tape button").forEach((b, k) => b.setAttribute("aria-pressed", k === i));
      const state = r.outcome === "ok" ? "Зроблено" : { "відмова": "Не дозволено", "помилка": "Помилка", "пауза": "Пауза", "зупинено": "Зупинено" }[r.outcome] || r.outcome;
      const note = r.outcome === "зупинено" ? "Ти натиснув «Стоп», тому цього не зроблено." : r.outcome === "пауза" ? "Агента було поставлено на паузу, тому цього не зроблено." : r.summary.replace(/^(OK|ПОМИЛКА|ВІДМОВА):?\s*/, "");
      el.querySelector(".lv-detail").innerHTML = `<small>${hhmm(stamp(r.at))} · ${state}</small><h2>${esc(names(r.tool))}</h2><p>${esc(note)}</p>${r.undo ? '<button class="lv-btn p" data-undo>Повернути, як було</button>' : ""}`;
      const u = el.querySelector("[data-undo]");
      if (u) u.onclick = async () => { u.disabled = true; try { await api("/agent/journal/undo/" + r.undo, { method: "POST" }); r.undo = null; u.textContent = "Повернуто"; say("Повернуто, як було"); } catch (er) { u.disabled = false; say(er.message); } };
      el.querySelector(`.lv-tape [data-i="${i}"]`).scrollIntoView({ inline: "center", block: "nearest" });
    };
    el.querySelector(".lv-tape").onclick = (e) => { const b = e.target.closest("[data-i]"); if (b) show(+b.dataset.i); };
    if (list.length) show(list.length - 1); else el.querySelector(".lv-detail").remove();
  }

  const VIEWS = { bubbles, morning, evening, feed };
  window.SkViews = { open, close };

  /* входи: кнопки вгорі Головної, Alt+Пробіл і прості фрази в полі */
  const bar = document.createElement("nav"); bar.className = "lv-entry";
  bar.innerHTML = [["feed", "Стрічка дня"], ["morning", "Брифінг"], ["evening", "Я вдома"], ["bubbles", "Програми"]].map(([k, n]) => `<button data-view="${k}">${n}</button>`).join("");
  document.body.appendChild(bar);
  bar.onclick = (e) => { const b = e.target.closest("[data-view]"); if (b) open(b.dataset.view); };
  addEventListener("keydown", (e) => { if (e.altKey && e.code === "Space") { e.preventDefault(); box && box.classList.contains("bubbles") ? close() : open("bubbles"); } });
  const PHRASE = [[/^(я )?вдома[.!]?$/i, "evening"], [/^(доброго ранку|ранок|брифінг)[.!]?$/i, "morning"], [/^(стрічка( дня)?|що ти зробив)[?.!]?$/i, "feed"]];
  const catchPhrase = (e) => {
    if (e.type === "keydown" && e.key !== "Enter") return;
    const a = document.getElementById("ask"), hit = PHRASE.find(([re]) => re.test(a.value.trim()));
    if (!hit) return;
    e.preventDefault(); e.stopImmediatePropagation(); a.value = ""; a.blur(); open(hit[1]);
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
    const back = NB.map((_, k) => k).filter((k) => k !== cur), show = back.slice(0, 5);
    el.innerHTML = `<div class="nt"><header class="nf-head"><h1>Нотатки</h1><p>Тягни за корінець, і картка вилазить зі стосу.</p></header><button class="nf-new">+&nbsp; Нова картка</button><div class="nt-stack">${show.map((k, i) => `<button class="nt-back" data-n="${k}" style="--d:${show.length - i};--x:${(i * 37) % 70}%"><span>${esc(NB[k].t)}</span></button>`).join("")}</div>
      <article class="nt-card" tabindex="0" aria-label="Відкрити «${esc(n.t)}»"><em>${esc(n.t)}</em><h3>${esc(lines[0] ? lines[0].replace(BOX, "$3") : "Тут ще порожньо")}</h3>
      <div class="nt-lines">${lines.slice(1, 7).map((l) => { const m = l.match(BOX); if (!m) return `<p>${esc(l)}</p>`; const on = /[xх]/i.test(m[1] || m[2] || ""); return `<label class="${on ? "on" : ""}"><input type="checkbox" data-line="${esc(l)}"${on ? " checked" : ""}${RICH.test(n.h || "") ? " disabled" : ""}><span>${esc(m[3])}</span></label>`; }).join("") || (lines[0] ? "" : "<p>Натисни на картку і пиши. Рядок, що починається з [ ], стане галочкою.</p>")}</div>
      <footer><button data-open>Відкрити</button>${lines.length ? '<button class="ai" data-ai>✦&nbsp; Напиши сценарій за цим</button>' : ""}</footer><figure class="nf-shot"><i></i><span>${esc(n.t)}</span></figure></article></div>`;
    el.onclick = (e) => {
      if (e.target.closest(".nf-new")) { const b = el.closest(".notesHost, body").querySelector("[data-addfolder]"); if (b) b.click(); return; }
      const tab = e.target.closest("[data-n]"); if (tab) { cur = +tab.dataset.n; return draw(el); }
      const box = e.target.closest("input[data-line]");
      if (box) {
        const all = String(n.x || "").split("\n"), i = all.indexOf(box.dataset.line);
        if (i >= 0) { const m = all[i].match(BOX); all[i] = (box.checked ? "[x] " : "[ ] ") + m[3]; n.x = all.join("\n"); n.h = all.map(esc).join("<br>"); saveNB(); draw(el); }
        return;
      }
      if (e.target.closest("label")) return;
      if (e.target.closest("[data-ai]")) { openApp("chat"); setTimeout(() => { const t = [...document.querySelectorAll(".sk-cmp textarea")].find((x) => x.offsetParent); if (t) { t.value = `Ось моя нотатка «${n.t}»:\n${n.x}\n\nНапиши сценарій за цим.`; t.dispatchEvent(new Event("input", { bubbles: true })); t.focus(); } }, 400); return; }
      if (e.target.closest(".nt-card")) openSheet(cur, el);
    };
    el.onkeydown = (e) => { if (e.key === "Enter" && e.target.classList.contains("nt-card")) openSheet(cur, el); };
  }
  mountRiffle = function (el) { el._gs = null; el._go = () => draw(el); draw(el); };
  const add = document.addEventListener.bind(document);
  add("click", (e) => { if (e.target.closest && e.target.closest("[data-addfolder]")) cur = NB.length - 1; }, true);
})();
