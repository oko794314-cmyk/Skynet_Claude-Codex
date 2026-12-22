"use strict";
/* Що агент про тебе знає: звичайні файлики по темах. Кожен можна прочитати, виправити або забути. */
(() => {
  const { $, esc, uid, icon, S, save, modal, closeLayer, toast, pages } = SK;
  const TOPICS = ["Усе", "Про тебе", "Звички", "Ігри", "Проєкти"];
  let topic = "Усе";
  pages.memory = { title: "Що я про тебе знаю", icon: "memory", mount(el) {
    S.memory = S.memory || [["Про тебе", "Мова", "Пишеш українською. Відповідати коротко й просто."], ["Звички", "Вечори", "Після 19:00 тихіший звук і тепліший екран."], ["Ігри", "Улюблена гра", "Найчастіше запускаєш Counter-Strike 2."], ["Проєкти", "SkyNet", "Робиш свого агента. Зараз на черзі дизайн."], ["Звички", "Мінімалізм", "Любиш просто, але не пусто."]].map(([k, t, x]) => ({ id: uid(), k, t, x, d: "приклад" }));
    el.innerHTML = SK.head("Що я про тебе знаю", "Це все, що агент пам'ятає. Відкрий файлик, щоб виправити чи забути.", `<button class="btn" data-add>${icon("plus")}Додати</button>`) + `<div class="row wrap" data-topics style="margin-bottom:18px"></div><div class="files"></div>`;
    const draw = () => {
      $("[data-topics]", el).innerHTML = TOPICS.map((t) => `<button class="chip" data-t="${t}" aria-pressed="${t === topic}">${t}</button>`).join("");
      $(".files", el).innerHTML = S.memory.filter((m) => topic === "Усе" || m.k === topic).map((m) => `<button class="file" data-m="${m.id}"><b class="ell">${esc(m.t)}</b><p>${esc(m.x)}</p><small>${m.k} · ${m.d}</small></button>`).join("") || '<p class="mut">Тут порожньо.</p>';
    };
    function edit(m) {
      const fresh = !m; m = m || { id: uid(), k: topic === "Усе" ? "Про тебе" : topic, t: "", x: "", d: "щойно" };
      const box = modal(`<h3>${fresh ? "Новий файлик" : "Файлик"}</h3><div style="display:grid;gap:10px;margin-top:10px"><input data-t value="${esc(m.t)}" placeholder="Назва" maxlength="40" aria-label="Назва"><textarea data-x rows="5" placeholder="Що мені пам'ятати" maxlength="600" aria-label="Текст">${esc(m.x)}</textarea><select data-k aria-label="Тема">${TOPICS.slice(1).map((t) => `<option ${t === m.k ? "selected" : ""}>${t}</option>`).join("")}</select><div class="row">${fresh ? "" : '<button class="btn bad" data-forget>Забути</button>'}<span class="grow"></span><button class="btn" data-no>Скасувати</button><button class="btn p" data-ok>Зберегти</button></div></div>`);
      box.onclick = (e) => {
        if (e.target.closest("[data-no]")) closeLayer();
        else if (e.target.closest("[data-ok]")) { const t = $("[data-t]", box).value.trim(), x = $("[data-x]", box).value.trim(); if (!t || !x) return toast("Заповни назву й текст"); Object.assign(m, { t, x, k: $("[data-k]", box).value }); if (fresh) S.memory.unshift(m); save(); closeLayer(); draw(); }
        else if (e.target.closest("[data-forget]")) { const at = S.memory.indexOf(m); S.memory.splice(at, 1); save(); closeLayer(); draw(); toast("Забув", "Повернути", () => { S.memory.splice(at, 0, m); save(); if (el.isConnected) draw(); }); }
      };
      $("[data-t]", box).focus();
    }
    el.onclick = (e) => {
      if (e.target.closest("[data-add]")) return edit();
      const t = e.target.closest("[data-t]"); if (t) { topic = t.dataset.t; return draw(); }
      const m = e.target.closest("[data-m]"); if (m) edit(S.memory.find((x) => x.id === m.dataset.m));
    };
    draw();
  } };
})();
