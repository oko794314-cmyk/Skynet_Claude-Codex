"use strict";
/* Команди: ланцюжок блоків, у кожному видно й можна змінити вміст. Праворуч чат: пишеш, що треба,
   і блоки з'являються один за одним. У прототипі чат розбирає прості фрази; у програмі це робитиме модель. */
(() => {
  const { $, $$, esc, uid, icon, app, APPS, S, save, modal, closeLayer, confirmBox, toast, pages } = SK;
  const T = {
    app: ["Відкрити програму", "apps", "#F0B486", "chrome"], url: ["Відкрити сайт", "globe", "#8EC6E8", "youtube.com"], volume: ["Гучність", "vol", "#BBA0DC", 40],
    wait: ["Зачекати", "clock", "#A69789", 3], say: ["Сказати", "say", "#9CC79A", "Готово, можна починати"], note: ["Записати в нотатки", "notes", "#E8C86A", "Почав роботу"],
  };
  const value = (b) => {
    const [, , , def] = T[b.k];
    if (b.k === "app") return `${app(b.v, "s")}<select data-v="${b.id}" aria-label="Програма">${Object.keys(APPS).map((a) => `<option value="${a}" ${a === b.v ? "selected" : ""}>${APPS[a][0]}</option>`).join("")}</select>`;
    if (b.k === "volume") return `<input type="range" min="0" max="100" value="${b.v}" data-v="${b.id}" aria-label="Гучність"><b style="width:42px">${b.v}%</b>`;
    if (b.k === "wait") return `<input type="number" min="1" max="600" value="${b.v}" data-v="${b.id}" aria-label="Секунди"><span class="mut">секунд</span>`;
    return `<input value="${esc(b.v)}" data-v="${b.id}" placeholder="${esc(def)}" maxlength="200" aria-label="${T[b.k][0]}">`;
  };
  const block = (b, fresh) => `<div class="blk ${fresh ? "new" : ""}" style="--c:${T[b.k][2]}" data-b="${b.id}"><span class="g" draggable="true" title="Перетягни, щоб переставити">${icon(T[b.k][1])}</span><b>${T[b.k][0]}</b><button class="ib" data-rm="${b.id}" aria-label="Прибрати блок">${icon("x")}</button><div class="v">${value(b)}</div></div>`;
  const nb = (k, v) => ({ id: uid(), k, v: v === undefined ? T[k][3] : v });
  const seed = () => [
    { id: uid(), name: "Гра", when: "час грати", steps: [nb("volume", 70), nb("app", "steam"), nb("wait", 2), nb("app", "discord")], log: [] },
    { id: uid(), name: "Робота", when: "час працювати", steps: [nb("app", "code"), nb("app", "telegram"), nb("volume", 20)], log: [] },
  ];
  /* проста збірка з тексту */
  const WORDS = { chrome: /chrome|хром|браузер/, code: /vs ?code|код\b|редактор/, blender: /blender|блендер/, cs2: /cs ?2|counter|контр/, discord: /discord|діскорд|дискорд/, telegram: /telegram|телеграм/, steam: /steam|стім/, figma: /figma|фігм/, excel: /excel|ексел/ };
  function parse(text) {
    const out = [], when = (text.match(/(?:коли (?:я )?(?:напишу|скажу)|по фразі)\s*[«"]?([^»",.]+)/i) || [])[1];
    text.replace(/(?:коли (?:я )?(?:напишу|скажу)|по фразі)\s*[«"]?[^»",.]+[»"]?/i, "").split(/,|\.(?:\s|$)|\bпотім\b|\bі\b|\bта\b/i).map((s) => s.trim()).filter(Boolean).forEach((part) => {
      const p = part.toLowerCase(), n = (p.match(/\d+/) || [])[0];
      const apps = Object.keys(WORDS).filter((k) => WORDS[k].test(p));
      const site = (p.match(/[a-z0-9-]+\.(?:com|ua|org|net|tv|io)\S*/) || [])[0];
      if (/гучн|звук|тихіше|гучніше/.test(p)) out.push(nb("volume", Math.min(100, +(n || (/тих/.test(p) ? 15 : 70)))));
      else if (/зачекай|почекай|пауз/.test(p)) out.push(nb("wait", Math.min(600, +(n || 3))));
      else if (/скажи|напиши мені/.test(p)) out.push(nb("say", part.replace(/^.*?(скажи|напиши мені)\s*/i, "") || undefined));
      else if (/запиши|нотат/.test(p)) out.push(nb("note", part.replace(/^.*?(запиши( в нотатки)?|нотатку)\s*/i, "") || undefined));
      else if (site) out.push(nb("url", site));
      else apps.forEach((a) => out.push(nb("app", a)));
    });
    return { steps: out, when: when && when.trim() };
  }
  let cur = null;
  pages.flow = { title: "Команди", icon: "flow", mount(el, ctx) {
    S.flows = S.flows || seed();
    el.classList.add("full");
    el.innerHTML = SK.head("Команди", "Одна фраза запускає кілька дій. Збери руками або напиши, що треба, праворуч.", `<button class="btn" data-run>${icon("play")}Спробувати</button>`) +
      `<div class="row wrap" data-tabs style="margin-bottom:12px"></div><div class="flow"><div class="canvas"><div class="chain"></div></div><aside class="card builder"><b>Збери мені команду</b><div class="log"></div><form class="row"><input class="grow" placeholder="Коли я напишу «кіно», відкрий…" aria-label="Опиши команду" maxlength="500"><button class="btn p" aria-label="Зібрати">${icon("send")}</button></form></aside></div>`;
    const f = () => S.flows.find((x) => x.id === cur) || S.flows[0];
    const tabs = () => { $("[data-tabs]", el).innerHTML = S.flows.map((x) => `<button class="chip" aria-pressed="${x === f()}" data-f="${x.id}">${esc(x.name)}</button>`).join("") + `<button class="chip" data-newf>+ Нова</button>${f() ? '<button class="chip" data-delf>Видалити цю</button>' : ""}`; };
    const chain = (fresh) => {
      const x = f(), box = $(".chain", el);
      if (!x) { box.innerHTML = '<div class="empty"><h2>Команд нема</h2><p class="mut">Натисни «+ Нова» або опиши її праворуч.</p></div>'; return; }
      cur = x.id;
      const join = (i) => `<div class="join"><button data-ins="${i}" aria-label="Додати блок сюди">${icon("plus")}</button></div>`;
      box.innerHTML = `<div class="blk" style="--c:var(--acc)"><span class="g">${icon("chat")}</span><b>Коли я напишу</b><span></span><div class="v"><input data-when value="${esc(x.when)}" placeholder="фраза запуску" maxlength="80" aria-label="Фраза запуску"></div></div>` + x.steps.map((b, i) => join(i) + block(b, fresh === b.id)).join("") + join(x.steps.length) + `<button class="btn" data-ins="${x.steps.length}">${icon("plus")}Додати блок</button>`;
    };
    const log = () => { const x = f(), l = $(".log", el); l.innerHTML = `<p>Напиши звичайними словами, наприклад: «коли я напишу кіно, гучність 60, відкрий youtube.com і скажи приємного перегляду».</p>` + ((x && x.log) || []).map((m) => `<p class="${m[0]}">${esc(m[1])}</p>`).join(""); l.scrollTop = 1e6; };
    const all = (fresh) => { tabs(); chain(fresh); log(); };
    all();
    const newFlow = (name, when) => { const x = { id: uid(), name, when, steps: [], log: [] }; S.flows.push(x); cur = x.id; save(); return x; };
    let building = false;
    $("form", el).onsubmit = (e) => {
      e.preventDefault(); const inp = e.target[0], text = inp.value.trim(); if (!text || building) return;
      const r = parse(text);
      let x = f(); if (!x || (r.when && r.when !== x.when)) x = newFlow(r.when ? r.when[0].toUpperCase() + r.when.slice(1) : "Нова команда", r.when || "");
      inp.value = ""; x.log.push(["u", text]);
      if (!r.steps.length) { x.log.push(["a", "Не впізнав жодної дії. Назви програму, сайт, гучність, паузу або що сказати."]); save(); return all(); }
      building = true; x.log.push(["a", "Збираю…"]); all();
      r.steps.forEach((b, i) => setTimeout(() => {
        x.steps.push(b); save(); if (ctx.alive() && f() === x) { chain(b.id); $(`[data-b="${b.id}"]`, el).scrollIntoView({ behavior: "smooth", block: "nearest" }); }
        if (i === r.steps.length - 1) { building = false; x.log[x.log.length - 1] = ["a", `Готово, зібрав ${r.steps.length === 1 ? "один крок" : "кроків: " + r.steps.length}. Перевір і натисни «Спробувати».`]; save(); if (ctx.alive()) log(); }
      }, 450 * (i + 1)));
    };
    function palette(at) {
      const m = modal(`<h3>Який блок додати?</h3><div class="picks">${Object.keys(T).map((k) => { const d = T[k]; return `<button class="blk" style="--c:${d[2]}" data-k="${k}"><span class="g">${icon(d[1])}</span><b>${d[0]}</b><small>${k === "app" ? "Chrome" : k === "volume" ? d[3] + "%" : k === "wait" ? d[3] + " с" : esc(d[3])}</small></button>`; }).join("")}</div>`);
      m.onclick = (e) => { const b = e.target.closest("[data-k]"); if (!b) return; const x = f(), n = nb(b.dataset.k); x.steps.splice(at, 0, n); save(); closeLayer(); chain(n.id); };
    }
    el.onclick = (e) => {
      const b = e.target.closest("button"); if (!b || b.type === "submit" && b.closest("form")) return;
      const d = b.dataset, x = f();
      if (d.f) { cur = d.f; all(); }
      else if ("newf" in d) { newFlow("Нова команда", ""); all(); $("[data-when]", el).focus(); }
      else if ("delf" in d && x) confirmBox(`Видалити «${x.name}»?`, "Команду не вдасться повернути.", "Видалити", () => { S.flows = S.flows.filter((y) => y !== x); save(); all(); });
      else if (d.ins !== undefined && x) palette(+d.ins);
      else if (d.rm) { x.steps = x.steps.filter((s) => s.id !== d.rm); save(); chain(); }
      else if ("run" in d) {
        if (!x || !x.steps.length) return toast("Спершу додай хоч один блок");
        b.disabled = true;
        x.steps.forEach((s, i) => ctx.later(600 * i, () => { $$(".blk.run", el).forEach((n) => n.classList.remove("run")); const n = $(`[data-b="${s.id}"]`, el); if (n) { n.classList.add("run"); n.scrollIntoView({ behavior: "smooth", block: "nearest" }); } }));
        ctx.later(600 * x.steps.length, () => { $$(".blk.run", el).forEach((n) => n.classList.remove("run")); b.disabled = false; toast("Показав по кроках. У прототипі нічого не запускається."); });
      }
    };
    el.oninput = (e) => {
      const x = f(); if (!x) return;
      if (e.target.matches("[data-when]")) { x.when = e.target.value; x.name = x.when ? x.when[0].toUpperCase() + x.when.slice(1) : "Нова команда"; save(); return tabs(); }
      const s = x.steps.find((s) => s.id === e.target.dataset.v); if (!s) return;
      s.v = e.target.value; save();
      if (s.k === "volume") e.target.nextElementSibling.textContent = s.v + "%";
      if (s.k === "app") e.target.previousElementSibling.outerHTML = app(s.v, "s");
    };
    let from = null;
    const canvas = $(".canvas", el);
    canvas.ondragstart = (e) => { const g = e.target.closest && e.target.closest(".g[draggable]"); if (!g) return e.preventDefault(); const n = g.closest("[data-b]"); from = n.dataset.b; e.dataTransfer.setData("text/sk", from); e.dataTransfer.setDragImage(n, 20, 20); n.classList.add("drag"); };
    canvas.ondragover = (e) => { const n = e.target.closest("[data-b]"); if (!from) return; e.preventDefault(); $$(".blk[data-b]", el).forEach((x) => x.classList.toggle("over", x === n && n.dataset.b !== from)); };
    canvas.ondrop = (e) => { const n = e.target.closest("[data-b]"); if (!from) return; e.preventDefault(); e.stopPropagation(); if (n) { const s = f().steps, a = s.findIndex((x) => x.id === from), b = s.findIndex((x) => x.id === n.dataset.b); s.splice(b, 0, ...s.splice(a, 1)); save(); } from = null; chain(); };
    canvas.ondragend = () => { from = null; $$(".blk", el).forEach((x) => x.classList.remove("drag", "over")); };
  } };
})();
