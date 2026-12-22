/* Сценарій одним реченням: «Коли я напишу «…», відкрий …, постав гучність … і нагадай «…»».
   Торкнись слова й заміни. Зберігається як звичайний сценарій, тож його можна відкрити блоками. */
(() => {
  "use strict";
  const WHEN = {
    phrase: { verb: "я напишу", kind: "text", hint: "час працювати", quote: true },
    daily: { verb: "щодня настане", kind: "time", hint: "09:00" },
  };
  const DO = {
    app: { verb: "відкрий програму", kind: "text", hint: "Telegram", node: "tool:open_app", params: (v) => ({ query: v }) },
    site: { verb: "відкрий сайт", kind: "text", hint: "youtube.com", node: "tool:open_url", params: (v) => ({ url: v.includes("://") ? v : "https://" + v }) },
    volume: { verb: "постав гучність", kind: "number", hint: "30", tail: "%", node: "tool:set_volume", params: (v) => ({ percent: Math.max(0, Math.min(100, +v || 0)) }) },
    close: { verb: "закрий", kind: "text", hint: "Discord", node: "tool:close_program", params: (v) => ({ name: /\.exe$/i.test(v) ? v : v + ".exe" }) },
    say: { verb: "нагадай", kind: "text", hint: "випий води", quote: true, node: "notify", params: (v) => ({ title: "Нагадування", text: v, kind: "info" }) },
    wait: { verb: "зачекай", kind: "number", hint: "5", tail: " с", node: "wait", params: (v) => ({ seconds: Math.max(1, +v || 1) }) },
  };
  const EXAMPLES = [
    ["Робочий ранок", { when: ["daily", "09:00"], acts: [["app", "Telegram"], ["volume", "25"], ["say", "план на день"]] }],
    ["Час грати", { when: ["phrase", "йду грати"], acts: [["app", "Steam"], ["volume", "70"]] }],
    ["Тиша", { when: ["phrase", "тихо"], acts: [["close", "Discord"], ["volume", "10"]] }],
  ];
  const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const fresh = () => ({ when: ["phrase", ""], acts: [["app", ""]] });
  let S = fresh(), menu = null, note = ["", ""], saved = null; // чернетка переживає перемальовування списку
  const api = (p, body) => window.SkBackend.api(p, body ? { method: "POST", body: JSON.stringify(body) } : undefined);

  const input = (spec, value, where) => `${spec.quote ? "«" : ""}<input class="sn-in" type="${spec.kind}" data-val="${where}" value="${esc(value)}" placeholder="${spec.hint}" size="${Math.max(3, (value || spec.hint).length)}" aria-label="${spec.verb}">${spec.quote ? "»" : ""}${spec.tail || ""}`;
  const word = (set, type, where) => `<span class="sn-word"><button type="button" class="sn-verb" data-menu="${where}" aria-expanded="${menu === where}">${set[type].verb}</button>${menu === where ? `<span class="sn-menu" role="menu">${Object.entries(set).map(([k, v]) => `<button type="button" role="menuitem" data-pick="${where}:${k}" aria-current="${k === type}">${v.verb}</button>`).join("")}${where !== "w" && S.acts.length > 1 ? `<button type="button" class="del" data-drop="${where}">прибрати</button>` : ""}</span>` : ""}</span>`;

  function render(box) {
    const acts = S.acts.map(([t, v], i) => `<span class="sn-part">${i ? (i === S.acts.length - 1 ? " і " : ", ") : ""}${word(DO, t, i)} ${input(DO[t], v, i)}</span>`).join("");
    box.innerHTML = `<div class="sn-top"><h3>Скажи одним реченням</h3><div class="sn-ex">${EXAMPLES.map(([n], i) => `<button type="button" data-ex="${i}">${n}</button>`).join("")}</div></div>
      <p class="sn-line">Коли ${word(WHEN, S.when[0], "w")} ${input(WHEN[S.when[0]], S.when[1], "w")}, ${acts}<button type="button" class="sn-add" data-add aria-label="Додати дію" title="Додати дію">+</button></p>
      <div class="sn-acts"><button type="button" class="sn-b main" data-save>Зберегти</button><button type="button" class="sn-b" data-try>Спробувати зараз</button><button type="button" class="sn-b" data-blocks>Показати блоками</button><span class="sn-note ${note[0]}" role="status">${esc(note[1])}</span></div>
      <aside class="sn-mascot"><img src="look/mascot.png" alt=""><p>Збери речення, а я зроблю з нього сценарій.<br>Торкнись слова й заміни.</p></aside>
      <div class="sn-rules">${window.SkRules ? window.SkRules.html() : ""}</div>`;
  }

  function scenario() {
    const acts = S.acts.map(([t, v]) => [t, String(v).trim()]).filter(([, v]) => v), [w, wv] = S.when;
    if (!acts.length) throw new Error("Допиши, що робити");
    const value = String(wv).trim() || (w === "daily" ? "09:00" : "");
    const nodes = [{ id: "n1", type: "start", name: "", x: 60, y: 120, params: {} }], edges = [];
    acts.forEach(([t, v], i) => {
      nodes.push({ id: "n" + (i + 2), type: DO[t].node, name: `${DO[t].verb} ${v}`.slice(0, 40), x: 60 + 240 * (i + 1), y: 120, params: DO[t].params(v) });
      edges.push({ id: "e" + (i + 1), from: "n" + (i + 1), port: "out", to: "n" + (i + 2) });
    });
    const name = (w === "phrase" && value) || `${DO[acts[0][0]].verb} ${acts[0][1]}`;
    return { name: (name[0].toUpperCase() + name.slice(1)).slice(0, 60), enabled: true, nodes, edges, triggers: { phrases: w === "phrase" && value ? [value] : [], schedule: w === "daily" ? [{ kind: "daily", time: value, weekdays: [], from: "", to: "" }] : [] } };
  }
  async function keep() { // повторне «Зберегти» оновлює той самий сценарій, а не плодить копії
    const sc = scenario();
    saved = saved ? await window.SkBackend.api("/scenarios/" + saved, { method: "PUT", body: JSON.stringify(sc) }).then(() => saved) : (await api("/scenarios", sc)).id;
    return sc;
  }

  function mount(host, refresh) {
    const box = document.createElement("section");
    box.className = "sn";
    host.prepend(box);
    render(box);
    const redraw = (focus) => { render(box); if (focus) { const f = box.querySelector(focus); if (f) f.focus({ preventScroll: true }); } };
    box.addEventListener("input", (e) => {
      const at = e.target.dataset.val; if (at == null) return;
      (at === "w" ? S.when : S.acts[+at])[1] = e.target.value;
      e.target.size = Math.max(3, (e.target.value || e.target.placeholder).length);
      note = ["", ""]; box.querySelector(".sn-note").textContent = "";
    });
    box.addEventListener("keydown", (e) => { if (e.key === "Escape" && menu != null) { e.stopPropagation(); menu = null; redraw(); } if (e.key === "Enter" && e.target.matches("input")) box.querySelector("[data-save]").click(); });
    box.addEventListener("click", async (e) => {
      e.stopPropagation(); // список під реченням теж слухає кліки
      const t = e.target.closest("button"), d = t ? t.dataset : {};
      if (d.rule) { window.SkRules.toggle(d.rule); t.setAttribute("aria-checked", window.SkRules.on(d.rule)); return; }
      if (!t) { if (menu != null) { menu = null; redraw(); } return; }
      if (d.menu != null) { const k = d.menu === "w" ? "w" : +d.menu; menu = menu === k ? null : k; return redraw(`[data-menu="${d.menu}"]`); }
      if (d.pick != null) {
        const [at, type] = d.pick.split(":"), item = at === "w" ? S.when : S.acts[+at], set = at === "w" ? WHEN : DO;
        if (set[item[0]].kind !== set[type].kind) item[1] = "";
        item[0] = type; menu = null; return redraw(`[data-val="${at}"]`);
      }
      if (d.drop != null) { S.acts.splice(+d.drop, 1); menu = null; return redraw(); }
      if ("add" in d) { if (S.acts.length < 6) S.acts.push(["say", ""]); menu = S.acts.length - 1; return redraw(); }
      if (d.ex != null) { const x = EXAMPLES[+d.ex][1]; S = { when: [...x.when], acts: x.acts.map((a) => [...a]) }; saved = null; menu = null; note = ["", ""]; return redraw(); }
      t.disabled = true;
      try {
        if ("save" in d) { await keep(); note = ["ok", "Збережено. Він у списку нижче."]; await refresh(); return; }
        if ("try" in d) { const sc = scenario(); note = ["", "Виконую…"]; redraw(); const r = await api("/scenario-drafts/run", { scenario: sc, text: "" }); note = r && r.status === "error" ? ["err", r.error || "Не вийшло"] : ["ok", "Запустив."]; return redraw(); }
        if ("blocks" in d) { await keep(); const list = await api("/scenarios"), sc = list.find((s) => s.id === saved); await refresh(); if (sc) window.SkNodes.open(sc); }
      } catch (err) { note = ["err", err.message]; redraw(); }
      finally { t.disabled = false; }
    });
  }
  window.SkSentence = { mount: (host, refresh) => { if (menu != null) menu = null; mount(host, async () => { await refresh(); }); }, reset: () => { S = fresh(); saved = null; } };
})();
