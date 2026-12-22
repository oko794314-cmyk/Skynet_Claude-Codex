/* Skynet: що агент робить зараз (іконка + підпис у бульбашці) і підтвердження дій.
   Дані приходять із backend як події Run: agent.status, tool.started/finished, approval.requested/resolved. */
(() => {
  "use strict";
  const P = (d) => `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ICONS = {
    brain: P('<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>'),
    plan: P('<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>'),
    memory: P('<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>'),
    search: P('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>'),
    globe: P('<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>'),
    browser: P('<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M2 9h20"/><path d="M6 6.5h.01"/><path d="M9 6.5h.01"/>'),
    play: P('<polygon points="6 3 20 12 6 21 6 3"/>'),
    app: P('<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>'),
    music: P('<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>'),
    volume: P('<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>'),
    calendar: P('<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>'),
    clock: P('<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>'),
    eye: P('<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>'),
    mouse: P('<path d="m9 9 5 12 1.8-5.2L21 14Z"/><path d="M7.2 2.2 8 5.1"/><path d="m5.1 8-2.9-.8"/><path d="M14 4.1 12 6"/><path d="m6 12-1.9 2"/>'),
    keyboard: P('<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01"/><path d="M10 8h.01"/><path d="M14 8h.01"/><path d="M18 8h.01"/><path d="M8 12h.01"/><path d="M12 12h.01"/><path d="M16 12h.01"/><path d="M7 16h10"/>'),
    window: P('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 4v4"/><path d="M2 8h20"/><path d="M6 4v4"/>'),
    desktop: P('<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/>'),
    chat: P('<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>'),
    send: P('<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>'),
    bell: P('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>'),
    plug: P('<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>'),
    tool: P('<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>'),
    file: P('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>'),
    folder: P('<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>'),
    terminal: P('<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>'),
    bot: P('<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>'),
    doc: P('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>'),
    check: P('<path d="M20 6 9 17l-5-5"/>'),
    x: P('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  };
  const icon = (k) => ICONS[k] || ICONS.tool;
  const RISK = { low: "Низький ризик", high: "Діє від твого імені", critical: "Незворотна дія", read_only: "Лише читання" };

  const css = document.createElement("style");
  css.textContent = `
.agent-chip{align-self:flex-start;display:inline-flex;align-items:center;gap:6px;padding:3px 2px;border-radius:8px;background:none;color:var(--mut);font-size:11.5px;animation:agIn .24s ease both}
.agent-chip .ico,.agent-appr .hd .ico{position:static;width:14px;height:14px;flex:0 0 14px;padding:0;border:0;border-radius:0;background:none;transform:none;display:grid;place-items:center;color:var(--acc,#e7b38a)}.agent-chip .ico svg,.agent-appr .hd .ico svg{width:13px;height:13px}
.agent-chip .ico{animation:agPulse 1.6s ease-in-out infinite}
.agent-chip .lbl{transition:opacity .18s}
.agent-chip .lbl.sw{opacity:0}
.agent-chip .dots{display:inline-flex;gap:3px}
.agent-chip .dots i{width:3px;height:3px;border-radius:50%;background:currentColor;opacity:.6;animation:tdot 1.2s infinite ease-in-out}
.agent-chip .dots i:nth-child(2){animation-delay:.15s}.agent-chip .dots i:nth-child(3){animation-delay:.3s}
.agent-done{align-self:flex-start;display:flex;flex-direction:column;max-width:min(560px,96%);font-size:11px;color:var(--mut);padding:0 4px;animation:agIn .24s ease both}
.agent-done .ad-h{display:flex;align-items:center;gap:6px;border:0;background:none;color:inherit;font:inherit;padding:2px 0;cursor:pointer;text-align:left}.agent-done .ad-h:hover{color:var(--ink)}
.agent-done .ad-h .cv{width:10px;height:10px;opacity:.55;transition:transform .25s cubic-bezier(.22,1,.36,1)}.agent-done.open .ad-h .cv{transform:rotate(90deg)}
.agent-done .ad-b{display:grid;grid-template-rows:0fr;opacity:0;transition:grid-template-rows .26s cubic-bezier(.22,1,.36,1),opacity .2s}.agent-done.open .ad-b{grid-template-rows:1fr;opacity:1}
.agent-done .ad-b>div{overflow:hidden;min-height:0}.agent-done .ad-b pre{margin:4px 0 2px;padding:7px 9px;border-radius:8px;background:color-mix(in srgb,var(--ink) 7%,transparent);font:11px/1.45 ui-monospace,Consolas,monospace;white-space:pre-wrap;word-break:break-word;max-height:160px;overflow:auto;color:var(--ink)}.agent-done .ad-b pre.out{opacity:.7}
.agent-done svg{width:12px;height:12px;flex:none}.agent-done .vf{font-style:normal;font-size:10.5px;opacity:.7}.agent-done .st{display:grid;place-items:center;font-style:normal;color:var(--acc,#e7b38a);opacity:.85}.agent-done .st svg{width:11px;height:11px}.agent-done.bad .st{color:#e8836f}.agent-done.refused .st{color:#e6c46e}.agent-done.unknown .st{color:var(--mut)}
.agent-appr{align-self:flex-start;max-width:min(420px,92%);display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:14px;border:1px solid color-mix(in srgb,var(--acc,#e7b38a) 40%,var(--line));background:color-mix(in srgb,var(--ink) 5%,transparent);animation:agIn .28s ease both}
.agent-appr .hd{display:flex;align-items:center;gap:8px;font-weight:600;font-size:13px}
.agent-appr .hd .ico{color:var(--acc,#e7b38a);display:grid;place-items:center}
.agent-appr .rk{font-size:11px;color:var(--mut)}
.agent-appr .ask-q{font-size:13px;line-height:1.5;white-space:pre-wrap;max-height:220px;overflow:auto}
.agent-appr pre{margin:0;padding:8px 10px;border-radius:9px;background:color-mix(in srgb,var(--ink) 7%,transparent);font:11.5px/1.45 ui-monospace,Consolas,monospace;white-space:pre-wrap;word-break:break-word;max-height:140px;overflow:auto}
.agent-appr:has(.ap-l){max-width:min(600px,96%);width:100%}.ap-s{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:12.5px;color:var(--mut)}.ap-s b{color:var(--ink)}
.ap-l>i{display:block;font-style:normal;font-size:12px;color:var(--mut);margin-bottom:5px}.ap-l>div{max-height:min(320px,42vh);overflow:auto;padding:12px 14px;border-radius:12px;background:color-mix(in srgb,var(--ink) 7%,transparent);font-size:13px;line-height:1.5;white-space:pre-wrap;word-break:break-word;user-select:text;-webkit-user-select:text}
.agent-plan{position:relative;align-self:flex-start;max-width:min(560px,96%);display:grid;gap:9px;padding:6px 2px;font-size:13.5px;animation:agIn .24s ease both}.agent-plan>div{display:flex;gap:11px;align-items:flex-start;color:var(--mut);position:relative}.agent-plan>div>i{flex:none;width:18px;height:18px;margin-top:1px;border-radius:50%;border:1.6px solid color-mix(in srgb,var(--ink) 28%,transparent);background:var(--surf,#15120f);display:grid;place-items:center;transition:background .3s,border-color .3s}
.agent-plan .d,.agent-plan .c{color:var(--ink)}.agent-plan .d>i{background:var(--acc,#e7b38a);border-color:var(--acc,#e7b38a);color:#1a1410}.agent-plan .d svg{width:11px;height:11px;stroke-width:3}.agent-plan .c{font-weight:600}.agent-plan .c>i{border:5.5px solid var(--acc,#e7b38a)}.agent-plan .x span{text-decoration:line-through}
.agent-plan .pl-line{position:absolute;left:10.2px;top:16px;bottom:16px;width:1.6px;background:linear-gradient(var(--acc,#e7b38a),var(--acc,#e7b38a)) 0 0/100% calc(var(--p)*100%) no-repeat,color-mix(in srgb,var(--ink) 16%,transparent)}
.agent-appr .bt{display:flex;gap:6px;flex-wrap:wrap}
.agent-appr button{border:1px solid var(--line);background:none;color:var(--ink);border-radius:9px;padding:6px 12px;font-size:12px;cursor:pointer;transition:background .15s,border-color .15s}
.agent-appr button:hover{border-color:color-mix(in srgb,var(--acc,#e7b38a) 55%,transparent)}
.agent-appr button.go{background:var(--acc,#e7b38a);color:#1a1410;border-color:transparent;font-weight:600}
.agent-appr.done{opacity:.55;pointer-events:none}
@keyframes agIn{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
@keyframes agPulse{0%,100%{opacity:.75}50%{opacity:1}}
@media(prefers-reduced-motion:reduce){.agent-chip,.agent-done,.agent-appr,.agent-chip .ico{animation:none!important}}`;
  document.head.append(css);

  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  /* довгі списки (наприклад, пачка повідомлень) лишаємо багаторядковими, решту в один рядок */
  const argsText = (a) => Object.entries(a || {}).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n");

  /* Запити дозволу дублюються в острівець на робочому столі (island.html): їх можна прийняти, не відкриваючи вікно.
     Відповідь острівець шле на backend сам; тут лише повідомляємо, що запит чекає / вирішений. */
  const ibc = "BroadcastChannel" in window ? new BroadcastChannel("skynet-island") : null;
  const pending = (window.__skIslandPending = window.__skIslandPending || new Map());
  const islandAsk = (d, runId) => {
    if (!ibc) return;
    const wait = d.tool === "wait_for_user", ask = d.tool === "ask_user", kind = wait ? "wait" : ask ? ((d.args && d.args.kind) === "confirm" ? "confirm" : "ask") : "tool";
    const m = { type: "approval", id: d.id, runId, kind, label: d.label || "", risk: RISK[d.risk] || d.risk || "", always: !!d.always_confirm,
      question: wait ? Object.values(d.args || {}).join("\n") : ask ? String((d.args && d.args.question) || "") : "", args: ask || wait ? "" : argsText(d.args).slice(0, d.tool === "message_batch" ? 6000 : 220) };
    pending.set(d.id, m); try { ibc.postMessage(m); } catch (_) {}
  };
  const islandDone = (id) => { pending.delete(id); try { ibc && ibc.postMessage({ type: "approval-done", id }); } catch (_) {} };

  function argsBox(a) { // короткі поля рядком, довгий текст окремою прокручуваною областю
    const es = Object.entries(a || {}).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]), long = es.filter((x) => x[1].length > 180 || /\n/.test(x[1])), s = es.filter((x) => !long.includes(x));
    if (!long.length) return `<pre>${esc(argsText(a))}</pre>`;
    return (s.length ? `<div class="ap-s">${s.map((x) => `<span>${esc(x[0])}: <b>${esc(x[1])}</b></span>`).join("")}</div>` : "") + long.map((x) => `<div class="ap-l"><i>${esc(x[0])}</i><div tabindex="0">${esc(x[1])}</div></div>`).join("");
  }

  /* План дій: один список, що оновлюється на місці, а не новий рядок на кожен крок */
  let planEl = null;
  function plan(d, place) {
    const p = Array.isArray(d.plan) ? d.plan : null; if (!p || !p.length) return;
    window.SkPlan = p; if (!planEl || !planEl.isConnected) { planEl = document.createElement("div"); planEl.className = "agent-plan"; place(planEl); }
    const cur = p.findIndex((x) => x.state === "todo"), n = p.filter((x) => x.state === "done").length;
    planEl.innerHTML = `<i class="pl-line" style="--p:${p.length > 1 ? Math.min(1, n / (p.length - 1)) : n}"></i>` + p.map((x, i) => `<div class="${x.state === "done" ? "d" : x.state === "dropped" ? "x" : i === cur ? "c" : ""}"><i>${x.state === "done" ? ICONS.check : ""}</i><span>${esc(x.text)}</span></div>`).join("");
  }
  const planEnd = () => { window.SkPlan = null; planEl = null; };

  /* make(tid, setStatus) → handler(ev) для aiChat; у ev — {type, data, runId} */
  function make(tid, setStatus) {
    let chip = null, label = "", ico = "brain";
    const box = () => {
      try { const w = winOfTab(tid); return w && w.el.querySelector("[data-msgs]"); } catch (_) { return null; }
    };
    const place = (el) => { const b = box(); if (b) { b.append(el); b.scrollTop = b.scrollHeight; } };
    const draw = (l, i) => {
      label = l; ico = i;
      const b = box(); if (!b) return;
      b.querySelector(".typing")?.remove();
      if (!chip || !chip.isConnected) {
        chip = document.createElement("div"); chip.className = "agent-chip";
        chip.innerHTML = `<span class="ico"></span><span class="lbl"></span><span class="dots"><i></i><i></i><i></i></span>`;
        place(chip);
      } else if (chip.parentElement.lastElementChild !== chip) chip.parentElement.append(chip);
      const lb = chip.querySelector(".lbl");
      if (lb.textContent !== l) { lb.classList.add("sw"); setTimeout(() => { lb.textContent = l; lb.classList.remove("sw"); }, 120); }
      chip.querySelector(".ico").innerHTML = icon(i);
    };
    const drop = () => { chip?.remove(); chip = null; };
    const approval = (d, runId) => {
      const el = document.createElement("div"); el.className = "agent-appr";
      if (d.tool === "wait_for_user") { // увійти, зареєструватися тощо: агент чекає, поки людина зробить це сама
        const v = Object.values(d.args || {});
        el.innerHTML = `<div class="hd"><span class="ico">${icon("bell")}</span><span>Тепер твоя черга</span></div>
          <div class="ask-q">${esc(v[0] || "")}</div>${v[1] ? `<div class="rk">Далі: ${esc(v[1])}</div>` : ""}
          <div class="bt"><button class="go" data-a="yes">Готово</button><button data-a="no">Пропустити</button></div>`;
      } else if (d.tool === "ask_user") { // агент просить людину: пройти капчу / увійти / підтвердити повідомлення
        const confirm = (d.args && d.args.kind) === "confirm";
        el.innerHTML = `<div class="hd"><span class="ico">${icon("bell")}</span><span>${confirm ? "Підтверди перед надсиланням" : "Потрібна твоя дія"}</span></div>
          <div class="ask-q">${esc((d.args && d.args.question) || "")}</div>
          <div class="bt"><button class="go" data-a="yes">${confirm ? "Надіслати" : "Готово — продовжуй"}</button><button data-a="no">${confirm ? "Не надсилати" : "Не можу"}</button></div>`;
      } else
      el.innerHTML = `<div class="hd"><span class="ico">${icon(d.icon)}</span><span>${esc(d.label)}</span></div>
        <div class="rk">${esc(RISK[d.risk] || d.risk)} · дозволити?</div>
        ${Object.keys(d.args || {}).length ? argsBox(d.args) : ""}
        <div class="bt"><button class="go" data-a="yes">Дозволити</button>${d.always_confirm ? "" : '<button data-a="sess">Дозволяти до кінця сесії</button>'}<button data-a="no">Відхилити</button></div>`;
      el.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-a]"); if (!b) return;
        el.classList.add("done");
        try {
          await window.SkBackend.api(`/runs/${runId}/approvals/${encodeURIComponent(d.id)}`, { method: "POST", body: JSON.stringify({ approved: b.dataset.a !== "no", remember: b.dataset.a === "sess" }) });
        } catch (err) { el.classList.remove("done"); try { toast(err.message); } catch (_) {} }
      });
      drop(); place(el); islandAsk(d, runId);
      return el;
    };
    const approvals = new Map();
    return {
      handle(ev) {
        const d = ev.data || {};
        if (ev.type === "agent.status") { plan(d, place); draw(d.label, d.icon); setStatus && setStatus(d.label.toLowerCase() + "…"); }
        else if (ev.type === "tool.started") { draw(d.label, d.icon); setStatus && setStatus(d.label.toLowerCase() + "…"); }
        else if (ev.type === "tool.finished") {
          const line = document.createElement("div"), st = d.status || (d.ok ? "success" : "error"); line.className = "agent-done " + st + (st === "error" ? " bad" : "");
          const cmd = argsText(d.args), out = (d.summary || "").trim();
          line.innerHTML = `<button class="ad-h" type="button">${icon(d.icon)}<span>${esc(d.label)}</span><i class="st" title="${d.verified === true ? "Результат перевірено" : d.verified === false ? "Перевірка не підтвердила результат" : ""}">${st === "success" ? ICONS.check : st === "error" ? ICONS.x : st === "refused" ? "⊘" : "?"}</i>${st === "success" ? "" : `<em class="vf">${st === "error" ? "не виконано" : st === "refused" ? "не дозволено" : "невідомо"}</em>`}${d.verified === true ? '<em class="vf">перевірено</em>' : ""}<svg class="cv" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></button><div class="ad-b"><div>${cmd ? `<pre>${esc(cmd)}</pre>` : ""}${out ? `<pre class="out">${esc(out)}</pre>` : ""}</div></div>`;
          line.querySelector(".ad-h").addEventListener("click", () => line.classList.toggle("open")); // розгортається лише цей пункт
          drop(); place(line);
          (d.attachments || []).forEach((a) => { if (window.SkFiles && a) place(window.SkFiles.card(a)); });
        }
        else if (ev.type === "approval.requested") { approvals.get(d.id)?.remove(); approvals.set(d.id, approval(d, ev.runId)); setStatus && setStatus("чекаю на твій дозвіл…"); }
        else if (ev.type === "approval.resolved") { approvals.get(d.id)?.remove(); approvals.delete(d.id); islandDone(d.id); }
      },
      done: () => { drop(); planEnd(); },
    };
  }
  window.SkAgentUI = { make, icon, ICONS };
})();
