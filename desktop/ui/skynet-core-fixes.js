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
  /* щиток: увімкнені плагіни під’єднані кабелем, по якому біжить струм; тисни на плагін, щоб вийняти чи вставити */
  function board(list) {
    const inst = list.filter((p) => p.installed), live = inst.filter((p) => p.enabled).length;
    if (!inst.length) return `<div class="pboard empty"><div class="phub">Скайнет</div><svg viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true"><path class="loose" d="M0 10C30 10 30 18 62 16"/></svg><span>Поки нічого не під’єднано. Встанови плагін нижче, і сюди потягнеться кабель.</span></div>`;
    const top = inst.slice(0, 6), n = top.length, w = 1000;
    const x = (i) => ((i + 0.5) / n) * w, into = (i) => w / 2 + (n === 1 ? 0 : (i / (n - 1) - 0.5) * Math.min(440, 110 * n));
    const cables = top.map((p, i) => { const c = `M${x(i)} 0C${x(i)} 62 ${into(i)} 40 ${into(i)} 100`; return p.enabled ? `<path d="${c}"/><path class="flow" d="${c}"/>` : `<path class="off" d="M${x(i)} 0c0 30 12 40 6 56"/>`; }).join("");
    return `<div class="pboard2"><div class="pb-row" style="max-width:${n * 190}px">${top.map((p) => `<button class="pb-tile ${p.enabled ? "on" : ""}" data-pact="${p.enabled ? "off" : "on"}" data-pid="${p.id}" title="${p.enabled ? "Витягнути кабель (вимкнути)" : "Вставити кабель (увімкнути)"}"><i></i><b>${esc(p.name)}</b><small>${p.enabled ? "підключено" : "вільний"}</small></button>`).join("")}</div>
      <svg viewBox="0 0 ${w} 100" preserveAspectRatio="none" style="max-width:${n * 190}px" aria-hidden="true">${cables}</svg><div class="pb-hub">Скайнет<small>${live} з ${inst.length} під’єднано${inst.length > n ? ", решта в списку нижче" : ""}</small></div></div>`;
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
    return `${board(all)}<div class="pbar"><input class="psearch" type="search" placeholder="Знайти плагін…" value="${esc(S.q)}" aria-label="Знайти плагін"><div class="pseg">${[["all", "Усі " + all.length], ["inst", "Встановлені " + cnt], ["free", "Доступні " + (all.length - cnt)]].map(([v, l]) => `<button data-pf="${v}" class="${f === v ? "on" : ""}">${l}</button>`).join("")}</div></div>
      ${S.err ? `<div class="muted" style="color:var(--err,#e66);padding:8px 0">${esc(S.err)}</div>` : ""}
      <div class="pgrid">${shown.map(card).join("") || '<div class="muted">Тут порожньо</div>'}</div>`;
  };
  window.wirePlugins = function (body) {
    const find = body.querySelector(".psearch"), filter = () => body.querySelectorAll(".pcard2").forEach((c) => { c.hidden = !c.textContent.toLowerCase().includes(S.q.trim().toLowerCase()); });
    if (find) { find.addEventListener("input", () => { S.q = find.value; filter(); }); filter(); }
    body.querySelectorAll("[data-pf]").forEach((b) => b.addEventListener("click", () => { ST.pf = b.dataset.pf; try { save(); } catch (_) {} rerender(); }));
    body.querySelectorAll("[data-pget]").forEach((b) => b.addEventListener("click", () => window.SkBackend.api("/system/open-url", { method: "POST", body: JSON.stringify({ url: b.dataset.pget }) }).catch((e) => { try { toast(e.message); } catch (_) {} })));
    body.querySelectorAll("[data-pact]").forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.pid, a = b.dataset.pact;
      if (a === "ask") { S.ask = id; rerender(); return; }
      if (a === "cancel") { S.ask = null; rerender(); return; }
      act(id, a);
    }));
  };
})();
