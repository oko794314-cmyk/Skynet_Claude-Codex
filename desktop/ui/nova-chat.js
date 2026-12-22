/* Чат Nova: замість порожнього екрана Іскрик, колоди готових прохань і недавні розмови; у шапці він показує, що агент працює.
   Стару розмітку чату не чіпаємо: лише наповнюємо .welc і міняємо значок у шапці. */
(() => {
  "use strict";
  if (!window.NvMascot) return;
  const M = window.NvMascot, esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const DECKS = [
    ["pc", "Комп'ютер", "#f0a574", [["Увімкни музику", "Увімкни на YouTube спокійну музику для роботи"], ["Ігровий режим", "Увімкни ігровий режим: закрий зайве й зроби гучність 60%"], ["Прибери на столі", "Покажи, що лежить на робочому столі, і запропонуй, як розкласти по теках"], ["Зроби тихіше", "Зроби гучність 25% і приглуши яскравість"], ["Що гальмує?", "Перевір, що зараз найбільше навантажує комп'ютер"], ["Постав таймер", "Нагадай мені через 25 хвилин зробити перерву"]]],
    ["find", "Знайти", "#86aee8", [["Кафе поруч", "Знайди 5 затишних кафе в моєму місті з адресами, оцінками та посиланнями"], ["Новини дня", "Які головні новини сьогодні? Коротко, з джерелами"], ["Порівняй ціни", "Порівняй ціни на механічні клавіатури до 3000 грн"], ["Що подивитись", "Порадь фільм на вечір і дай посилання на трейлер"], ["Погода на тиждень", "Яка погода на тиждень і коли краще гуляти?"], ["Поясни просто", "Поясни простими словами, як працюють чорні діри"]]],
    ["write", "Написати", "#c29be8", [["Лист", "Допоможи написати ввічливий лист із проханням перенести зустріч"], ["План дня", "Склади мені план на сьогодні з трьох головних справ"], ["Нотатка", "Запиши в нотатки ідею: "], ["Презентація", "Зроби презентацію на 6 слайдів про мій проєкт: "], ["Таблиця витрат", "Створи таблицю для обліку витрат на місяць"], ["Переклади", "Переклади англійською: "]]],
    ["fun", "Відпочити", "#8fd1a8", [["Загадка", "Загадай мені хитру загадку і не кажи відповідь одразу"], ["Фільм на YouTube", "Увімкни на YouTube цікавий науковий фільм"], ["Вікторина", "Проведи зі мною вікторину з 5 питань про космос"], ["Історія", "Розкажи коротку історію на ніч"], ["Випадковий факт", "Розкажи факт, якого я точно не знаю"], ["Дихання", "Проведи зі мною хвилину спокійного дихання"]]],
  ];
  let deck = 0, offset = 0;
  const hello = () => { const h = new Date().getHours(), n = (window.ST && (window.ST.userName || window.ST.name)) || ""; const g = h < 5 ? "Не спиться" : h < 12 ? "Доброго ранку" : h < 18 ? "Добрий день" : h < 23 ? "Добрий вечір" : "Доброї ночі"; return n ? `${g}, ${esc(n)}` : g; };
  const cards = () => { const [, , col, list] = DECKS[deck]; return [0, 1, 2].map((i) => { const [t, q] = list[(offset + i) % list.length]; return `<button class="nc-card" style="--c:${col};--i:${i}" data-ncq="${esc(q)}"><b>${esc(t)}</b><span>${esc(q)}</span><i>${/: $/.test(q) ? "дописати" : "запустити"}</i></button>`; }).join(""); };
  // привітання й підказки підбираються під людину: час доби, справи на сьогодні, погода, про що писали востаннє
  const txt = (id) => { const e = document.getElementById(id); return e ? e.textContent.trim() : ""; };
  const todo = () => { try { return window.SkTasks.today().filter((t) => !t.done); } catch (_) { return []; } };
  function line() {
    const h = new Date().getHours(), day = new Date().getDay(), left = todo(), wx = txt("wxT"), parts = [];
    if (h < 5) parts.push("Пізно вже. Я поруч, якщо щось горить."); else if (h < 12) parts.push(day === 1 ? "Новий тиждень, почнімо легко." : "Свіжий день, з чого почнемо?"); else if (h < 18) parts.push("Я на зв'язку. Що зробити?"); else if (h < 23) parts.push(day === 5 ? "П'ятничний вечір. Що вмикаємо?" : "Вечір. Доробимо чи відпочинемо?"); else parts.push("Час потроху сповільнюватись.");
    if (left.length) parts.push(`На сьогодні ще ${left.length === 1 ? "одна справа" : left.length < 5 ? left.length + " справи" : left.length + " справ"}.`);
    if (/\d/.test(wx)) parts.push(`Надворі ${wx}${txt("wxD") ? ", " + txt("wxD").toLowerCase() : ""}.`);
    return parts.join(" ");
  }
  function tips() {
    const h = new Date().getHours(), out = [], left = todo();
    if (left[0]) out.push(["📌", left[0].time ? `${left[0].time} ${left[0].text}` : left[0].text, `Допоможи мені зі справою «${left[0].text}»: з чого почати?`]);
    else out.push(["🗓", "Сплануймо день", "Спитай мене про головне на сьогодні й склади план"]);
    if (h >= 5 && h < 12) out.push(["☕", "Ранкове зведення", "Зроби ранкове зведення: погода, мої справи й три головні новини"]);
    else if (h >= 18 && h < 23) out.push(["🌙", "Підсумуй мій день", "Підсумуй, що я сьогодні зробив, і що перенести на завтра"]);
    else if (h >= 23 || h < 5) out.push(["😴", "Будильник і тиша", "Постав нагадування на 8:00 і зроби гучність 15%"]);
    else out.push(["🧘", "Коротка перерва", "Нагадай мені через 10 хвилин повернутись до роботи й увімкни спокійну музику"]);
    try { const last = chatList().filter((c) => (c.msgs || []).length && c.t).sort((a, b) => b.at - a.at)[0]; if (last) out.push(["↩", "Ще про «" + last.t.slice(0, 26) + "»", `Повернімось до теми «${last.t}». Що ще варто знати?`]); } catch (_) {}
    out.push(["💡", "Що ти вмієш?", "Коротко покажи на прикладах, що ти можеш зробити на моєму комп'ютері"]);
    return `<div class="nc-tips"><small>Для тебе зараз</small>${out.slice(0, 4).map(([i, t, q], n) => `<button style="--i:${n}" data-ncq="${esc(q)}"><span>${esc(t)}</span></button>`).join("")}</div>`;
  }
  function recent() {
    let list = []; try { list = chatList().filter((c) => (c.msgs || []).length).sort((a, b) => b.at - a.at).slice(0, 3); } catch (_) {}
    return list.length ? `<div class="nc-recent"><small>Продовжити</small>${list.map((c) => `<button data-ncopen="${esc(c.id)}">${esc(c.t || "Чат")}</button>`).join("")}</div>` : "";
  }
  function fill(w) {
    w.dataset.nc = "1"; w.classList.add("nc");
    w.innerHTML = `<div class="nc-hero"><i class="nc-orb" aria-hidden="true"></i><div class="nc-say"><h3>${hello()}</h3><p>${esc(line())}</p></div></div>
      ${tips()}
      <div class="nc-tabs" style="--at:${deck}"><i></i>${DECKS.map(([, n], i) => `<button data-ncdeck="${i}" class="${i === deck ? "on" : ""}">${n}</button>`).join("")}<button class="nc-dice" data-ncdice title="Інші ідеї"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="9" cy="9" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="15" cy="15" r="1.2"/></svg></button></div>
      <div class="nc-cards">${cards()}</div>${recent()}`;
  }
  const redeal = (w) => { w.querySelector(".nc-cards").innerHTML = cards(); };

  addEventListener("click", (e) => {
    const w = e.target.closest(".welc.nc"), open = e.target.closest("[data-ncopen]");
    if (!w) return;
    const host = w.closest("[data-body]"), tid = host && host.dataset.tid;
    let b;
    if (open) { try { openChatIn(tid, open.dataset.ncopen); } catch (_) {} }
    else if ((b = e.target.closest("[data-ncdeck]"))) { deck = +b.dataset.ncdeck; offset = 0; w.querySelector(".nc-tabs").style.setProperty("--at", deck); w.querySelectorAll("[data-ncdeck]").forEach((x) => x.classList.toggle("on", x === b)); redeal(w); }
    else if ((b = e.target.closest("[data-ncdice]"))) { offset = (offset + 3) % DECKS[deck][3].length; b.classList.remove("spin"); void b.offsetWidth; b.classList.add("spin"); redeal(w); }
    else if (e.target.closest("[data-ncpet]")) { const m = w.querySelector(".msc"); M.set(m, "happy"); setTimeout(() => M.set(m, "idle"), 1500); }
    else if ((b = e.target.closest("[data-ncq]"))) {
      const q = b.dataset.ncq, inp = host && host.querySelector("[data-chat]");
      if (/: $/.test(q)) { if (inp) { inp.value = q; inp.focus(); inp.dispatchEvent(new Event("input", { bubbles: true })); } }
      else { try { sendChat(tid, q); } catch (_) { if (inp) { inp.value = q; inp.focus(); } } }
    }
  }, true); // у фазі перехоплення: вікно чату зупиняє спливання кліків
  addEventListener("pointermove", (e) => {
    const m = document.querySelector(".welc.nc .nc-pal"); if (!m || !m.offsetParent) return;
    const r = m.getBoundingClientRect(); M.look(m.firstElementChild, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
  }, { passive: true });

  function scan() {
    document.querySelectorAll(".chat-v7 .welc:not([data-nc])").forEach(fill);
    document.querySelectorAll(".chat-v7 .chead > svg.av").forEach((av) => { const s = document.createElement("span"); s.className = "nc-av"; s.innerHTML = M.svg({ size: 40, state: window.SkBackend && window.SkBackend.run ? "walk" : "idle" }); av.replaceWith(s); });
  }
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; queueMicrotask(() => { queued = false; scan(); }); }).observe(document.body, { childList: true, subtree: true });
  addEventListener("sk-run", () => { const busy = !!(window.SkBackend && window.SkBackend.run); document.querySelectorAll(".nc-av .msc").forEach((m) => M.set(m, busy ? "walk" : "happy")); if (!busy) setTimeout(() => document.querySelectorAll(".nc-av .msc").forEach((m) => M.set(m, "idle")), 1400); });
  scan();

  const css = document.createElement("style");
  css.textContent = `
.chat-v7 .msgs .welc.nc{max-width:720px!important;width:100%;margin:auto!important;text-align:left;position:relative;z-index:2;pointer-events:auto!important}.welc.nc *{pointer-events:auto}.welc.nc .msc{pointer-events:none}
.nc-hero{display:flex;align-items:center;gap:16px;margin-bottom:18px}.nc-pal{border:0;background:none;padding:0;cursor:pointer;flex:none}
.nc-say{position:relative;padding:14px 20px;border-radius:22px 22px 22px 6px;background:color-mix(in srgb,var(--ink) 6%,transparent);animation:nc-pop .5s cubic-bezier(.3,1.6,.5,1) both}
.chat-v7 .welc.nc .nc-say *{text-align:left}.chat-v7 .welc.nc .nc-say h3{margin:0;font-size:26px;font-weight:700;letter-spacing:-.02em}.chat-v7 .welc.nc .nc-say p{margin:4px 0 0;color:var(--mut)}
.nc-tabs{position:relative;display:grid;grid-template-columns:repeat(4,1fr) 44px;gap:0;padding:4px;border-radius:16px;background:color-mix(in srgb,var(--ink) 5%,transparent);margin-bottom:12px}
.nc-tabs>i{position:absolute;top:4px;bottom:4px;left:4px;width:calc((100% - 52px)/4);border-radius:12px;background:var(--acc);transform:translateX(calc(var(--at)*100%));transition:transform .45s cubic-bezier(.3,1.35,.4,1)}
.nc-tabs button{position:relative;border:0!important;background:none!important;color:var(--mut)!important;font:inherit;font-size:13.5px;padding:8px 4px!important;cursor:pointer;transition:color .25s}.nc-tabs button.on{color:#23160d!important;font-weight:600}
.nc-dice svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7;vertical-align:middle}.nc-dice circle{fill:currentColor;stroke:none}.nc-dice.spin svg{animation:nc-spin .5s cubic-bezier(.3,1.5,.5,1)}
.nc-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.nc-card{display:flex;flex-direction:column;align-items:flex-start;gap:8px;min-height:148px;text-align:left;border:0!important;border-radius:22px!important;padding:16px!important;cursor:pointer;font:inherit;color:var(--ink)!important;background:linear-gradient(160deg,color-mix(in srgb,var(--c) 26%,transparent),color-mix(in srgb,var(--c) 7%,transparent))!important;animation:nc-deal .45s cubic-bezier(.3,1.4,.5,1) calc(var(--i)*70ms) both;transition:translate .3s cubic-bezier(.3,1.7,.5,1),rotate .3s cubic-bezier(.3,1.7,.5,1)}
.nc-card:hover{translate:0 -6px;rotate:calc((var(--i) - 1)*1.6deg)}.nc-card:active{scale:.96}
.nc-card b{font-size:15px}.nc-card span{font-size:12.5px;line-height:1.4;color:var(--mut);flex:1;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.nc-card i{font-style:normal;font-size:12px;font-weight:600;color:var(--c)}
.nc-recent{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:18px}.nc-recent small{color:var(--mut);margin-right:2px}
.nc-recent button{border:0!important;border-radius:999px!important;padding:7px 13px!important;background:color-mix(in srgb,var(--ink) 6%,transparent)!important;color:var(--ink)!important;font:inherit;font-size:13px;cursor:pointer;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nc-av{display:block;width:40px;height:40px;flex:none}
.nc-orb{width:64px;height:64px;flex:none;border-radius:50%;background:radial-gradient(circle at 32% 28%,#fff 0,color-mix(in srgb,var(--acc) 90%,#fff) 14%,color-mix(in srgb,var(--acc) 55%,#1b1b22) 55%,#14141a 100%);box-shadow:0 0 44px -6px color-mix(in srgb,var(--acc) 55%,transparent),inset 0 -8px 18px #0008}body.nv .msgs .nc-tips button{border-style:solid!important;border-color:var(--line)!important;background:rgba(255,255,255,.05)!important}body.nv .msgs .nc-say{background:none!important;box-shadow:none!important}.nc-tips{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 16px}html body .msgs.msgs.msgs:has(>.welc.nc){justify-content:flex-start!important;overflow-y:auto!important}html body .msgs.msgs.msgs>.welc.welc.nc{position:static!important;transform:none!important;flex:none;margin:auto!important;max-width:100%;padding-bottom:84px!important;animation:none}.nc-tips{flex:none}.nc-tips small{width:100%;text-align:left!important;color:var(--mut);font-size:12px}
.nc-tips button{display:flex;align-items:center;gap:8px;border:1px dashed color-mix(in srgb,var(--acc) 55%,transparent)!important;border-radius:14px!important;padding:8px 13px!important;background:color-mix(in srgb,var(--acc) 9%,transparent)!important;color:var(--ink)!important;font:inherit;font-size:13px;cursor:pointer;max-width:100%;animation:nc-deal .45s cubic-bezier(.3,1.4,.5,1) calc(var(--i)*60ms) both;transition:translate .25s cubic-bezier(.3,1.7,.5,1),background .2s}
.nc-tips button:hover{translate:0 -3px;background:color-mix(in srgb,var(--acc) 20%,transparent)!important}.nc-tips i{font-style:normal;font-size:15px}.nc-tips span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:240px}
.chat-v7 .msgs:has(>.welc.nc){background:radial-gradient(60% 40% at 85% 0,color-mix(in srgb,var(--acc) 16%,transparent),transparent),radial-gradient(50% 40% at 0 100%,color-mix(in srgb,#86aee8 12%,transparent),transparent)}
@keyframes nc-deal{from{opacity:0;transform:translateY(22px) rotate(5deg) scale(.9)}}@keyframes nc-pop{from{opacity:0;transform:scale(.8)}}@keyframes nc-spin{to{transform:rotate(360deg)}}
@media(max-width:1100px){.nc-cards{grid-template-columns:1fr}.nc-card{min-height:0}}
@media(prefers-reduced-motion:reduce){.nc-card,.nc-say{animation:none}}`;
  document.head.append(css);
})();
