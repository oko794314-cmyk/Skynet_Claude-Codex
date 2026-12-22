/* Fixes for running this design on top of Skynet_Claude-Codex core (loaded last).
   - voiceDiag: the old diagnostics talked to a separate voice server on port 7860; check the core instead. */
(() => {
  "use strict";
  window.voiceDiag = async function () {
    const box = document.querySelector("#voiceDiag"); if (!box) return;
    box.className = "pvstat"; box.textContent = "";
    const line = (t) => { box.textContent += (box.textContent ? "\n" : "") + t; };
    line("Діагностика…");
    try { const e = await window.SkBackend.api("/voice/engine"); line("розпізнавання: " + (e.active || e.model + " (ще не завантажене)")); }
    catch (err) { line("розпізнавання: недоступне (" + err.message + ")"); }
    try { const r = await window.SkBackend.api("/voice/engine/test", { method: "POST" }); line(r.ok ? `перевірка: почув «${r.text}» за ${r.ms} мс` : "перевірка: " + (r.error || "нічого не розпізнано")); }
    catch (err) { line("перевірка: " + err.message); }
    try {
      if (navigator.permissions && navigator.permissions.query) { const s = await navigator.permissions.query({ name: "microphone" }); line("мікрофон: " + s.state); }
    } catch (_) { line("мікрофон: дозвіл не перевіряється в цьому вікні"); }
  };
})();

/* Plugins tab: the list, install, on/off and removal come from the core (/plugins) instead of a local animation. */
(() => {
  "use strict";
  const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const S = { list: null, err: "", ask: null, busy: null, q: "" };
  const rerender = () => { try { const w = WINS.find((x) => x.main); if (w) renderMain(w); } catch (_) {} };
  async function load() {
    try { S.list = await window.SkBackend.api("/plugins"); S.err = ""; } catch (e) { S.err = e.message; S.list = S.list || []; }
    rerender();
  }
  async function act(id, how) {
    S.busy = id; rerender();
    try {
      const api = window.SkBackend.api;
      if (how === "install") {
        const secrets = {};
        document.querySelectorAll(`[data-psec="${id}"]`).forEach((i) => { if (i.value.trim()) secrets[i.dataset.name] = i.value.trim(); });
        await api(`/plugins/${id}/install`, { method: "POST", body: JSON.stringify({ secrets }) });
      }
      else if (how === "on" || how === "off") await api(`/plugins/${id}/enabled`, { method: "PUT", body: JSON.stringify({ enabled: how === "on" }) });
      else if (how === "remove") await api(`/plugins/${id}`, { method: "DELETE" });
      try { toast(how === "install" ? "Встановлено" : how === "remove" ? "Видалено" : how === "on" ? "Увімкнено" : "Вимкнено"); } catch (_) {}
    } catch (e) { try { toast(e.message); } catch (_) {} }
    S.busy = null; S.ask = null; await load();
  }
  const PIC = [[/chrome|browser|web|fetch/, "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"], [/discord|voice/, "M4 17v-5a8 8 0 0 1 16 0v5M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z"],
    [/spotify|music/, "M9 18V5l10-2v13M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM19 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z"], [/telegram|mail|slack/, "M21 4 3 11l6 2 2 6 3-4 5 4z"], [/figma|design|blender/, "M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3"],
    [/excel|sheet|office/, "M4 5h16v14H4zM4 10h16M10 10v9"], [/git/, "M7 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 0v8m0 4a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 0c0 5-10 3-10 8"], [/counter|cs2|steam|game/, "M7 8h10a5 5 0 0 1 4 8c-1 2-3 2-4 0l-1-1H8l-1 1c-1 2-3 2-4 0a5 5 0 0 1 4-8zM8 10v4M6 12h4M16 11h.01M18 13h.01"],
    [/notion|obsidian|note|word/, "M12 6c-2-1.500-5-1.500-8-.500v13c3-1 6-1 8 .500 2-1.500 5-1.500 8-.500v-13c-3-1-6-1-8 .500zM12 6v13"], [/file|folder|drive|файл/, "M3 6h6l2 2h10v11H3z"]];
  const picture = (p) => { const hit = PIC.find(([re]) => re.test((p.id + " " + p.name).toLowerCase())); return hit ? `<svg viewBox="0 0 24 24"><path d="${hit[1]}"/></svg>` : esc(p.letter); };
  /* щиток за макетом: шість плагінів угорі, кабелі від увімкнених ідуть у Скайнет, маскот тримає вільний */
  function board(list) {
    const ranked = [...list].sort((a, b) => (b.installed && b.enabled) - (a.installed && a.enabled) || b.installed - a.installed);
    const top = ranked.slice(0, 6), on = list.filter((p) => p.installed && p.enabled).length, free = [...top].reverse().find((p) => !(p.installed && p.enabled));
    const cx = (i) => 171 + i * 219.6, live = top.filter((p) => p.installed && p.enabled);
    const into = (k) => 720 + (live.length < 2 ? 0 : (k / (live.length - 1) - 0.5) * Math.min(480, 160 * (live.length - 1)));
    let wires = "", ends = "";
    live.forEach((p, k) => { const x = cx(top.indexOf(p)), y = into(k), d = `M${x} 410C${x} 540 ${y} 480 ${y} 614`; wires += `<path d="${d}"/><path class="flow" d="${d}"/>`;
      ends += `<i class="jack" style="left:${y}px;top:624px"></i><i class="plug" style="left:${y}px;top:607px"></i>`; });
    if (free) { const x = cx(top.indexOf(free)); wires += `<path class="lil" d="M${x} 410C${x} 520 ${Math.min(x, 1100) + 20} 620 1186 590"/>`; }
    const word = on % 10 === 1 && on % 100 !== 11 ? "підключення, працює" : "підключень, усі працюють";
    return `<div class="fig fp"><h1>Плагіни</h1><p>Встромив кабель, і Скайнет уміє більше. Витягнув, і доступу нема.</p>
      <button class="fig-btn" data-pall>⌕&nbsp; ${list.length > 6 ? "Ще " + (list.length - 6) + " плагінів" : "Усі плагіни"}</button>
      <svg class="wires" viewBox="0 0 1440 900">${wires}</svg>
      ${top.map((p, i) => { const up = p.installed && p.enabled; return `<button class="fig-card tile ${up ? "on" : ""}" style="left:${cx(i) - 100}px" data-pact="${up ? "off" : p.installed ? "on" : "see"}" data-pid="${p.id}" title="${up ? "Витягнути кабель (вимкнути)" : p.installed ? "Вставити кабель (увімкнути)" : "Подивитися й встановити"}"><i></i><em>${picture(p)}</em><b>${esc(p.name)}</b><small>${S.busy === p.id ? "хвилинку…" : up ? "підключено" : "вільний"}</small></button>
        <i class="jack" style="left:${cx(i)}px;top:392px"></i>${up || p === free ? `<i class="plug ${up ? "" : "lil"}" style="left:${cx(i)}px;top:392px"></i>` : ""}`; }).join("")}
      <div class="fig-card hub"><b>Скайнет</b><span>${on ? on + " " + word : "натисни на будь-який плагін угорі, і кабель під’єднається сюди"}</span></div>${ends}
      ${free ? `<img class="mas" src="look/mascot.png" alt=""><div class="fig-card tip"><b>${esc(free.name)}</b>${esc(free.description).slice(0, 90)}</div>` : ""}</div>`;
  }
  window.pluginsHtml = function () {
    if (S.list === null) { load(); return '<div class="muted" style="padding:20px">Завантажую плагіни…</div>'; }
    const f = ST.pf || "all", all = S.list, cnt = all.filter((p) => p.installed).length;
    const shown = all.filter((p) => f === "all" || (f === "inst" && p.installed) || (f === "free" && !p.installed));
    const card = (p) => {
      const on = p.installed && p.enabled, busy = S.busy === p.id;
      const perms = `<div class="perms">${p.permissions.map((x) => `<span>${esc(x)}</span>`).join("")}</div>`;
      let foot;
      const m = p.mcp;
      const mcpInfo = m ? `<div class="muted" style="font-size:11.5px">MCP-сервер: <code>${esc(m.command)}</code>${m.connected ? ` · підключено, інструментів: ${m.tools.length}` : ""}${m.error ? `<br><span style="color:var(--err,#e66)">Не запустився: ${esc(m.error)}</span>` : ""}</div>` : "";
      const secrets = m && !p.installed ? m.secrets.map((x) => `<input class="in" data-psec="${p.id}" data-name="${esc(x.name)}" type="password" placeholder="${esc(x.label)}${x.set ? " (уже збережено)" : ""}" autocomplete="off" style="width:100%">${x.url ? `<a class="muted" style="font-size:11px" href="${esc(x.url)}" target="_blank">де взяти ключ</a>` : ""}`).join("") : "";
      if (m && m.missing.length && !p.installed) foot = `<div class="muted" style="font-size:12px">Потрібна програма: ${esc(m.missing.join(", "))}. ${m.missing.map((c) => ({ docker: "https://www.docker.com/products/docker-desktop/", uvx: "https://docs.astral.sh/uv/getting-started/installation/", uv: "https://docs.astral.sh/uv/getting-started/installation/", npx: "https://nodejs.org/", node: "https://nodejs.org/" })[c] ? `<button class="btnS" data-pget="${({ docker: "https://www.docker.com/products/docker-desktop/", uvx: "https://docs.astral.sh/uv/getting-started/installation/", uv: "https://docs.astral.sh/uv/getting-started/installation/", npx: "https://nodejs.org/", node: "https://nodejs.org/" })[c]}">Завантажити ${esc(c)}</button>` : "").join(" ")}</div>`;
      else if (!p.installed && S.ask === p.id) foot = `<div class="muted" style="font-size:12px">${m ? `Запуститься сторонній код: <code>${esc(m.command)}</code> (завантажується з інтернету). Його інструменти питатимуть дозволу на кожну дію. ` : `Агент отримає навичку для ${esc(p.name)}. `}Може: ${esc(p.permissions.join(", "))}. Гроші, відправка й паролі все одно лише з твого «так».</div>${secrets}<div style="display:flex;gap:8px"><button class="pbtn2" data-pact="install" data-pid="${p.id}" style="flex:1"><span>Так, встановити</span></button><button class="pbtn2" data-pact="cancel" data-pid="${p.id}" style="padding:0 16px;flex:none"><span>Ні</span></button></div>`;
      else if (!p.installed) foot = `<button class="pbtn2" data-pact="ask" data-pid="${p.id}"><span>${busy ? "Встановлюю…" : "Встановити"}</span></button>`;
      else foot = `<div class="prow"><span class="pst ${on ? "on" : ""}">${on ? "Увімкнено" : "Вимкнено"}</span><span style="display:flex;gap:8px;align-items:center"><button class="btnS" data-pact="remove" data-pid="${p.id}" title="Видалити плагін">Видалити</button><button class="switch ${on ? "on" : ""}" data-pact="${on ? "off" : "on"}" data-pid="${p.id}" aria-label="Увімкнути ${esc(p.name)}"></button></span></div>`;
      const sc = p.installed && p.scenarios.length ? `<div class="muted" style="font-size:11.5px">Команди: ${esc(p.scenarios.join(", "))}</div>` : "";
      return `<div class="pcard2 ${p.installed ? "inst" : ""}"><div class="ptop"><div class="plogo" style="background:color-mix(in srgb,var(--ink) 10%,transparent)">${esc(p.letter)}</div><div class="pinfo2"><b>${esc(p.name)}</b><small>${esc(p.description)}</small></div></div>${perms}${mcpInfo}${sc}${foot}</div>`;
    };
    if (!S.all) return board(all);
    return `<button class="btnS fp-back" data-pall="0">← До щитка</button><div class="pbar"><input class="psearch" type="search" placeholder="Знайти плагін…" value="${esc(S.q)}" aria-label="Знайти плагін"><div class="pseg">${[["all", "Усі " + all.length], ["inst", "Встановлені " + cnt], ["free", "Доступні " + (all.length - cnt)]].map(([v, l]) => `<button data-pf="${v}" class="${f === v ? "on" : ""}">${l}</button>`).join("")}</div></div>
      ${S.err ? `<div class="muted" style="color:var(--err,#e66);padding:8px 0">${esc(S.err)}</div>` : ""}
      <div class="pgrid">${shown.map(card).join("") || '<div class="muted">Тут порожньо</div>'}</div>`;
  };
  window.wirePlugins = function (body) {
    const find = body.querySelector(".psearch"), filter = () => body.querySelectorAll(".pcard2").forEach((c) => { c.hidden = !c.textContent.toLowerCase().includes(S.q.trim().toLowerCase()); });
    if (find) { find.addEventListener("input", () => { S.q = find.value; filter(); }); filter(); }
    body.querySelectorAll("[data-pall]").forEach((b) => b.addEventListener("click", () => { S.all = b.dataset.pall !== "0"; if (!S.all) { S.q = ""; S.ask = null; } rerender(); }));
    body.querySelectorAll("[data-pf]").forEach((b) => b.addEventListener("click", () => { ST.pf = b.dataset.pf; try { save(); } catch (_) {} rerender(); }));
    body.querySelectorAll("[data-pget]").forEach((b) => b.addEventListener("click", () => window.SkBackend.api("/system/open-url", { method: "POST", body: JSON.stringify({ url: b.dataset.pget }) }).catch((e) => { try { toast(e.message); } catch (_) {} })));
    body.querySelectorAll("[data-pact]").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.pid, a = b.dataset.pact;
      if (a === "see") { const p = S.list.find((x) => x.id === id); S.all = true; S.ask = id; S.q = p ? p.name : ""; ST.pf = "all"; rerender(); return; }
      if (a === "ask") { S.ask = id; rerender(); return; }
      if (a === "cancel") { S.ask = null; rerender(); return; }
      act(id, a);
    }));
  };
})();
