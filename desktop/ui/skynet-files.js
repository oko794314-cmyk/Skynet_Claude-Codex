/* Skynet: файли в чаті. Картки файлів, які віддає агент (file_attach), і панель перегляду праворуч:
   текст і код, звіти Word/Excel, HTML-сторінка (можна клікати), зображення, PDF, відео та аудіо. Кілька файлів — вкладками. */
(() => {
  "use strict";
  const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const svg = (d, s = 16) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const IC = {
    file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4-4L5 21"/>',
    code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
    html: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    sheet: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M3 15h18M9 3v18"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    down: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14"/>',
  };
  const iconFor = (a) => ({ image: IC.image, html: IC.html, text: IC.code, document: a.name.endsWith(".xlsx") ? IC.sheet : IC.file }[a.kind] || IC.file);
  const size = (n) => (n < 1024 ? n + " Б" : n < 1048576 ? Math.round(n / 1024) + " КБ" : (n / 1048576).toFixed(1) + " МБ");
  const api = (p, o) => window.SkBackend.api(p, o);

  const css = document.createElement("style");
  css.textContent = `
.skf-card{align-self:flex-start;display:flex;align-items:center;gap:10px;max-width:min(360px,92%);padding:8px 12px 8px 9px;border-radius:12px;border:1px solid var(--line);background:color-mix(in srgb,var(--ink) 5%,transparent);color:var(--ink);cursor:pointer;font:inherit;text-align:left;transition:background .2s,border-color .2s,transform .15s;animation:agIn .28s ease both}
.skf-card:hover{background:color-mix(in srgb,var(--ink) 9%,transparent);border-color:color-mix(in srgb,var(--acc) 45%,var(--line))}.skf-card:active{transform:scale(.985)}
.skf-card .ic{width:30px;height:30px;border-radius:9px;display:grid;place-items:center;background:color-mix(in srgb,var(--acc) 16%,transparent);color:var(--acc);flex:none}
.skf-card b{display:block;font-size:12.5px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:230px}
.skf-card small{color:var(--mut);font-size:11px}
#skPrev{position:fixed;top:56px;right:14px;bottom:14px;width:min(500px,44vw);z-index:90;display:flex;flex-direction:column;border-radius:16px;border:1px solid var(--line);background:var(--surf);box-shadow:0 20px 60px rgba(0,0,0,.35);color:var(--ink);
  transform:translateX(24px) scale(.98);opacity:0;pointer-events:none;transition:transform .34s cubic-bezier(.2,.9,.25,1),opacity .24s ease;overflow:hidden}
#skPrev.on{transform:none;opacity:1;pointer-events:auto}
#skPrev .tabs{display:flex;align-items:center;gap:2px;padding:8px 8px 0;overflow-x:auto;scrollbar-width:none;flex:none}
#skPrev .tab{display:flex;align-items:center;gap:6px;max-width:170px;padding:6px 8px 6px 10px;border-radius:9px 9px 0 0;font-size:12px;color:var(--mut);cursor:pointer;border:0;background:none;transition:background .2s,color .2s}
#skPrev .tab span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#skPrev .tab.cur{background:color-mix(in srgb,var(--ink) 7%,transparent);color:var(--ink)}
#skPrev .tab i{display:grid;place-items:center;width:16px;height:16px;border-radius:5px;opacity:.6;font-style:normal}#skPrev .tab i:hover{background:color-mix(in srgb,var(--ink) 14%,transparent);opacity:1}
#skPrev .bar{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--ink) 4%,transparent);flex:none}
#skPrev .bar b{flex:1;min-width:0;font-size:12.5px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#skPrev .bar button{display:grid;place-items:center;width:28px;height:28px;border-radius:8px;border:0;background:none;color:var(--ink);cursor:pointer;transition:background .2s}
#skPrev .bar button:hover{background:color-mix(in srgb,var(--ink) 11%,transparent)}
#skPrev .body{flex:1;min-height:0;overflow:auto;position:relative}
#skPrev pre{margin:0;padding:16px 18px;font:12.5px/1.6 ui-monospace,Consolas,monospace;white-space:pre-wrap;word-break:break-word}
#skPrev pre.doc{font:13.5px/1.7 inherit;font-family:inherit}
#skPrev iframe{position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff;animation:agIn .3s ease both}
#skPrev img,#skPrev video{display:block;max-width:100%;margin:0 auto;padding:12px;animation:agIn .3s ease both}
#skPrev .empty{padding:40px 20px;text-align:center;color:var(--mut);font-size:13px}
#skPrev .load{position:absolute;left:0;right:0;top:0;height:2px;background:var(--acc);transform-origin:left;animation:skfLoad 1s ease-in-out infinite}
@keyframes skfLoad{0%{transform:scaleX(0)}60%{transform:scaleX(1)}100%{transform:scaleX(1);opacity:0}}`;
  document.head.append(css);

  const panel = document.createElement("aside");
  panel.id = "skPrev"; panel.setAttribute("aria-label", "Перегляд файлу");
  panel.innerHTML = '<div class="tabs"></div><div class="bar"><b></b><button data-dl title="Завантажити">' + svg(IC.down) + '</button><button data-close title="Закрити">' + svg(IC.x) + '</button></div><div class="body"></div>';
  document.body.append(panel);
  const tabsEl = panel.querySelector(".tabs"), titleEl = panel.querySelector(".bar b"), bodyEl = panel.querySelector(".body");

  const tabs = []; // {att, blobUrl?}
  let cur = -1, token = 0;

  async function blobOf(att) {
    const r = await window.SkBackend.blob("/attachments/" + att.id);
    return r;
  }
  function drawTabs() {
    tabsEl.innerHTML = tabs.map((t, i) => `<button class="tab${i === cur ? " cur" : ""}" data-t="${i}" title="${esc(t.att.name)}">${svg(iconFor(t.att), 14)}<span>${esc(t.att.name)}</span><i data-x="${i}">${svg(IC.x, 11)}</i></button>`).join("");
  }
  async function render() {
    const t = tabs[cur]; if (!t) return;
    const my = ++token, a = t.att;
    titleEl.textContent = a.name + " · " + size(a.size);
    bodyEl.innerHTML = '<div class="load"></div>';
    try {
      if (a.kind === "image" || a.kind === "video" || a.kind === "audio" || a.kind === "pdf" || a.kind === "html") {
        const blob = await blobOf(a); if (my !== token) return;
        const url = t.url || (t.url = URL.createObjectURL(blob));
        bodyEl.innerHTML = a.kind === "image" ? `<img src="${url}" alt="${esc(a.name)}">`
          : a.kind === "video" ? `<video src="${url}" controls></video>` : a.kind === "audio" ? `<audio src="${url}" controls style="margin:24px;width:calc(100% - 48px)"></audio>`
          : a.kind === "pdf" ? `<iframe src="${url}" title="${esc(a.name)}"></iframe>`
          : `<iframe sandbox="allow-scripts allow-forms allow-popups allow-modals" src="${url}" title="${esc(a.name)}"></iframe>`; // без allow-same-origin: сторінка не бачить ні токена, ні API
      } else {
        const r = await api("/attachments/" + a.id + "/text"); if (my !== token) return;
        bodyEl.innerHTML = r.text ? `<pre class="${a.kind === "document" ? "doc" : ""}">${esc(r.text)}</pre>` : `<div class="empty">Для цього типу файлу немає перегляду.<br>Його можна завантажити.</div>`;
      }
    } catch (e) { if (my === token) bodyEl.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }
  function open(att) {
    let i = tabs.findIndex((t) => t.att.id === att.id);
    if (i < 0) { tabs.push({ att }); i = tabs.length - 1; }
    cur = i; drawTabs(); panel.classList.add("on"); render();
  }
  function closeTab(i) {
    const t = tabs.splice(i, 1)[0]; if (t && t.url) URL.revokeObjectURL(t.url);
    if (!tabs.length) { cur = -1; panel.classList.remove("on"); bodyEl.innerHTML = ""; drawTabs(); return; }
    cur = Math.min(cur > i ? cur - 1 : cur, tabs.length - 1); drawTabs(); render();
  }
  panel.addEventListener("click", async (e) => {
    const x = e.target.closest("[data-x]"); if (x) { e.stopPropagation(); return closeTab(+x.dataset.x); }
    const t = e.target.closest("[data-t]"); if (t) { cur = +t.dataset.t; drawTabs(); return render(); }
    if (e.target.closest("[data-close]")) { tabs.splice(0).forEach((q) => q.url && URL.revokeObjectURL(q.url)); cur = -1; panel.classList.remove("on"); return; }
    if (e.target.closest("[data-dl]") && tabs[cur]) {
      const a = tabs[cur].att, blob = await blobOf(a), link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: a.name });
      document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    }
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && panel.classList.contains("on") && !e.target.closest("input,textarea")) panel.querySelector("[data-close]").click(); });

  function card(att) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "skf-card";
    b.innerHTML = `<span class="ic">${svg(iconFor(att), 16)}</span><span><b>${esc(att.name)}</b><small>${size(att.size)} · відкрити праворуч</small></span>`;
    b.addEventListener("click", () => open(att));
    return b;
  }

  async function upload(file) {
    const b = window.SkBackend; await b.ready;
    const r = await fetch(b.state.url + "/attachments/upload?name=" + encodeURIComponent(file.name), { method: "POST", headers: { Authorization: "Bearer " + b.state.token }, body: file });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error((j && j.error && j.error.message) || "Не вдалося завантажити файл");
    return j;
  }

  window.SkFiles = { card, open, upload };
})();
