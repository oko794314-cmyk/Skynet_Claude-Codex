/* Скайнет · необруталізм: Нотатки, Протоколи (з редактором вузлів класичного вікна) і Плагіни.
   Нотатки лежать там само, де й у класичному вікні (localStorage «sk-notes8»), тож старі записи на місці. */
(() => {
  "use strict";
  const { $, $$, esc, icon, LS, api, B, toast, modal, render, go } = Neo;
  const PCOL = ["var(--butter)", "var(--lilac)", "var(--mint)", "var(--sky)", "var(--peach)", "var(--pink)"];

  /* ================= НОТАТКИ ================= */
  const NB_KEY = "sk-notes8";
  const Notes = Neo.Notes = {
    list: (() => { try { const v = JSON.parse(localStorage.getItem(NB_KEY) || "null"); if (Array.isArray(v) && v.length) return v; } catch (_) {} const demo = !window.__TAURI__ && (!/^(127\.0\.0\.1|localhost)$/.test(location.hostname) || new URLSearchParams(location.search).has("demo"));
      /* у макеті (не в справжній програмі) кілька папок мають приклади записів, щоб було видно аркуші */
      const ex = demo ? { "Ідеї": "<h3>Скайнет 2.0</h3><div>Голосова активація словом «Скайнет»</div><div>Віджет на робочий стіл</div><h3>Канал на YouTube</h3><div>Шортси з ШІ-історіями</div>", "Справи": '<div><input type="checkbox">&nbsp;Дописати реферат</div><div><input type="checkbox">&nbsp;Купити квитки в кіно</div><div><input type="checkbox" checked>&nbsp;Полити вазон</div>', "Покупки": "<ul><li>Молоко</li><li>Кава</li><li>Батарейки для мишки</li></ul>" } : {};
      return ["Загальне", "Ідеї", "Справи", "Робота", "Дім", "Покупки", "Читати", "Особисте"].map((t) => ({ t, x: ex[t] || "", at: ex[t] ? Date.now() - 36e5 : 0 })); })(),
    cur: LS.get("noteCur", 0), q: "",
    save() { try { localStorage.setItem(NB_KEY, JSON.stringify(this.list)); } catch (_) { toast("Не вдалося зберегти нотатку"); } LS.set("noteCur", this.cur); },
  };
  /* дозволяємо лише просте форматування: жодних скриптів, стилів чи посилань на чуже */
  const OK_TAGS = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "BR", "P", "DIV", "UL", "OL", "LI", "H3", "H4", "BLOCKQUOTE", "SPAN", "INPUT", "CODE", "PRE"]);
  function clean(html) {
    const tpl = document.createElement("template"); tpl.innerHTML = String(html || "");
    const walk = (node) => {
      [...node.childNodes].forEach((n) => {
        if (n.nodeType === 3) return;
        if (n.nodeType !== 1 || !OK_TAGS.has(n.tagName)) { if (n.nodeType === 1 && !/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED)$/.test(n.tagName)) { walk(n); n.replaceWith(...n.childNodes); } else n.remove(); return; }
        const keepCheck = n.tagName === "INPUT" && n.getAttribute("type") === "checkbox";
        if (n.tagName === "INPUT" && !keepCheck) { n.remove(); return; }
        const checked = keepCheck && (n.hasAttribute("checked") || n.checked);
        [...n.attributes].forEach((a) => n.removeAttribute(a.name));
        if (keepCheck) { n.setAttribute("type", "checkbox"); if (checked) n.setAttribute("checked", ""); }
        walk(n);
      });
    };
    walk(tpl.content);
    return tpl.innerHTML;
  }
  const plain = (html) => { const d = document.createElement("div"); d.innerHTML = clean(html); return d.textContent || ""; };
  const MK = ["var(--butter)", "var(--lilac)", "var(--mint)", "var(--sky)", "var(--peach)", "var(--pink)"];

  /* Нотатки як папки: аркуші визирають із папки, на ПК при наведенні розкриваються віялом.
     «+» кладе в папку новий аркуш (запис з датою), «⋯» відкриває меню. Дані ті самі (sk-notes8), класичне вікно їх бачить. */
  const blocks = (html) => {
    const d = document.createElement("div"); d.innerHTML = clean(html);
    const out = [];
    const walk = (n) => n.childNodes.forEach((c) => {
      if (c.nodeType === 3) { const t = c.textContent.trim(); if (t) out.push(t); return; }
      if (c.nodeType !== 1) return;
      if (/^(DIV|P|UL|OL|BLOCKQUOTE)$/.test(c.tagName) && [...c.children].some((k) => /^(DIV|P|LI|H3|H4|UL|OL)$/.test(k.tagName))) { walk(c); return; }
      const t = (c.textContent || "").trim(); if (t) out.push(t);
    });
    walk(d);
    return out;
  };
  const ago = (ts) => {
    if (!ts) return "ще не писав";
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return "щойно"; if (m < 60) return m + " хв тому";
    const h = Math.round(m / 60); if (h < 24) return h + " год тому";
    const d = Math.round(h / 24); return d === 1 ? "учора" : d + " дн. тому";
  };
  const plural = (n) => n % 10 === 1 && n % 100 !== 11 ? "запис" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "записи" : "записів";

  /* ================= НОТАТКИ: записник на справжніх файлах ядра =================
     З ядром нотатки лежать у теці нотаток Скайнета (SKYNET_NOTES_DIR, Markdown, та сама, куди пише агент:
     note_write / notes_list). Папка = підтека, запис = файл .md. Без ядра (макет у браузері) та сама модель
     живе в localStorage, щоб вікно працювало й без нього. */
  const NFS_KEY = "nfs1";
  const local = {
    s: null,
    load() {
      if (this.s) return this.s;
      this.s = LS.get(NFS_KEY, null);
      if (!this.s) { /* перший запуск без ядра: беремо старі нотатки вікна */
        this.s = { folders: [""], files: {} };
        Notes.list.forEach((n) => { this.s.folders.push(n.t); if (plain(n.x).trim()) this.s.files[n.t + "/Записи.md"] = { text: md.fromHtml(n.x), updated: n.at || Date.now() }; });
        this.save();
      }
      return this.s;
    },
    save() { LS.set(NFS_KEY, this.s); },
    meta(path) { const f = this.s.files[path]; const i = path.lastIndexOf("/"); return { path, folder: i < 0 ? "" : path.slice(0, i), title: path.slice(i + 1).replace(/\.md$/, ""), updated: f.updated, preview: md.preview(f.text) }; },
    uniq(folder, title) { const base = (folder ? folder + "/" : "") + title.replace(/[<>:"/\\|?*]/g, " ").trim(); let p = base + ".md", k = 2; while (this.s.files[p]) p = `${base} (${k++}).md`; return p; },
  };
  const NoteStore = {
    core: false,
    async list() {
      try { const r = await api("/notes"); this.core = true; return r; } catch (_) { this.core = false; }
      const s = local.load(), folders = {};
      s.folders.forEach((f) => { folders[f] = { name: f, count: 0, updated: 0 }; });
      const notes = Object.keys(s.files).map((p) => local.meta(p)).sort((a, b) => b.updated - a.updated);
      notes.forEach((n) => { const f = folders[n.folder] || (folders[n.folder] = { name: n.folder, count: 0, updated: 0 }); f.count++; f.updated = Math.max(f.updated, n.updated); });
      return { folders: Object.values(folders), notes };
    },
    async read(path) { if (this.core) return api("/notes/file?path=" + encodeURIComponent(path)); const s = local.load(); if (!s.files[path]) throw new Error("Такої нотатки немає"); return { ...local.meta(path), text: s.files[path].text }; },
    async save(path, text) { if (this.core) return api("/notes/file", { method: "PUT", body: JSON.stringify({ path, text }) }); const s = local.load(); s.files[path] = { text, updated: Date.now() }; local.save(); return local.meta(path); },
    async create(folder, title, text = "") { if (this.core) return api("/notes/file", { method: "POST", body: JSON.stringify({ folder, title, text }) }); const s = local.load(); const p = local.uniq(folder, title); s.files[p] = { text, updated: Date.now() }; if (!s.folders.includes(folder)) s.folders.push(folder); local.save(); return local.meta(p); },
    async rename(path, title) {
      if (this.core) return api("/notes/file/rename", { method: "POST", body: JSON.stringify({ path, title }) });
      const s = local.load(), m = local.meta(path), p = local.uniq(m.folder, title); s.files[p] = s.files[path]; delete s.files[path]; local.save(); return local.meta(p);
    },
    async trash(path) {
      if (this.core) return api("/notes/file?path=" + encodeURIComponent(path), { method: "DELETE" });
      const s = local.load(), t = "_Кошик/" + Date.now() + ".md"; s.trash = s.trash || {}; s.trash[t] = s.files[path]; delete s.files[path]; local.save(); return { trash: t };
    },
    async restore(trash, path) {
      if (this.core) return api("/notes/file/restore", { method: "POST", body: JSON.stringify({ trash, path }) });
      const s = local.load(); s.files[path] = s.trash[trash]; delete s.trash[trash]; local.save(); return local.meta(path);
    },
    async mkdir(name) { if (this.core) return api("/notes/folder", { method: "POST", body: JSON.stringify({ name }) }); const s = local.load(); if (!s.folders.includes(name)) s.folders.push(name); local.save(); return { name }; },
    async renameFolder(name, nw) {
      if (this.core) return api("/notes/folder/rename", { method: "POST", body: JSON.stringify({ name, new: nw }) });
      const s = local.load(); if (s.folders.includes(nw)) throw new Error("Тека з такою назвою вже є");
      s.folders = s.folders.map((f) => f === name ? nw : f);
      Object.keys(s.files).forEach((p) => { if (p.startsWith(name + "/")) { s.files[nw + p.slice(name.length)] = s.files[p]; delete s.files[p]; } });
      local.save(); return { name: nw };
    },
  };

  /* ---------- Markdown ↔ аркуш ---------- */
  const md = {
    esc: (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
    inline(t) {
      return this.esc(t).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/~~([^~]+)~~/g, "<s>$1</s>")
        .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>").replace(/(^|\W)_([^_\s][^_]*)_(?=\W|$)/g, "$1<i>$2</i>");
    },
    toHtml(text) {
      const out = []; let list = null;
      const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
      String(text || "").replace(/\r/g, "").split("\n").forEach((ln) => {
        let m;
        if ((m = ln.match(/^\s*[-*]\s+\[( |x|X)\]\s?(.*)$/))) { close(); out.push(`<div><input type="checkbox"${m[1] === " " ? "" : " checked"}>&nbsp;${this.inline(m[2])}</div>`); }
        else if ((m = ln.match(/^\s*[-*+]\s+(.*)$/))) { if (list !== "ul") { close(); out.push("<ul>"); list = "ul"; } out.push(`<li>${this.inline(m[1])}</li>`); }
        else if ((m = ln.match(/^\s*\d+[.)]\s+(.*)$/))) { if (list !== "ol") { close(); out.push("<ol>"); list = "ol"; } out.push(`<li>${this.inline(m[1])}</li>`); }
        else if ((m = ln.match(/^(#{1,6})\s+(.*)$/))) { close(); out.push(`<${m[1].length >= 4 ? "h4" : "h3"}>${this.inline(m[2])}</${m[1].length >= 4 ? "h4" : "h3"}>`); }
        else if ((m = ln.match(/^>\s?(.*)$/))) { close(); out.push(`<blockquote>${this.inline(m[1])}</blockquote>`); }
        else if (!ln.trim()) { close(); out.push("<div><br></div>"); }
        else { close(); out.push(`<div>${this.inline(ln)}</div>`); }
      });
      close();
      return clean(out.join(""));
    },
    inl(node) {
      let s = "";
      node.childNodes.forEach((c) => {
        if (c.nodeType === 3) { s += c.textContent.replace(/\u00a0/g, " "); return; }
        if (c.nodeType !== 1) return;
        const t = c.tagName, inner = this.inl(c);
        if (t === "BR") s += "";
        else if (t === "INPUT") s += "";
        else if (!inner.trim()) s += inner;
        else if (t === "B" || t === "STRONG") s += `**${inner}**`;
        else if (t === "I" || t === "EM") s += `*${inner}*`;
        else if (t === "S" || t === "STRIKE") s += `~~${inner}~~`;
        else if (t === "CODE") s += "`" + inner + "`";
        else s += inner;
      });
      return s;
    },
    fromHtml(html) {
      const d = document.createElement("div"); d.innerHTML = clean(html);
      const lines = [];
      const block = (c) => {
        if (c.nodeType === 3) { const t = c.textContent.replace(/\u00a0/g, " "); if (t.trim()) lines.push(t.trim()); return; }
        if (c.nodeType !== 1) return;
        const t = c.tagName;
        if (t === "H3") lines.push("## " + this.inl(c).trim());
        else if (t === "H4") lines.push("#### " + this.inl(c).trim());
        else if (t === "BLOCKQUOTE") this.inl(c).split("\n").forEach((l) => lines.push("> " + l.trim()));
        else if (t === "UL" || t === "OL") [...c.children].forEach((li, i) => lines.push((t === "OL" ? `${i + 1}. ` : "- ") + this.inl(li).trim()));
        else if ((t === "DIV" || t === "P") && [...c.children].some((k) => /^(DIV|P|UL|OL|H3|H4|BLOCKQUOTE)$/.test(k.tagName))) c.childNodes.forEach(block);
        else if (t === "DIV" || t === "P" || t === "LI" || t === "SPAN") {
          const box = c.querySelector("input[type=checkbox]");
          const txt = this.inl(c).trim();
          if (box) lines.push(`- [${box.hasAttribute("checked") || box.checked ? "x" : " "}] ${txt}`);
          else lines.push(txt);
        } else if (t === "BR") lines.push("");
        else lines.push(this.inl(c).trim());
      };
      d.childNodes.forEach(block);
      return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
    },
    preview(text) { return String(text || "").split("\n").map((l) => l.replace(/^[#>*\-\s[\]xX\d.)]+/, "").trim()).filter(Boolean).join(" ").replace(/[*_~`]+/g, "").slice(0, 160); },
  };

  const isM = () => matchMedia("(max-width:760px)").matches;
  const words = (t) => (t.match(/[\p{L}\p{N}’'-]+/gu) || []).length;
  const wPl = (n) => n % 10 === 1 && n % 100 !== 11 ? "слово" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "слова" : "слів";
  const fName = (f) => f === "" ? "Загальне" : f.split("/").pop();
  const stamp = () => new Date().toLocaleDateString("uk-UA", { day: "numeric", month: "long" }) + ", " + new Date().toTimeString().slice(0, 5).replace(":", ".");
  const NB = Neo.NoteBook = { folders: [], open(folder) { LS.set("nbFolder", folder); LS.set("nbNote", ""); LS.set("nbStage", "notes"); go("notes"); } };
  /* папки для бокового меню одразу після старту */
  setTimeout(async () => { try { const d = await NoteStore.list(); const p = LS.get("nbPins", []); NB.folders = d.folders.map((f) => ({ name: f.name, label: fName(f.name), pin: p.includes(f.name) })); dispatchEvent(new Event("nb:folders")); } catch (_) {} }, 1200);

  render.notes = (view) => { let done = null; notebook(view).then((fn) => { done = fn; }); return () => { if (done) done(); }; };

  async function notebook(view) {
    let data = { folders: [], notes: [] };
    let folder = LS.get("nbFolder", ""), notePath = LS.get("nbNote", ""), stage = LS.get("nbStage", "folders");
    const pins = () => LS.get("nbPins", []);
    view.innerHTML = `<div class="nb" data-stage="${stage}">
      <aside class="nb-side" aria-label="Папки">
        <div class="nb-side-h"><span class="nb-k">Папки</span><button class="nb-ic" id="nAdd" aria-label="Нова папка" title="Нова папка">${icon("plus")}</button></div>
        <label class="nb-q"><span class="sr">Пошук у нотатках</span>${icon("search")}<input id="nq" placeholder="Шукати" value="${esc(Notes.q)}" autocomplete="off"></label>
        <div id="nbMig"></div>
        <div id="nfTray" class="nb-tray"></div>
        <nav class="nb-folders" id="nbF"><div class="nb-none">Завантажую…</div></nav>
        <p class="nb-src" id="nbSrc"></p>
      </aside>
      <aside class="nb-list" aria-label="Записи в папці">
        <div class="nb-list-h"><button class="nb-back nb-back-l" id="nBackF">${icon("back")}<span>Папки</span></button><b id="nbName"></b><small id="nbCount"></small></div>
        <div class="nb-entries" id="nbE"></div>
        <button class="nb-addrow" id="nNew2">${icon("plus")}Новий запис</button>
      </aside>
      <main class="nb-main">
        <header class="nb-bar">
          <button class="nb-back" id="nBack">${icon("back")}<span>Записи</span></button>
          <span class="nb-crumb">Нотатки<i>/</i><b id="nbCrumb"></b></span>
          <span class="grow"></span>
          <span class="nb-saved" id="nSaved"><i></i><span>Збережено</span></span>
          <button class="nb-ic" id="nDel" aria-label="Видалити запис" title="У кошик">${icon("trash")}</button>
          <button class="nb-ask" id="nAsk" title="Спитати Ская про цей запис">${Neo.orb("sm")}<span>Спитати Ская</span></button>
          <button class="btn dark nb-new" id="nNew">${icon("plus")}<span>Запис</span></button>
        </header>
        <div class="nb-scroll" id="nbScroll"><div id="nbSheet"></div></div>
      </main>
    </div>`;
    const root = $(".nb", view), fl = $("#nbF", view), el = $("#nbE", view), sheetHost = $("#nbSheet", view);
    const setStage = (s) => { stage = s; LS.set("nbStage", s); root.dataset.stage = s; };
    let editor = null; /* {path, body, dirty, flush} */

    const inFolder = () => data.notes.filter((n) => n.folder === folder);
    const q = () => Notes.q.trim().toLowerCase();

    function paintFolders() {
      const p = pins(), qq = q();
      let list = data.folders.slice();
      if (qq) { const hit = new Set(data.notes.filter((n) => (n.title + " " + (n.preview || "")).toLowerCase().includes(qq)).map((n) => n.folder)); list = list.filter((f) => fName(f.name).toLowerCase().includes(qq) || hit.has(f.name)); }
      list.sort((a, b) => (p.includes(b.name) ? 1 : 0) - (p.includes(a.name) ? 1 : 0) || (a.name === "" ? -1 : b.name === "" ? 1 : 0) || a.name.localeCompare(b.name, "uk"));
      NB.folders = data.folders.map((f) => ({ name: f.name, label: fName(f.name), pin: p.includes(f.name) }));
      dispatchEvent(new Event("nb:folders"));
      fl.innerHTML = list.length ? list.map((f, i) => `<div class="nb-f ${f.name === folder ? "on" : ""}" role="button" tabindex="0" data-f="${esc(f.name)}" style="--c:${MK[i % MK.length]}" ${f.name === folder ? 'aria-current="true"' : ""}>
          <span class="nb-dot"></span><span class="nb-fn">${esc(fName(f.name))}${p.includes(f.name) ? `<span class="nb-pin">${icon("star")}</span>` : ""}</span>
          <span class="nb-fc">${f.count || ""}</span><button class="nb-fm" data-more="${esc(f.name)}" aria-label="Меню папки ${esc(fName(f.name))}">${icon("grip")}</button>
          <small class="nb-fsub">${f.count ? f.count + " " + plural(f.count) + " · " + ago(f.updated) : "порожньо"}</small></div>`).join("")
        : `<div class="nb-none">Нічого не знайшов</div>`;
      $$("[data-f]", fl).forEach((r) => {
        const open = () => { pickFolder(r.dataset.f); };
        r.addEventListener("click", (e) => { if (!e.target.closest("[data-more]")) open(); });
        r.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
      });
      $$("[data-more]", fl).forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); folderMenu(b.dataset.more, b); }));
      $("#nbSrc", view).textContent = NoteStore.core ? (data.root ? "Тека: " + data.root : "") : "Без ядра: нотатки поки в цьому вікні";
      if (Neo.riffle && isM() && !qq) {
        const top = list.slice(0, 8);
        Neo.riffle($("#nfTray", view), top.map((f, i) => ({ title: fName(f.name), color: MK[i % MK.length], meta: f.count ? f.count + " " + plural(f.count) : "порожньо" })), (i) => pickFolder(top[i].name));
      } else $("#nfTray", view).innerHTML = "";
    }
    function paintNotes() {
      const list = inFolder(), qq = q();
      const shown = qq ? list.filter((n) => (n.title + " " + (n.preview || "")).toLowerCase().includes(qq)) : list;
      $("#nbName", view).textContent = fName(folder); $("#nbCrumb", view).textContent = fName(folder);
      $("#nbCount", view).textContent = list.length ? list.length + " " + plural(list.length) : "порожньо";
      el.innerHTML = shown.length ? shown.map((n) => `<button class="nb-e ${n.path === notePath ? "on" : ""}" data-p="${esc(n.path)}"><b>${esc(n.title)}</b>${n.preview ? `<span>${esc(n.preview)}</span>` : `<span class="muted">Порожній запис</span>`}<small>${ago(n.updated)}</small></button>`).join("")
        : `<div class="nb-empty">${Neo.orb("mid")}<b>${qq ? "Нічого не знайшов" : "Тут ще порожньо"}</b><span>${qq ? "Спробуй інше слово." : "Натисни «Новий запис», і я поставлю дату."}</span></div>`;
      $$("[data-p]", el).forEach((b) => b.addEventListener("click", () => openNote(b.dataset.p)));
    }
    async function pickFolder(name) {
      await flush(); folder = name; LS.set("nbFolder", name);
      const first = inFolder()[0]; notePath = first ? first.path : ""; LS.set("nbNote", notePath);
      paintFolders(); paintNotes(); setStage("notes");
      if (!isM()) await openNote(notePath, true);
    }
    async function openNote(path, quiet) {
      await flush();
      notePath = path || ""; LS.set("nbNote", notePath);
      $$(".nb-e", el).forEach((x) => x.classList.toggle("on", x.dataset.p === notePath));
      if (!notePath) { editor = null; sheetHost.innerHTML = `<div class="nb-blank">${Neo.orb("xl")}<b>${inFolder().length ? "Обери запис ліворуч" : "Почни перший запис"}</b><span>Скай збереже його в теку «${esc(fName(folder))}».</span><button class="btn dark" id="nbStart">${icon("plus")}Новий запис</button></div>`; $("#nbStart", view).addEventListener("click", newEntry); $("#nDel", view).hidden = true; if (!quiet) setStage("sheet"); return; }
      let n;
      try { n = await NoteStore.read(notePath); } catch (e) { toast(e.message); notePath = ""; return openNote("", quiet); }
      $("#nDel", view).hidden = false;
      sheetHost.innerHTML = `<article class="nb-sheet" style="--tab:${MK[Math.max(0, data.folders.findIndex((f) => f.name === folder)) % MK.length]}">
        <span class="nb-ribbon" aria-hidden="true"></span>
        <div class="nb-date">${esc(fName(folder))} · ${n.updated ? "змінено " + ago(n.updated) : "новий"}</div>
        <input class="nb-title" id="nTitle" aria-label="Назва запису" maxlength="120">
        <div class="nb-tools" role="toolbar" aria-label="Форматування">
          <button class="tb" data-cmd="bold" title="Жирний (Ctrl+B)"><b>Ж</b></button>
          <button class="tb" data-cmd="italic" title="Курсив (Ctrl+I)"><i>К</i></button>
          <button class="tb" data-cmd="strikeThrough" title="Закреслити"><s>З</s></button>
          <span class="tb-sep"></span>
          <button class="tb" data-cmd="h" title="Заголовок">H</button>
          <button class="tb" data-cmd="quote" title="Цитата">❝</button>
          <button class="tb" data-cmd="insertUnorderedList" title="Список">${icon("list")}</button>
          <button class="tb" data-cmd="check" title="Пункт з галочкою">${icon("check")}</button>
        </div>
        <div class="nb-body" id="nBody" contenteditable="true" spellcheck="true" aria-label="Текст запису" data-ph="Почни писати…"></div>
        <footer class="nb-foot" id="nbFoot"></footer>
      </article>`;
      const body = $("#nBody", view), title = $("#nTitle", view), st = $("#nSaved", view);
      title.value = n.title; body.innerHTML = md.toHtml(n.text);
      const foot = () => { const w = words(body.textContent || ""); $("#nbFoot", view).textContent = w ? `${w} ${wPl(w)} · ${Math.max(1, Math.round(w / 180))} хв читання` : ""; };
      foot();
      let t = 0;
      const ed = editor = { path: notePath, dirty: false, async flush() {
        clearTimeout(t); if (!ed.dirty) return; ed.dirty = false;
        const text = md.fromHtml(body.innerHTML);
        try { const m = await NoteStore.save(ed.path, text); const x = data.notes.find((z) => z.path === ed.path); if (x) Object.assign(x, m); st.classList.remove("busy"); $("span", st).textContent = "Збережено"; } catch (e) { st.classList.add("err"); $("span", st).textContent = "Не збережено"; toast(e.message); }
      } };
      const later = () => { ed.dirty = true; st.classList.add("busy"); $("span", st).textContent = "Зберігаю"; clearTimeout(t); t = setTimeout(async () => { await ed.flush(); paintNotes(); foot(); }, 700); };
      body.addEventListener("input", later);
      body.addEventListener("click", (e) => { if (e.target.matches("input[type=checkbox]")) { e.target.toggleAttribute("checked", e.target.checked); later(); } });
      body.addEventListener("paste", (e) => { e.preventDefault(); const tx = (e.clipboardData || window.clipboardData).getData("text/plain"); document.execCommand("insertText", false, tx); });
      const ren = async () => {
        const v = title.value.trim(); if (!v || v === n.title) { title.value = n.title; return; }
        try { await ed.flush(); const m = await NoteStore.rename(ed.path, v); n.title = m.title; ed.path = notePath = m.path; LS.set("nbNote", notePath); await reload(); toast("Перейменовано"); }
        catch (e) { title.value = n.title; toast(e.message); }
      };
      title.addEventListener("blur", ren);
      title.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); body.focus(); } });
      $$("[data-cmd]", view).forEach((b) => b.addEventListener("mousedown", (e) => e.preventDefault()));
      $$("[data-cmd]", view).forEach((b) => b.addEventListener("click", () => {
        body.focus(); const c = b.dataset.cmd;
        if (c === "h") document.execCommand("formatBlock", false, document.queryCommandValue("formatBlock") === "h3" ? "div" : "h3");
        else if (c === "quote") document.execCommand("formatBlock", false, document.queryCommandValue("formatBlock") === "blockquote" ? "div" : "blockquote");
        else if (c === "check") { const sel = getSelection(); const line = sel.focusNode && (sel.focusNode.nodeType === 3 ? sel.focusNode.parentNode : sel.focusNode); if (line && line !== body && (line.textContent || "").trim()) document.execCommand("insertParagraph"); document.execCommand("insertHTML", false, '<input type="checkbox">&nbsp;'); }
        else document.execCommand(c);
        later();
      }));
      if (!quiet) setStage("sheet");
      return body;
    }
    async function flush() { if (editor) await editor.flush(); }
    async function reload() { data = await NoteStore.list(); if (!data.folders.some((f) => f.name === folder)) folder = ""; paintFolders(); paintNotes(); }
    async function newEntry() {
      await flush();
      try {
        const m = await NoteStore.create(folder, "Запис · " + stamp(), "");
        notePath = m.path; LS.set("nbNote", notePath); await reload();
        const body = await openNote(notePath); if (body) body.focus();
      } catch (e) { toast(e.message); }
    }
    function folderMenu(name, btn) {
      const isPin = pins().includes(name);
      const items = [["open", "out", "Відкрити"], ...(name ? [["rename", "edit", "Перейменувати"]] : []), ["pin", "star", isPin ? "Відкріпити" : "Закріпити вгорі"], ["ask", "chat", "Спитати Ская"]];
      const act = async (a) => {
        if (a === "open") pickFolder(name);
        else if (a === "rename") modal("Перейменувати папку", `<form class="col" id="rnF"><input class="field" id="rnI" value="${esc(fName(name))}" maxlength="60" aria-label="Назва папки"><button class="btn dark" type="submit">Зберегти</button></form>`, (m, close) => {
          const inp = $("#rnI", m); inp.select();
          $("#rnF", m).addEventListener("submit", async (e) => { e.preventDefault(); try { const r = await NoteStore.renameFolder(name, inp.value.trim()); if (folder === name) { folder = r.name; LS.set("nbFolder", folder); notePath = ""; } LS.set("nbPins", pins().map((x) => x === name ? r.name : x)); close(); await reload(); openNote(LS.get("nbNote", ""), true); } catch (er) { toast(er.message); } });
        });
        else if (a === "pin") { LS.set("nbPins", isPin ? pins().filter((x) => x !== name) : [...pins(), name]); paintFolders(); }
        else if (a === "ask") {
          const list = data.notes.filter((n) => n.folder === name); if (!list.length) return toast("Папка порожня");
          Neo.Chat.pending = `Ось записи з моєї папки нотаток «${fName(name)}»:\n\n${list.slice(0, 30).map((n) => "• " + n.title + (n.preview ? ": " + n.preview : "")).join("\n")}\n\nПідсумуй коротко і запропонуй, що зробити далі.`; go("chat");
        }
      };
      $$(".pop").forEach((p) => p.remove());
      if (isM()) {
        modal(fName(name), `<div class="list move-list">${items.map(([a, ic, l]) => `<button class="li" data-a="${a}">${icon(ic)}<span class="grow"><b>${l}</b></span></button>`).join("")}</div>`, (m, close) =>
          $$("[data-a]", m).forEach((b) => b.addEventListener("click", () => { close(); act(b.dataset.a); })));
        return;
      }
      const pop = document.createElement("div"); pop.className = "pop"; pop.setAttribute("role", "menu");
      pop.innerHTML = items.map(([a, ic, l]) => `<button role="menuitem" data-a="${a}">${icon(ic)}${l}</button>`).join("");
      document.body.appendChild(pop);
      const r = btn.getBoundingClientRect();
      pop.style.left = Math.min(innerWidth - pop.offsetWidth - 10, r.left) + "px";
      pop.style.top = (r.bottom + 6 + pop.offsetHeight > innerHeight ? r.top - pop.offsetHeight - 6 : r.bottom + 6) + "px";
      const off = (e) => { if (!pop.contains(e.target)) close(); };
      const key = (e) => { if (e.key === "Escape") close(); };
      const close = () => { pop.remove(); removeEventListener("pointerdown", off, true); removeEventListener("keydown", key); };
      setTimeout(() => { addEventListener("pointerdown", off, true); addEventListener("keydown", key); }, 0);
      $$("[data-a]", pop).forEach((b) => b.addEventListener("click", () => { close(); act(b.dataset.a); }));
      const first = pop.querySelector("button"); if (first) first.focus();
    }
    /* старі нотатки вікна (localStorage) можна один раз перенести в теку ядра */
    function migration() {
      const box = $("#nbMig", view); box.innerHTML = "";
      if (!NoteStore.core || LS.get("nbMigrated", false)) return;
      const old = Notes.list.filter((n) => plain(n.x).trim()); if (!old.length) return;
      box.innerHTML = `<div class="nb-mig"><b>Старі нотатки вікна: ${old.length}</b><span>Перенести їх у теку нотаток, щоб бачив і Скай?</span><div class="row"><button class="btn sm dark" id="migGo">Перенести</button><button class="btn sm" id="migNo">Не треба</button></div></div>`;
      $("#migNo", box).addEventListener("click", () => { LS.set("nbMigrated", true); box.innerHTML = ""; });
      $("#migGo", box).addEventListener("click", async () => {
        try { for (const n of old) { await NoteStore.mkdir(n.t); await NoteStore.create(n.t, "Записи з вікна", md.fromHtml(n.x)); } LS.set("nbMigrated", true); box.innerHTML = ""; toast(`Перенесено: ${old.length}`); await reload(); }
        catch (e) { toast(e.message); }
      });
    }

    $("#nq", view).addEventListener("input", (e) => { Notes.q = e.target.value; paintFolders(); paintNotes(); });
    $("#nAdd", view).addEventListener("click", () => modal("Нова папка", `<form class="col" id="nfF"><input class="field" id="nfI" placeholder="Напр.: Навчання" maxlength="60" aria-label="Назва папки"><button class="btn dark" type="submit">Створити</button></form>`, (m, close) => {
      const inp = $("#nfI", m); inp.focus();
      $("#nfF", m).addEventListener("submit", async (e) => { e.preventDefault(); const v = inp.value.trim(); if (!v) return; try { const r = await NoteStore.mkdir(v); close(); folder = r.name; LS.set("nbFolder", folder); notePath = ""; await reload(); setStage("notes"); openNote("", true); } catch (er) { toast(er.message); } });
    }));
    $("#nBack", view).addEventListener("click", async () => { await flush(); paintNotes(); setStage("notes"); });
    $("#nBackF", view).addEventListener("click", async () => { await flush(); setStage("folders"); });
    $("#nNew", view).addEventListener("click", newEntry);
    $("#nNew2", view).addEventListener("click", newEntry);
    $("#nDel", view).addEventListener("click", async () => {
      if (!notePath) return; await flush();
      const path = notePath, title = ($("#nTitle", view) || {}).value || "Запис";
      try {
        const r = await NoteStore.trash(path); notePath = ""; LS.set("nbNote", ""); await reload(); openNote((inFolder()[0] || {}).path || "", isM()); if (isM()) setStage("notes");
        toast(`«${title}» у кошику`, { label: "Повернути", fn: async () => { try { await NoteStore.restore(r.trash, path); await reload(); openNote(path, isM()); } catch (e) { toast(e.message); } } });
      } catch (e) { toast(e.message); }
    });
    $("#nAsk", view).addEventListener("click", () => {
      const b = $("#nBody", view); const t = b ? (b.innerText || "").trim() : ""; if (!t) return toast("Запис порожній");
      Neo.Chat.pending = `Ось мій запис «${($("#nTitle", view) || {}).value || ""}» з папки «${fName(folder)}»:\n\n${t.slice(0, 6000)}\n\nДопоможи з ним: підсумуй і запропонуй, що зробити далі.`; go("chat");
    });

    await reload();
    migration();
    if (!isM() && !notePath && inFolder()[0]) notePath = inFolder()[0].path;
    if (notePath && !data.notes.some((n) => n.path === notePath)) notePath = "";
    if (!isM() || stage === "sheet") await openNote(notePath, true);
    if (isM() && stage === "sheet" && !notePath) setStage("notes");
    return () => { if (editor && editor.dirty) editor.flush(); };
  }

  /* ================= ПРОТОКОЛИ ================= */
  /* редактор вузлів класичного вікна працює тут же: даємо йому той самий зв'язок з ядром */
  window.SkBackend = window.SkBackend || { api: (p, o) => api(p, o), get state() { return { url: B.url, token: B.token }; }, ready: Neo.ready };
  window.toast = window.toast || ((m) => toast(m));
  let nodesP = null;
  function loadNodes() {
    if (window.SkNodes) return Promise.resolve(window.SkNodes);
    if (!nodesP) nodesP = new Promise((res, rej) => { const s = document.createElement("script"); s.src = "../skynet-nodes.js"; s.onload = () => res(window.SkNodes); s.onerror = () => { nodesP = null; rej(new Error("Редактор не завантажився")); }; document.body.appendChild(s); });
    return nodesP;
  }
  async function editor(fn) {
    if (!B.online) return toast("Редактор працює, коли ядро на зв'язку");
    try { const N = await loadNodes(); await fn(N); } catch (e) { toast(e.message); }
  }
  const WDN = ["пн", "вт", "ср", "чт", "пт", "сб", "нд"];
  function trig(p) {
    const t = p.triggers || {}, out = [];
    (t.hotkeys || []).forEach((h) => out.push(`<span class="kbd">${esc(h)}</span>`));
    (t.phrases || []).slice(0, 2).forEach((h) => out.push(`<span class="say">«${esc(h)}»</span>`));
    (t.schedule || []).slice(0, 1).forEach((r) => out.push(`<span class="chip" style="height:26px;font-size:12px">${icon("clock")}${r.time ? esc(r.time) : r.every ? "кожні " + r.every + (r.unit === "hour" ? " год" : " хв") : "за розкладом"}${r.weekdays && r.weekdays.length && r.weekdays.length < 7 ? " · " + r.weekdays.map((i) => WDN[i]).join(",") : ""}</span>`));
    return out.join("") || `<span class="muted">лише вручну</span>`;
  }
  let protoFilter = "all", protoPoll = 0;
  render.protocols = (view) => {
    view.innerHTML = `<div class="row" style="margin-bottom:16px;flex-wrap:wrap;gap:10px">
        <div class="opts"><button class="opt" aria-pressed="${protoFilter === "all"}" data-f="all">Усі</button><button class="opt" aria-pressed="${protoFilter === "hk"}" data-f="hk">Хоткеї</button><button class="opt" aria-pressed="${protoFilter === "on"}" data-f="on">Увімкнені</button></div>
        <span class="grow"></span>
        <button class="btn" id="pHk">${icon("key")}Хоткей</button>
        <button class="btn y" id="pNew">${icon("plus")}Новий протокол</button></div>
      <div class="muted" style="margin:-6px 0 14px;font-size:14px">Твої ланцюжки дій без ШІ: безкоштовно і миттєво. Запуск кнопкою, фразою в чаті, клавішами або за розкладом.</div>
      <div class="grid g3" id="pg"><div class="empty">Завантажую…</div></div>`;
    $$("[data-f]", view).forEach((b) => b.addEventListener("click", () => { protoFilter = b.dataset.f; render.protocols(view); }));
    $("#pNew", view).addEventListener("click", () => editor((N) => N.create()));
    $("#pHk", view).addEventListener("click", () => editor((N) => N.createHotkey()));
    const paint = async () => {
      const all = await Neo.Protos.load(); const pg = $("#pg"); if (!pg) return;
      const list = all.filter((p) => protoFilter === "all" || (protoFilter === "hk" ? ((p.triggers || {}).hotkeys || []).length : p.enabled));
      pg.innerHTML = list.length ? list.map((p, i) => { const lr = p.last_run; const demo = String(p.id).startsWith("demo-");
        return `<article class="card proto ${p.running ? "running" : ""} ${p.enabled === false ? "off" : ""}" data-sid="${esc(p.id)}">
        <div class="top-row"><span class="ic-box" style="background:${PCOL[i % PCOL.length]}">${icon(["bolt", "proto", "star", "wand"][i % 4])}</span><h3>${esc(p.name)}</h3>
          ${demo ? "" : `<button class="toggle" data-tg aria-pressed="${!!p.enabled}" aria-label="Тригери ${esc(p.name)}" title="Тригери увімк./вимк."></button>`}</div>
        ${p.description ? `<div class="muted">${esc(p.description)}</div>` : ""}
        <div class="steps-mini">${(p.nodes || []).filter((n) => n.type !== "start" && (n.name || n.type)).slice(0, 5).map((n) => `<span class="chip" style="height:26px;font-size:12px">${esc(n.name || String(n.type).replace(/^tool:/, ""))}</span>`).join("")}${(p.nodes || []).length > 6 ? `<span class="muted">+${p.nodes.length - 6}</span>` : ""}</div>
        <div class="trig">${trig(p)}</div>
        ${lr ? `<div class="muted" style="font-size:12px">${lr.ok ? "✓" : "✕"} ${esc(lr.at ? new Date(lr.at * (lr.at < 1e12 ? 1000 : 1)).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "")}${lr.error ? " · " + esc(String(lr.error).slice(0, 60)) : ""}</div>` : ""}
        <div class="act"><button class="btn sm dark" data-run>${icon("play")}${p.running ? "Іде…" : "Запустити"}</button>${demo ? "" : `<button class="btn sm" data-ed>${icon("edit")}Змінити</button><button class="btn sm ico" data-del aria-label="Видалити">${icon("trash")}</button>`}</div>
      </article>`; }).join("") : `<div class="empty" style="grid-column:1/-1">${protoFilter === "all" ? "Ще немає протоколів. Створи перший: наприклад «Робота» відкриє всі робочі програми." : "Тут поки пусто."}</div>`;
      $$("[data-sid]", pg).forEach((card) => {
        const sid = card.dataset.sid, sc = all.find((x) => x.id === sid);
        card.querySelector("[data-run]").addEventListener("click", async () => { await Neo.Protos.run(sid); clearTimeout(protoPoll); protoPoll = setTimeout(paint, 1500); });
        const tg = card.querySelector("[data-tg]"); if (tg) tg.addEventListener("click", async () => { try { await api("/scenarios/" + encodeURIComponent(sid), { method: "PATCH", body: JSON.stringify({ enabled: !sc.enabled }) }); paint(); } catch (e) { toast(e.message); } });
        const ed = card.querySelector("[data-ed]"); if (ed) ed.addEventListener("click", () => editor((N) => N.open(sc)));
        const del = card.querySelector("[data-del]"); if (del) del.addEventListener("click", async () => {
          if (!del.dataset.arm) { del.dataset.arm = "1"; del.classList.add("r"); toast("Натисни ще раз, щоб видалити"); setTimeout(() => { delete del.dataset.arm; del.classList.remove("r"); }, 2500); return; }
          try { await api("/scenarios/" + encodeURIComponent(sid), { method: "DELETE" }); toast(`«${sc.name}» видалено`); paint(); } catch (e) { toast(e.message); }
        });
      });
      if (all.some((p) => p.running)) { clearTimeout(protoPoll); protoPoll = setTimeout(paint, 2000); }
    };
    paint();
    const onCh = () => paint(); addEventListener("sk-scenarios", onCh);
    return () => { clearTimeout(protoPoll); removeEventListener("sk-scenarios", onCh); };
  };

  /* ================= ПЛАГІНИ (вкладка Налаштувань) ================= */
  render.plugins = async (el) => {
    el.innerHTML = `<div class="muted" style="margin-bottom:12px">Плагіни дають Скайнету готові дії для програм. Кожен показує, до чого має доступ.</div><div class="grid g3" id="plg"><div class="empty">Завантажую…</div></div>`;
    let list = [];
    try { list = await api("/plugins"); } catch (e) { $("#plg", el).innerHTML = `<div class="empty" style="grid-column:1/-1">${B.online ? esc(e.message) : "Плагіни видно, коли ядро на зв'язку."}</div>`; return; }
    const paint = () => {
      $("#plg", el).innerHTML = list.map((p, i) => `<article class="card plug ${p.installed ? "" : "ghost"}" data-pid="${esc(p.id)}">
        <div class="top-row"><span class="ic-box" style="background:${PCOL[i % PCOL.length]};font:800 15px var(--head)">${esc(p.letter || p.name[0])}</span><h3>${esc(p.name)}</h3>
        ${p.installed ? `<button class="toggle" data-en aria-pressed="${!!p.enabled}" aria-label="Увімкнути ${esc(p.name)}"></button>` : ""}</div>
        <div class="muted">${esc(p.description || "")}</div>
        <div class="steps-mini">${(p.permissions || []).map((x) => `<span class="chip" style="height:24px;font-size:11px">${icon("lock")}${esc(x)}</span>`).join("")}</div>
        <div class="act">${p.installed ? `<button class="btn sm ico" data-rm aria-label="Видалити">${icon("trash")}</button>` : `<button class="btn sm y" data-in>${icon("plus")}Встановити</button>`}</div></article>`).join("");
      $$("[data-pid]", el).forEach((c) => {
        const pid = c.dataset.pid;
        const act = async (path, opts, msg) => { try { await api(path, opts); list = await api("/plugins"); paint(); toast(msg); Neo.Protos.list = []; } catch (e) { toast(e.message); } };
        const i = c.querySelector("[data-in]"); if (i) i.addEventListener("click", () => act(`/plugins/${encodeURIComponent(pid)}/install`, { method: "POST" }, "Встановлено"));
        const en = c.querySelector("[data-en]"); if (en) en.addEventListener("click", () => { const p = list.find((x) => x.id === pid); act(`/plugins/${encodeURIComponent(pid)}/enabled`, { method: "PUT", body: JSON.stringify({ enabled: !p.enabled }) }, p.enabled ? "Вимкнено" : "Увімкнено"); });
        const rm = c.querySelector("[data-rm]"); if (rm) rm.addEventListener("click", () => act(`/plugins/${encodeURIComponent(pid)}`, { method: "DELETE" }, "Видалено"));
      });
    };
    paint();
  };
})();
