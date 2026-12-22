/* Дай мені файл: перетягни файл у вікно, а тоді обери, що з ним зробити. */
(() => {
  "use strict";
  const ACTS = [
    ["Переказати коротко", "Переказати коротко: головне за кілька пунктів.", "M4 6h16M4 12h11M4 18h7"],
    ["Перекласти українською", "Переклади це українською.", "M4 5h9M8.5 3v2M11 5c-1 5-4 8-7 9M6 9c1.5 3 4 5 6 5.5M13 21l4-10 4 10M14.5 17.5h5"],
    ["Витягнути таблиці", "Витягни всі таблиці й покажи їх у чаті.", "M4 5h16v14H4zM4 10h16M10 10v9"],
    ["Спитати своє", "", "M5 5h14v11H10l-5 4z"],
  ];
  const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const isFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  const own = (e) => e.target.closest && e.target.closest("#notch, .sh-full, [data-p=shelf]"); // полиця острівця лишається своєю
  const size = (n) => (n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + " КБ" : (n / 1048576).toFixed(1) + " МБ");
  let box = null, files = [], busy = false;

  function show() {
    if (box) return;
    box = document.createElement("div");
    box.className = "skdrop";
    box.innerHTML = `<div class="skdrop-in" role="dialog" aria-label="Що зробити з файлом"><span class="skdrop-eyes" aria-hidden="true"><i><b></b></i><i><b></b></i></span><h2>Дай мені файл, далі я сам</h2><p>Відпусти тут</p><div class="skdrop-list"></div></div>`;
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-act]");
      if (b) return run(ACTS[+b.dataset.act]);
      if (e.target === box || e.target.closest("[data-x]")) hide();
    });
    document.body.append(box);
    requestAnimationFrame(() => box && box.classList.add("on"));
  }
  function hide() {
    if (!box) return;
    const el = box; box = null; files = []; busy = false;
    el.classList.remove("on"); setTimeout(() => el.remove(), 180);
  }
  function choose() {
    box.classList.add("got");
    box.querySelector("p").innerHTML = files.map((f) => `<span>${esc(f.name)} <small>${size(f.size)}</small></span>`).join("");
    box.querySelector(".skdrop-list").innerHTML = ACTS.map(([t, , d], i) => `<button type="button" data-act="${i}" style="--i:${i}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>${t}</button>`).join("") + `<button type="button" class="skdrop-x" data-x style="--i:4">Нічого</button>`;
    box.querySelector("[data-act]").focus({ preventScroll: true });
  }
  async function composer() { // чат міг ще не намалюватись
    openApp("chat");
    for (let i = 0; i < 30; i++) {
      const c = [...document.querySelectorAll(".sk-cmp")].find((x) => x.offsetParent);
      if (c) return c;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("Чат не відкрився");
  }
  async function run([, ask]) {
    if (busy) return;
    busy = true;
    try {
      // далі все робить поле чату: показує файли, читає й надсилає їх так само, як прикріплені вручну
      const c = await composer(), ta = c.querySelector("textarea"), dt = new DataTransfer();
      files.forEach((f) => dt.items.add(f));
      hide();
      if (ask) { ta.value = ask; ta.dispatchEvent(new Event("input", { bubbles: true })); }
      c.querySelector(".sk-card").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
      await new Promise((r) => setTimeout(r, 250));
      if (ask) c.querySelector(".sk-act").click(); else ta.focus();
    } catch (err) {
      busy = false;
      if (box) { box.querySelector("h2").textContent = "Не вийшло"; box.querySelector("p").textContent = err.message; }
    }
  }

  // без preventDefault WebView відкрив би кинутий файл замість застосунку
  addEventListener("dragenter", (e) => { if (isFiles(e) && !own(e)) { e.preventDefault(); show(); } }, true);
  addEventListener("dragover", (e) => {
    if (!isFiles(e)) return;
    e.preventDefault();
    if (!box) return;
    e.stopPropagation();
    box.style.setProperty("--x", Math.max(-1, Math.min(1, (e.clientX / innerWidth - 0.5) * 2)).toFixed(2));
    box.style.setProperty("--y", Math.max(-1, Math.min(1, (e.clientY / innerHeight - 0.4) * 2)).toFixed(2));
  }, true);
  addEventListener("dragleave", (e) => { if (box && !files.length && !e.relatedTarget) hide(); }, true);
  addEventListener("drop", (e) => {
    if (!isFiles(e)) return;
    e.preventDefault();
    if (!box || own(e)) return hide();
    e.stopPropagation();
    files = [...e.dataTransfer.files].slice(0, 6);
    if (files.length) choose(); else hide();
  }, true);
  addEventListener("keydown", (e) => { if (box && e.key === "Escape") { e.stopPropagation(); hide(); } }, true);
})();
