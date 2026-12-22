/* Аркуш «Сьогодні»: задачі (ті самі, що бачить агент), історія того, що робив агент і ти, та режим День / Вечір / Авто. */
(() => {
  "use strict";
  const side = document.getElementById("side");
  if (!side || typeof ST === "undefined" || document.documentElement.classList.contains("solo")) return;
  const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const api = (p, o) => (window.SkBackend && window.SkBackend.api ? window.SkBackend.api(p, o) : Promise.reject(new Error("нема ядра")));
  const DEMO = ["Пошта і плани", "Дзвінок команді", "Обід", "Тренування", "Перерва від екрана"];
  const DK = "skynet.design.daily-tasks";
  const local = () => { try { const v = JSON.parse(localStorage.getItem(DK) || "[]"); return Array.isArray(v) ? v : []; } catch (_) { return []; } };
  const setLocal = (v) => { try { localStorage.setItem(DK, JSON.stringify(v)); } catch (_) {} dispatchEvent(new Event("sk-daily")); };

  const box = document.createElement("div"); box.className = "nt";
  box.innerHTML = `<div class="nt-mode" role="group" aria-label="Режим"><i></i><button type="button" data-m="day">День</button><button type="button" data-m="eve">Вечір</button><button type="button" data-m="auto">Авто</button></div>
    <div class="nt-h"><b>Справи</b><span class="nt-count"></span></div><div class="nt-bar"><i></i></div><ul class="nt-list"></ul>
    <input class="nt-in" placeholder="18:00 подзвонити, Enter" aria-label="Нова справа">
    <div class="nt-h"><b>Що робилось</b><button type="button" class="nt-all">все</button></div><ul class="nt-log"></ul>`;
  side.querySelector(".side-h").after(box);

  /* ---------- режим ---------- */
  const mode = () => (ST.evening ? "eve" : ST.eveAuto ? "auto" : "day");
  function setMode(m) {
    ST.evening = m === "eve"; ST.eveAuto = m === "auto";
    try { save(); paint(); renderSide(); logCmd(m === "eve" ? "Увімкнув вечір" : m === "day" ? "Увімкнув день" : "Режим за часом"); } catch (_) {}
    paintMode();
  }
  const veil = document.createElement("div"); veil.id = "nvEve"; document.body.append(veil);
  function paintMode() {
    const m = mode(), eff = typeof eveEff === "function" ? eveEff() : ST.evening;
    box.querySelector(".nt-mode").style.setProperty("--at", ["day", "eve", "auto"].indexOf(m));
    box.querySelectorAll("[data-m]").forEach((b) => b.classList.toggle("on", b.dataset.m === m));
    veil.classList.toggle("on", !!eff);
    const moon = document.getElementById("moon"), label = document.getElementById("mlabel");
    if (moon) { moon.classList.toggle("on", !!eff); moon.setAttribute("aria-pressed", !!eff); }
    if (label) label.textContent = eff ? "Вечірній режим: тепле приглушене світло" : "Звичайний режим";
    document.body.classList.toggle("evening", !!eff);
  }
  const oldMoon = document.getElementById("moon");
  if (oldMoon) { const m = oldMoon.cloneNode(true); oldMoon.replaceWith(m); m.addEventListener("click", () => setMode(eveEff() ? "day" : "eve")); }
  if (typeof setEvening === "function") setEvening = (on) => setMode(on ? "eve" : "day");
  setInterval(() => { if (!document.hidden) paintMode(); }, 30000);

  /* ---------- справи ---------- */
  function items() {
    const out = [];
    try { (window.SkTasks ? window.SkTasks.today() : []).forEach((t) => out.push({ src: "core", id: t.id, time: t.time || "", text: t.text, done: !!t.done })); } catch (_) {}
    (ST.day || []).forEach((e, i) => { if (!DEMO.includes(e.x)) out.push({ src: "day", id: i, time: e.t || "", text: e.x, done: !!e.d }); });
    local().forEach((t, i) => out.push({ src: "local", id: i, time: "", text: t.text, done: !!t.done }));
    return out.sort((a, b) => (a.done - b.done) || (a.time || "99").localeCompare(b.time || "99"));
  }
  let list = [];
  function paintTasks() {
    list = items();
    const done = list.filter((x) => x.done).length;
    box.querySelector(".nt-count").textContent = list.length ? `${done} з ${list.length}` : "";
    box.querySelector(".nt-bar i").style.scale = `${list.length ? done / list.length : 0} 1`;
    box.querySelector(".nt-list").innerHTML = list.map((x, i) => `<li class="${x.done ? "done" : ""}"><button type="button" class="ck" data-ck="${i}" aria-label="Виконано: ${esc(x.text)}"></button>${x.time ? `<time>${esc(x.time)}</time>` : ""}<span>${esc(x.text)}</span><button type="button" class="rm" data-rm="${i}" aria-label="Прибрати">×</button></li>`).join("") || "<li class='empty'>День вільний. Допиши справу нижче або скажи агенту.</li>";
  }
  async function change(x, remove) {
    if (x.src === "core") { try { if (remove) await window.SkTasks.remove(x.id); else await window.SkTasks.toggle(x.id, !x.done); } catch (_) {} }
    else if (x.src === "day") { if (remove) ST.day.splice(x.id, 1); else ST.day[x.id].d = x.done ? 0 : 1; try { save(); renderSide(); } catch (_) {} }
    else { const v = local(); if (remove) v.splice(x.id, 1); else v[x.id].done = !x.done; setLocal(v); }
    paintTasks();
  }
  box.querySelector(".nt-in").addEventListener("keydown", async (e) => {
    if (e.key !== "Enter") return; e.stopPropagation();
    const input = e.target, v = input.value.trim(); if (!v) return;
    const m = /^(\d{1,2})[:.](\d{2})\s+(.+)$/.exec(v), time = m && +m[1] < 24 && +m[2] < 60 ? m[1].padStart(2, "0") + ":" + m[2] : "", title = time ? m[3] : v;
    input.value = "";
    try { await api("/tasks", { method: "POST", body: JSON.stringify({ title, time: time || null }) }); await window.SkTasks.refresh(); }
    catch (_) { const l = local(); l.push({ text: time ? `${time} ${title}` : title, done: false }); setLocal(l); }
    paintTasks();
  });

  /* ---------- історія ---------- */
  const TOOL = { open_app: "Відкрив програму", open_url: "Відкрив сайт", web_search: "Шукав в інтернеті", fetch_page: "Прочитав сторінку", google: "Шукав у Google", play_youtube: "Увімкнув відео", play_soundcloud: "Увімкнув музику", media_control: "Керував музикою", set_volume: "Змінив гучність", run_command: "Виконав команду", note_write: "Записав нотатку", note_append: "Дописав нотатку", add_reminder: "Поставив нагадування", message_draft: "Склав повідомлення", message_send: "Надіслав повідомлення", close_program: "Закрив програму", screenshot: "Подивився на екран", click_element: "Натиснув на екрані", type_text: "Надрукував текст", find_places: "Шукав місця", weather: "Дізнався погоду", write_file: "Записав файл", read_file: "Прочитав файл" };
  let journal = [], full = false;
  async function loadJournal() {
    try { journal = (await api("/agent/journal?limit=40")).map((r) => ({ t: Date.parse(String(r.at).replace(" ", "T")) || 0, title: TOOL[r.tool] || r.tool, ok: r.outcome === "ok", more: r.summary, who: "a" })); } catch (_) { journal = []; }
    paintLog();
  }
  function paintLog() {
    const all = journal.concat((ST.log || []).map((l) => ({ t: l.t, title: l.x, ok: true, more: "", who: "u" }))).sort((a, b) => b.t - a.t).slice(0, full ? 60 : 5);
    const hm = (t) => new Date(t).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
    box.querySelector(".nt-log").innerHTML = all.map((x) => `<li class="${x.who}${x.ok ? "" : " bad"}"${x.more ? " tabindex='0'" : ""}><i></i><span>${esc(x.title)}${x.more ? `<small>${esc(x.more)}</small>` : ""}</span><time>${x.t ? hm(x.t) : ""}</time></li>`).join("") || "<li class='empty'>Поки тихо.</li>";
    box.querySelector(".nt-all").textContent = full ? "згорнути" : "все";
  }

  box.addEventListener("click", (e) => {
    e.stopPropagation();
    const b = e.target.closest("button"), row = e.target.closest(".nt-log li");
    if (row && row.tabIndex === 0) row.classList.toggle("open");
    if (!b) return;
    if (b.dataset.m) return setMode(b.dataset.m);
    if (b.dataset.ck != null) return change(list[+b.dataset.ck], false);
    if (b.dataset.rm != null) return change(list[+b.dataset.rm], true);
    if (b.classList.contains("nt-all")) { full = !full; paintLog(); }
  });

  const refresh = () => { paintTasks(); paintMode(); loadJournal(); };
  new MutationObserver(() => { const open = side.classList.contains("open"); if (open && !side.dataset.ntOpen) { side.dataset.ntOpen = "1"; try { window.SkTasks && window.SkTasks.refresh().then(paintTasks); } catch (_) {} refresh(); } else if (!open) delete side.dataset.ntOpen; }).observe(side, { attributes: true, attributeFilter: ["class"] });
  addEventListener("sk-tasks", paintTasks); addEventListener("sk-daily", paintTasks);

  const css = document.createElement("style");
  css.textContent = `
#side.side>section,#side.side>.daily-history{display:none!important}
#side .nt{display:flex;flex-direction:column;min-height:0;overflow:auto;scrollbar-width:none;margin-top:10px;flex:1}
.nt-mode{position:relative;display:grid;grid-template-columns:repeat(3,1fr);padding:4px;border-radius:99px;background:rgba(43,29,18,.1);flex:none}
.nt-mode>i{position:absolute;top:4px;bottom:4px;left:4px;width:calc((100% - 8px)/3);border-radius:99px;background:#2b1d12;translate:calc(var(--at,0)*100%) 0;transition:translate .42s cubic-bezier(.3,1.5,.5,1)}
#side .nt-mode button{position:relative;border:0;background:none;font:600 12.5px/1 var(--f,"Segoe UI",sans-serif);padding:9px 0;cursor:pointer;color:#2b1d12;transition:color .3s}
#side .nt-mode button.on{color:#f6e3c8}
.nt-h{display:flex;justify-content:space-between;align-items:baseline;margin:18px 0 6px;flex:none}.nt-h b{font-size:15px}.nt-h span{font-size:12px;color:var(--mut)}
#side .nt-h button{border:0;background:none;font:inherit;font-size:12px;text-decoration:underline;cursor:pointer;color:var(--mut)}
.nt-bar{height:6px;border-radius:9px;background:rgba(43,29,18,.12);overflow:hidden;flex:none}.nt-bar i{display:block;height:100%;background:#c8642f;transform-origin:0 50%;scale:0 1;transition:scale .6s cubic-bezier(.3,1.4,.5,1)}
.nt ul{list-style:none;margin:6px 0 0;padding:0;flex:none}
.nt-list li{display:flex;align-items:center;gap:9px;padding:8px 0;border-bottom:1.5px dashed rgba(43,29,18,.18);font-size:13.5px}
.nt-list span{flex:1;min-width:0;overflow-wrap:anywhere}.nt-list time{font-variant-numeric:tabular-nums;font-size:12px;font-weight:600}
#side .nt-list .ck{width:20px;height:20px;flex:none;border-radius:7px;border:2px solid #2b1d12;background:none;cursor:pointer;padding:0;transition:transform .3s cubic-bezier(.3,2,.5,1),background .2s}
.nt-list .ck:active{transform:scale(.7)}#side .nt-list li.done .ck{background:#2b1d12}.nt-list li.done .ck::after{content:"✓";color:#f6e3c8;font-size:13px}
.nt-list li.done span,.nt-list li.done time{text-decoration:line-through;opacity:.5}
#side .nt-list .rm{border:0;background:none;cursor:pointer;opacity:0;font-size:17px;color:#2b1d12}.nt-list li:hover .rm,.nt-list .rm:focus-visible{opacity:.6}
.nt li.empty{font-size:12.5px;color:var(--mut);border:0;display:block;padding:8px 0}
#side .nt-in{flex:none;margin-top:6px;border:0;border-bottom:1.5px dashed rgba(43,29,18,.35);background:none;font:inherit;font-size:13.5px;color:#2b1d12;padding:8px 0;outline:0}
.nt-log li{display:flex;gap:9px;align-items:flex-start;padding:6px 0;font-size:12.5px}
.nt-log li i{width:9px;height:9px;margin-top:4px;flex:none;border-radius:50%;background:#c8642f}.nt-log li.u i{background:#8a7560;border-radius:3px}.nt-log li.bad i{background:#b02a1c}
.nt-log span{flex:1;min-width:0}.nt-log small{display:none;color:var(--mut);margin-top:3px;overflow-wrap:anywhere;font-size:11.5px}.nt-log li.open small{display:block}.nt-log li[tabindex]{cursor:pointer}.nt-log time{color:var(--mut);font-size:11.5px}
#nvEve{position:fixed;inset:0;z-index:2147483000;pointer-events:none;opacity:0;background:radial-gradient(120% 90% at 50% 0,#ff9a3c,#b4461e 70%,#3b1420);mix-blend-mode:multiply;transition:opacity 1.2s}
#nvEve.on{opacity:.34}
@media(prefers-reduced-motion:reduce){.nt *{transition:none!important}}`;
  document.head.append(css);
  refresh();
})();
