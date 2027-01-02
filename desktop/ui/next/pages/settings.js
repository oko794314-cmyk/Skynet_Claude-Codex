"use strict";
(() => {
  const { $, $$, esc, icon, S, save, go, modal, closeLayer, confirmBox, toast, look, pages, head } = SK;
  let tab = "look";
  const sw = (k, label, sub) => `<div class="opt"><div class="grow"><b>${label}</b><div class="mut sm">${sub}</div></div><button class="sw" role="switch" aria-checked="${!!S[k]}" data-sw="${k}" aria-label="${label}"></button></div>`;
  const TABS = {
    look: ["Вигляд", () => `<div class="opt"><div class="grow"><b>Колір</b><div class="mut sm">Кнопки й виділення</div></div>${["#F0B486", "#EBD37A", "#9CD49A", "#8EC6E8", "#E99BC0"].map((c) => `<button data-c="${c}" aria-label="Колір ${c}" aria-pressed="${c === S.accent}" style="width:28px;height:28px;border-radius:50%;background:${c};box-shadow:${c === S.accent ? "0 0 0 2px var(--bg),0 0 0 4px " + c : "none"}"></button>`).join("")}</div>${sw("calm", "Менше руху", "Вимикає анімації")}${sw("side", "Вузька бокова панель", "Лише значки")}`],
    agent: ["Агент", () => `<div class="opt"><div class="grow"><b>Самостійність</b><div class="mut sm">${["Перед кожною дією питає тебе.", "Просте робить сам, ризиковане питає.", "Майже все робить сам. Оплату й видалення все одно питає."][S.autonomy]}</div></div><div class="seg">${["Питати", "Розумно", "Довіряю"].map((n, i) => `<button data-au="${i}" aria-pressed="${S.autonomy === i}">${n}</button>`).join("")}</div></div>`],
    help: ["Допомога", () => `<div class="opt"><div class="grow"><b>Туторіал</b><div class="mut sm">Маскот покаже, де що. Більше ніде він не з'являється.</div></div><button class="btn" data-tour>Пройти</button></div><div class="opt"><div class="grow"><b>Скинути прототип</b><div class="mut sm">Поверне приклади. Справжні дані Skynet не чіпає.</div></div><button class="btn bad" data-reset>Скинути</button></div>`],
  };
  pages.set = { title: "Налаштування", icon: "set", mount(el) {
    el.innerHTML = head("Налаштування", "Лише те, що справді змінюють.") + `<div class="set"><nav></nav><div class="card" data-pane></div></div>`;
    const draw = () => { $("nav", el).innerHTML = Object.entries(TABS).map(([k, t]) => `<button data-tab="${k}" ${k === tab ? 'aria-current="page"' : ""}>${t[0]}</button>`).join(""); $("[data-pane]", el).innerHTML = TABS[tab][1](); };
    el.onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
      if (d.tab) tab = d.tab;
      else if (d.sw) { S[d.sw] = !S[d.sw]; save(); look(); if (d.sw === "side") $("#side").classList.toggle("min", S.side); }
      else if (d.c) { S.accent = d.c; save(); look(); }
      else if (d.au) { S.autonomy = +d.au; save(); }
      else if ("tour" in d) return window.SKTour();
      else if ("reset" in d) return confirmBox("Скинути прототип?", "Нотатки, чати й команди прототипу зникнуть.", "Скинути", SK.reset);
      draw();
    };
    draw();
  } };

  /* пропуск: спереду хто ти, ззаду тариф і пристрої (ліміт 3, видалення з підтвердженням) */
  let devices = [["Ноутбук", "цей пристрій"], ["Стаціонарний ПК", "був учора"], ["Телефон", "3 дні тому"]];
  pages.me = { title: "Акаунт", icon: "memory", mount(el) {
    el.innerHTML = head("Акаунт", "Твій пропуск і пристрої. Дані тут приклад, вхід і оплата ще не підключені.") + `<div class="row wrap" style="align-items:flex-start;gap:26px"><div class="pass"><div class="in"><div class="face"><div class="ban"></div><span class="ava">Т</span><h2>Твоє ім'я</h2><p class="mut">пропуск у SkyNet</p><button class="btn" data-flip style="margin:auto 0 20px">Перевернути</button></div>
      <div class="face b"><b>Тариф</b><p>Пробний, приклад</p><p class="mut sm">Скільки коштуватиме й до коли, вирішиш пізніше.</p><b style="margin-top:8px">Пристрої</b><p data-n class="mut"></p><button class="btn" data-flip style="margin-top:auto">Назад</button></div></div></div>
      <article class="card grow" style="min-width:300px;max-width:560px"><div class="row"><b class="grow" data-title></b><button class="btn" data-adddev>${icon("plus")}Додати пристрій</button></div><div data-dev></div></article></div>`;
    const draw = () => { $("[data-title]", el).textContent = `Пристрої: ${devices.length} з 3`; $("[data-n]", el).textContent = devices.map((d) => d[0]).join(", ") || "нема"; $("[data-dev]", el).innerHTML = devices.map((d, i) => `<div class="opt"><div class="grow"><b>${d[0]}</b><div class="mut sm">${d[1]}</div></div>${i || d[1] !== "цей пристрій" ? `<button class="btn bad" data-rm="${i}">Видалити</button>` : ""}</div>`).join(""); };
    el.onclick = (e) => {
      if (e.target.closest("[data-flip]")) return $(".pass", el).classList.toggle("back");
      const r = e.target.closest("[data-rm]"); if (r) { const d = devices[+r.dataset.rm]; return confirmBox(`Видалити «${d[0]}»?`, "Пристрій вийде з акаунта.", "Видалити", () => { devices = devices.filter((x) => x !== d); draw(); }); }
      if (e.target.closest("[data-adddev]")) { if (devices.length >= 3) return toast("Ліміт 3 пристрої. Спершу видали зайвий."); const m = modal('<h3>Новий пристрій</h3><p class="mut">Тут буде одноразовий QR-код і код підтвердження (Skynet Defense).</p><button class="btn p" style="margin-top:14px">Зрозуміло</button>'); m.querySelector("button").onclick = closeLayer; }
    };
    draw();
  } };

  /* туторіал: єдине місце, де є маскот */
  window.SKTour = () => {
    const steps = [["home", "Головна", "Тут годинник, програми й віджети. Віджет додається кнопкою, прибирається хрестиком."], ["chat", "Чат", "Пиши, що зробити. Перед дією я спитаю дозволу."], ["flow", "Команди", "Опиши команду словами, і я складу її з блоків."], ["memory", "Пам'ять", "Усе, що я про тебе знаю, лежить файликами. Будь-який можна забути."]];
    let i = 0;
    const end = () => { $("#layer").replaceChildren(); S.tour = true; save(); };
    const show = () => {
      const [id, title, text] = steps[i]; go(id);
      const r = $(`#side [data-go="${id}"]`).getBoundingClientRect(), box = document.createElement("div");
      box.className = "tour"; box.setAttribute("role", "dialog");
      box.style.left = r.right + 18 + "px"; box.style.top = Math.max(12, Math.min(innerHeight - 220, r.top - 20)) + "px";
      box.innerHTML = `<img src="${window.SK_MASCOT || "../look/mascot.png"}" alt=""><div><b>${title}</b><p class="mut">${text}</p><div class="row" style="margin-top:12px"><button class="btn p" data-next>${i === steps.length - 1 ? "Готово" : "Далі"}</button><button class="btn" data-skip>Пропустити</button></div><p class="mut sm" style="margin-top:8px">${i + 1} з ${steps.length}</p></div>`;
      $("#layer").replaceChildren(box);
      box.querySelector("[data-next]").onclick = () => { if (++i < steps.length) show(); else end(); };
      box.querySelector("[data-skip]").onclick = end;
    };
    show();
  };
  addEventListener("keydown", (e) => { if (e.key === "Escape" && document.querySelector(".tour") === null) return; if (e.key === "Escape") { S.tour = true; save(); } }, true);

  /* перетягнув файл у вікно: показую, що з ним можна зробити */
  let shade = null;
  const hide = () => { if (shade) { shade.remove(); shade = null; } };
  addEventListener("dragover", (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { e.preventDefault(); if (!shade) { shade = document.createElement("div"); shade.className = "drop"; shade.innerHTML = '<h2>Відпусти файл тут</h2>'; document.body.append(shade); } } });
  addEventListener("dragleave", (e) => { if (shade && !e.relatedTarget) hide(); });
  addEventListener("drop", (e) => {
    const f = e.dataTransfer && e.dataTransfer.files[0]; if (!f) return hide();
    e.preventDefault(); hide();
    const m = modal(`<h3 class="ell">${esc(f.name)}</h3><p class="mut">Що з ним зробити?</p><div style="display:grid;gap:8px;margin-top:12px">${["Переказати коротко", "Перекласти українською", "Витягнути таблиці", "Спитати своє"].map((a) => `<button class="btn" data-a="${a}">${a}</button>`).join("")}</div>`);
    m.onclick = (ev) => { const b = ev.target.closest("[data-a]"); if (b) { closeLayer(); go("chat", `${b.dataset.a}: ${f.name}`); } };
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
})();
