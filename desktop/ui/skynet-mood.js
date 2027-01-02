/* Вісім нових екранів за прев'ю: пам'ять, музика, свічка, «що глянути», «покажи раз», тиждень, капсула часу, лінза.
   Розкладка в координатах прев'ю (1440×900), дані лише справжні. */
(function () {
  "use strict";
  if (!document.getElementById("home") || !document.getElementById("dock")) return;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const api = (p, o) => window.SkBackend.api(p, o);
  const send = (p, method, body) => api(p, { method, body: body ? JSON.stringify(body) : undefined });
  const say = (m) => { try { toast(m); } catch (_) {} };
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } };
  const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const svg = (d, cls = "i") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const openUrl = (url) => send("/system/open-url", "POST", { url }).catch((e) => say(e.message));
  const toChat = (text) => {
    close(); openApp("chat");
    setTimeout(() => { const t = [...document.querySelectorAll(".sk-cmp textarea")].find((x) => x.offsetParent); if (t) { t.value = text; t.dispatchEvent(new Event("input", { bubbles: true })); t.focus(); } }, 400);
  };
  const two = (n) => String(n).padStart(2, "0");
  const mmss = (s) => two(Math.floor(s / 60)) + ":" + two(Math.floor(s % 60));
  const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 > 20) ? few : many);
  const MASCOT = (x, y, s) => `<img class="masc" src="look/mascot.png" alt="" style="left:${x}px;top:${y}px;width:${s}px;height:${s}px">`;

  /* ---------- сторінка-хазяїн ---------- */
  let box = null, now = "", timers = [], offs = [], wasActive = "";
  const every = (ms, fn) => timers.push(setInterval(fn, ms));
  const on = (t, e, fn, o) => { t.addEventListener(e, fn, o); offs.push(() => t.removeEventListener(e, fn, o)); };
  const later = (fn) => offs.push(fn);
  const active = () => { const w = typeof WINS !== "undefined" && WINS.find((x) => x.main); return w ? w.active : ""; };
  function close() {
    if (!box) return;
    const b = box; box = null; now = "";
    timers.forEach(clearInterval); timers = []; offs.forEach((f) => f()); offs = [];
    document.body.classList.remove("md8-on"); b.classList.add("out"); setTimeout(() => b.remove(), 200);
  }
  function fit() {
    if (!box) return;
    const st = box.querySelector(".md8-st"), w = st.classList.contains("full") ? 1440 : 1172;
    const s = Math.min(box.clientWidth / w, box.clientHeight / 900);
    st.style.width = w + "px"; st.style.transform = `scale(${s}) translate(-50%,-50%)`; box.dataset.s = s;
  }
  function open(k) {
    const page = PAGES[k]; if (!page) return;
    if (now === k) return;
    close();
    if (window.SkViews) SkViews.close();
    box = document.createElement("div"); box.id = "md8"; box.className = page.cls;
    box.innerHTML = `<div class="md8-st${page.full ? " full" : ""}"><div class="md8-in"></div></div>`;
    document.body.append(box); document.body.classList.add("md8-on");
    now = k; wasActive = active(); fit();
    on(window, "resize", fit);
    const ro = new ResizeObserver(fit); ro.observe(box); later(() => ro.disconnect());
    on(window, "keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault(); e.stopImmediatePropagation();
      const pop = box.querySelector(".pop");
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && box.contains(e.target)) e.target.blur(); else if (pop) pop.remove(); else close();
    }, true);
    every(400, () => { if (active() !== wasActive || document.querySelector(".lv-view:not(.out), .skn.on")) close(); });
    const el = box.querySelector(".md8-in");
    Promise.resolve(page.mount(el)).catch((e) => { el.innerHTML = `<h1>Не вийшло відкрити</h1><div class="sub">${esc(e.message)}</div>`; });
  }
  const alive = (el) => box && box.contains(el);

  /* ================= пам'ять ================= */
  const CATS = [
    ["Люди", /(друг|подруг|мама|мати|тато|батьк|брат|сестр|дівчин|хлоп|колег|звати|дружин|чоловік)/i, [1080, 250], [[1210, 170], [1090, 385], [1260, 300], [1040, 130]]],
    ["Ігри", /(гра[єтюв]|ігр|cs ?2|counter|steam|dota|майнкрафт|minecraft|катсцен)/i, [960, 560], [[820, 665], [1085, 640], [960, 725], [1220, 700]]],
    ["Навчання", /(навча|школ|універ|есе|сесі|урок|курс|іспит|вчит)/i, [620, 250], [[500, 165], [470, 300], [380, 220], [600, 130]]],
    ["Звички", /(ляга|прокида|п['’ʼ]?є|чай|кава|зазвичай|щодня|щоранку|щовеч|любить|не любить|звик)/i, [640, 520], [[475, 470], [520, 640], [390, 560], [640, 690]]],
    ["Інше", /./, [850, 175], [[730, 110], [980, 105], [850, 70], [1000, 200]]],
  ];
  async function memory(el) {
    let facts = [], picked = null, view = read("sk-mm-view", "stars");
    const load = async () => { facts = (await api("/agent/memory")) || []; };
    await load();
    if (!alive(el)) return;
    const cat = (t) => CATS.findIndex((c) => c[1].test(t));
    const short = (t) => (t.length > 24 ? t.slice(0, 23) + "…" : t);
    function draw() {
      const groups = CATS.map(() => []); facts.forEach((f) => groups[cat(f.text)].push(f));
      const used = CATS.map((c, i) => i).filter((i) => i < 4 || groups[i].length);
      let lines = "", stars = "", n = 0;
      const star = (x, y, r, label, attrs = "", cls = "") => `<button class="star ${cls}" style="left:${x}px;top:${y}px;--r:${r}px;animation-delay:${n++ * 25}ms" ${attrs}><i></i><span>${esc(label)}</span></button>`;
      const line = (a, b, on_) => `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" class="${on_ ? "on" : ""}"/>`;
      for (const i of used) {
        const [name, , at, leaves] = CATS[i], list = groups[i];
        lines += line([840, 400], at, list.some((f) => f.id === picked));
        stars += star(at[0], at[1], 24, name, `data-cat="${i}"`, "hub");
        list.slice(-4).forEach((f, k) => { lines += line(at, leaves[k], f.id === picked); stars += star(leaves[k][0], leaves[k][1], 14, short(f.text), `data-fact="${f.id}"`, f.id === picked ? "on" : ""); });
        if (list.length > 4) stars += `<button class="a" data-all style="left:${at[0] + 30}px;top:${at[1] - 12}px;color:#BBA0DC;font-size:14px">ще ${list.length - 4}</button>`;
      }
      const body = view === "files"
        ? `<div class="files">${facts.slice().reverse().map((f) => `<button class="file" data-fact="${f.id}"><b>${CATS[cat(f.text)][0]}</b><span>${esc(f.text)}</span></button>`).join("") || '<p style="color:#AA9D8D">Поки порожньо.</p>'}</div>`
        : `<svg class="lines" width="1440" height="900">${lines}</svg>${star(840, 400, 38, "Ти", "data-you", "hub")}${stars}`;
      const f = facts.find((x) => x.id === picked);
      el.innerHTML = `<h1>Що я знаю про тебе</h1><div class="seg"><button data-view="stars" aria-pressed="${view === "stars"}">Зірки</button><button data-view="files" aria-pressed="${view === "files"}">Файли</button></div>${body}
        <div class="a foot">${facts.length ? "☆&nbsp; Прибрав зірку, і я це забув." : "Я ще нічого про тебе не знаю. Розкажи в чаті або додай сам."}&nbsp;&nbsp;<button class="btn" data-add>+ Додати</button></div>
        ${f ? `<div class="pop panel" style="left:1150px;top:404px;width:256px;border-color:#6D578B"><b style="font-size:20px">${CATS[cat(f.text)][0]}</b><p style="font-size:15px;line-height:23px;color:#D3C3B2;overflow-wrap:anywhere;max-height:200px;overflow:auto">${esc(f.text)}</p><div style="display:flex;gap:8px"><button class="btn" data-edit>Виправити</button><button class="btn" data-del aria-label="Забути" title="Забути">${svg("M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12")}</button></div></div>` : ""}`;
    }
    function form(title, value, done) {
      el.querySelector(".pop")?.remove();
      const p = document.createElement("form"); p.className = "pop panel"; p.style.cssText = "left:620px;top:330px;width:440px";
      p.innerHTML = `<b style="font-size:20px">${title}</b><textarea rows="4" maxlength="500" required style="width:100%;margin:14px 0;resize:none" placeholder="Наприклад: п'є чай, а не каву"></textarea><div style="display:flex;gap:8px"><button class="btn p">Зберегти</button><button class="btn" type="button" data-no>Скасувати</button></div>`;
      el.append(p); const t = p.querySelector("textarea"); t.value = value; t.focus();
      p.querySelector("[data-no]").onclick = () => p.remove();
      p.onsubmit = async (e) => { e.preventDefault(); if (!t.value.trim()) return; try { await done(t.value.trim()); await load(); draw(); } catch (err) { say(err.message); } };
    }
    el.onclick = async (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.view) { view = b.dataset.view; keep("sk-mm-view", view); picked = null; return draw(); }
      if (b.dataset.fact) { picked = +b.dataset.fact; return draw(); }
      if ("all" in b.dataset || b.dataset.cat) { if ("all" in b.dataset) { view = "files"; draw(); } return; }
      if ("add" in b.dataset) return form("Що мені запам'ятати?", "", (text) => send("/agent/memory", "POST", { text }));
      const f = facts.find((x) => x.id === picked); if (!f) return;
      if ("edit" in b.dataset) return form("Виправити", f.text, (text) => send("/agent/memory/" + f.id, "PUT", { text }));
      if ("del" in b.dataset) {
        if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = "Точно забути?"; return; }
        try { await send("/agent/memory/" + f.id, "DELETE"); picked = null; await load(); draw(); } catch (err) { say(err.message); }
      }
    };
    draw();
  }

  /* ================= музика ================= */
  const MOODS = [["Нічний lo-fi", "добірка на YouTube", "linear-gradient(150deg,#8FB7DA,#2D3B52)"], ["Тиха класика", "добірка на YouTube", "linear-gradient(150deg,#CFB8EC,#4B3563)"], ["Бадьорий мікс", "добірка на YouTube", "linear-gradient(150deg,#9CC7A0,#2C4433)"]];
  function music(el) {
    let track = null, angle = 0, last = performance.now(), raf = 0, drag = null, coverUrl = "", key = "", busy = false;
    el.innerHTML = `<h1 data-title>Зараз тиша</h1><div class="sub" data-sub></div>
      <svg class="a ring" width="1440" height="900" fill="none"><circle cx="640" cy="450" r="320" stroke="#3A2E27" stroke-width="7"/><circle data-arc cx="640" cy="450" r="320" stroke="#F0B486" stroke-width="7" stroke-linecap="round" stroke-dasharray="0 2011" transform="rotate(-90 640 450)"/><circle data-dot cx="640" cy="130" r="13" fill="#FFF3E4" opacity="0"/></svg>
      <div class="disc" style="left:348px;top:158px;margin:0" title="Крути, щоб перемкнути пісню"><div class="label"><b></b><i></i><span></span></div></div>
      <svg class="a arm" width="1440" height="900" fill="none" style="transform-origin:972px 180px"><circle cx="972" cy="180" r="40" fill="#2A211C" stroke="#57493D"/><circle cx="972" cy="180" r="17" fill="#C9BBAA"/><path d="M972 180L950 430L866 516" stroke="#D9CBBB" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/><rect x="826" y="505" width="62" height="34" rx="11" fill="#F0B486" transform="rotate(-45 857 522)"/></svg>
      <div class="panel ctl" style="left:470px"><button data-do="prev" aria-label="Попередня">${svg("M6 5v14M18 6l-9 6 9 6z")}</button><button class="pp" data-do="toggle" aria-label="Пуск чи пауза"></button><button data-do="next" aria-label="Наступна">${svg("M18 5v14M6 6l9 6-9 6z")}</button><button class="like" aria-label="Подобається">${svg("M12 20S4 15 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11z")}</button></div>
      <div class="a other"></div>`;
    const q = (s) => el.querySelector(s), disc = q(".disc"), liked = () => read("sk-mu-liked", []);
    const name = () => (track ? track.title + (track.artist ? " · " + track.artist : "") : "");
    function other() {
      const recent = read("sk-mu-recent", []).filter((r) => !track || r.t !== track.title).slice(0, 3);
      const rows = [...recent.map((r, i) => [r.t, r.a || "слухав нещодавно", MOODS[i][2]]), ...MOODS].slice(0, 3);
      q(".other").innerHTML = `<h3>Постав іншу</h3>${rows.map(([t, a, c]) => `<button data-find="${esc(t + (a.includes("YouTube") || a.startsWith("слухав") ? "" : " " + a))}"><i style="--c:${c}">${svg("M8 5l11 7-11 7z")}</i><span><b>${esc(t)}</b><small>${esc(a)}</small></span></button>`).join("")}`;
    }
    function paint() {
      const playing = !!(track && track.playing);
      el.parentElement.parentElement.classList.toggle("playing", playing);
      q("[data-title]").textContent = track ? (track.title.length > 34 ? track.title.slice(0, 33) + "…" : track.title) : "Зараз тиша";
      q("[data-sub]").textContent = track ? (track.artist ? track.artist + " · " : "") + "Крути платівку праворуч чи ліворуч, щоб перемкнути пісню" : "Увімкни пісню в плеєрі чи браузері, і платівка закрутиться";
      q(".label b").textContent = track ? track.title : "SkyNet";
      q(".label span").textContent = track ? mmss(track.position_s || 0) : "--:--";
      q(".pp").innerHTML = svg(playing ? "M9 6v12M15 6v12" : "M8 5l11 7-11 7z");
      q(".like").setAttribute("aria-pressed", !!track && liked().includes(name()));
      const share = track && track.duration_s ? Math.min(1, (track.position_s || 0) / track.duration_s) : 0, a = share * Math.PI * 2;
      q("[data-arc]").setAttribute("stroke-dasharray", `${share * 2011} 2011`);
      const dot = q("[data-dot]"); dot.setAttribute("opacity", share ? 1 : 0); dot.setAttribute("cx", 640 + 320 * Math.sin(a)); dot.setAttribute("cy", 450 - 320 * Math.cos(a));
    }
    async function poll() {
      if (busy || document.hidden) return; busy = true;
      try {
        const t = await api("/system/media"); if (!alive(el)) return;
        track = t && t.title ? t : null;
        const k = name();
        if (k !== key) {
          key = k;
          if (track) keep("sk-mu-recent", [{ t: track.title, a: track.artist }, ...read("sk-mu-recent", []).filter((r) => r.t !== track.title)].slice(0, 6));
          const lab = q(".label"); lab.style.backgroundImage = ""; lab.classList.remove("cov");
          if (coverUrl) URL.revokeObjectURL(coverUrl); coverUrl = "";
          if (track && track.has_cover) window.SkBackend.blob("/system/media-cover").then((b) => { if (!alive(el) || key !== k) return; coverUrl = URL.createObjectURL(b); lab.style.backgroundImage = `url(${coverUrl})`; lab.classList.add("cov"); }).catch(() => {});
          other();
        }
        paint();
      } catch (_) {} finally { busy = false; }
    }
    const spin = (t) => {
      if (track && track.playing && !drag) { angle += Math.min(0.05, (t - last) / 1000) * 60; disc.style.transform = `rotate(${angle}deg)`; }
      last = t; raf = requestAnimationFrame(spin);
    };
    raf = requestAnimationFrame(spin); later(() => cancelAnimationFrame(raf)); later(() => coverUrl && URL.revokeObjectURL(coverUrl));
    const act = (a) => send("/system/media/" + a, "POST").then(() => setTimeout(poll, 500)).catch((e) => say(e.message));
    const at = (e) => { const r = disc.getBoundingClientRect(); return Math.atan2(e.clientY - r.y - r.height / 2, e.clientX - r.x - r.width / 2) * 180 / Math.PI; };
    disc.onpointerdown = (e) => { drag = { a: at(e), turned: 0 }; disc.setPointerCapture(e.pointerId); };
    disc.onpointermove = (e) => { if (!drag) return; const a = at(e); let d = a - drag.a; if (d > 180) d -= 360; if (d < -180) d += 360; drag.a = a; drag.turned += d; angle += d; disc.style.transform = `rotate(${angle}deg)`; };
    disc.onpointerup = disc.onpointercancel = () => { if (!drag) return; const t = drag.turned; drag = null; if (Math.abs(t) > 70) act(t > 0 ? "next" : "prev"); };
    el.onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.do) return act(b.dataset.do);
      if (b.classList.contains("like")) { if (!track) return say("Зараз нічого не грає"); const l = liked(), n = name(); keep("sk-mu-liked", l.includes(n) ? l.filter((x) => x !== n) : [...l, n]); return paint(); }
      if (b.dataset.find) openUrl("https://www.youtube.com/results?search_query=" + encodeURIComponent(b.dataset.find));
    };
    other(); paint(); poll(); every(1000, poll);
  }

  /* ================= свічка ================= */
  const MARKS = [[20, "20 хв"], [15, "15"], [10, "10"], [5, "5"], [3, "перерва"]];
  let candle = read("sk-candle", { name: "", total: 1200, end: 0, left: 1200 });
  const lit = () => candle.end > Date.now();
  const left = () => (lit() ? Math.ceil((candle.end - Date.now()) / 1000) : candle.left);
  const stash = () => keep("sk-candle", candle);
  setInterval(() => { if (candle.end && candle.end <= Date.now()) { candle.end = 0; candle.left = candle.total; stash(); say("Свічка догоріла. Час перепочити."); dispatchEvent(new Event("sk-candle")); } }, 500);

  // звуки складаються з шуму прямо тут: жодних файлів і мережі
  const SOUNDS = { rain: ["Дощ", "M7 15a4 4 0 0 1 0-8 5 5 0 0 1 10 1 3.500 3.500 0 0 1 0 7M9 17v3M12 17v4M15 17v3"], fire: ["Камін", "M12 3c1 4 6 5 6 11a6 6 0 0 1-12 0c0-3 2-4 2-6 2 1 3 2 3 3 1-2 1-5 1-8z"], cafe: ["Кав'ярня", "M5 9h12v7a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM17 11h1a2.500 2.500 0 0 1 0 5h-1M8 3v3M11 3v3M14 3v3"] };
  let ac = null; const playing = {}, levels = read("sk-candle-snd", { rain: 0, fire: 0, cafe: 0 });
  function sound(kind, level) {
    let s = playing[kind];
    if (!level) { if (s) { s.stop(); delete playing[kind]; } return; }
    ac = ac || new AudioContext(); ac.resume();
    if (!s) {
      const n = ac.sampleRate * 4, buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      let brown = 0;
      for (let i = 0; i < n; i++) {
        const w = Math.random() * 2 - 1; brown = (brown + 0.02 * w) / 1.02;
        d[i] = kind === "rain" ? w * 0.35 : kind === "fire" ? brown * 2.2 + (Math.random() < 0.00018 ? w * 0.9 : 0) : brown * 3 * (0.7 + 0.3 * Math.sin((i / n) * Math.PI * 14) * Math.sin((i / n) * Math.PI * 6));
      }
      const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      src.buffer = buf; src.loop = true; f.type = kind === "cafe" ? "bandpass" : "lowpass"; f.frequency.value = kind === "rain" ? 3200 : kind === "fire" ? 2400 : 520;
      src.connect(f).connect(g).connect(ac.destination); src.start();
      s = playing[kind] = { g, stop: () => { src.stop(); g.disconnect(); } };
    }
    s.g.gain.value = (level / 100) * 0.5;
  }
  function focus_(el) {
    let mic = null;
    el.innerHTML = `<div class="glow a" style="left:460px;top:80px;width:520px;height:520px;background:radial-gradient(closest-side,rgba(255,196,130,.32),transparent)"></div>
      <svg class="a" width="1440" height="900" fill="none" style="left:0;top:0"><defs><linearGradient id="cdw" x1="0" x2="1"><stop offset="0" stop-color="#C9A07A"/><stop offset=".45" stop-color="#FBE9D2"/><stop offset="1" stop-color="#B88762"/></linearGradient><linearGradient id="cdf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFA94D"/><stop offset=".5" stop-color="#FFDC9A"/><stop offset="1" stop-color="#FFF7E6"/></linearGradient></defs>
        <rect y="742" width="1440" height="158" fill="#2E201B"/><ellipse cx="720" cy="772" rx="230" ry="30" fill="#1E1511"/><ellipse cx="720" cy="760" rx="196" ry="26" fill="#8A6047"/><ellipse cx="720" cy="754" rx="176" ry="20" fill="#5E3F30"/>
        <rect data-wax x="625" y="390" width="190" height="360" rx="14" fill="url(#cdw)"/>
        <g data-top><ellipse cx="720" cy="390" rx="95" ry="19" fill="#FFF3DE"/><ellipse cx="720" cy="393" rx="66" ry="11" fill="#F6C995"/><path d="M634 396c0 30 12 46 12 90a8 8 0 0 1-16 0z" fill="#FFF0D8"/><path d="M720 390V352" stroke="#3A241A" stroke-width="6" stroke-linecap="round"/></g>
        <g data-fl><path class="flame" d="M720 188c14 44 48 76 48 118a48 50 0 0 1-96 0c0-42 34-74 48-118z" fill="url(#cdf)"/></g></svg>
      <input class="a what" maxlength="40" placeholder="Над чим сидиш?" aria-label="Над чим сидиш" style="left:110px;top:244px">
      <div class="a time"></div><div class="a say"></div>
      <div class="a acts"><button class="btn" data-fire></button><button class="btn p" data-more>Ще 10 хвилин</button><button class="btn" data-mic hidden></button></div>
      ${MARKS.map(([m, t], i) => `<button class="cdm" data-min="${m}" style="top:${377 + i * 86}px">${t}</button>`).join("")}
      <div>${Object.entries(SOUNDS).map(([k, [n, d]], i) => `<button class="snd" data-snd="${k}" style="top:${250 + i * 122}px" title="Натискай, щоб змінити гучність"><i>${svg(d)}</i>${n}</button>`).join("")}</div>`;
    const q = (s) => el.querySelector(s);
    q(".what").value = candle.name;
    function paint() {
      const on_ = lit(), s = left(), share = Math.max(0, Math.min(1, s / candle.total)), y = 390 + (1 - share) * 250;
      el.parentElement.parentElement.classList.toggle("lit", on_);
      q(".time").textContent = mmss(s);
      q(".say").textContent = on_ ? "Поки горить свічка, просто працюй. Догорить, і я скажу." : "Обери, скільки горіти, і запали свічку.";
      q("[data-wax]").setAttribute("y", y); q("[data-wax]").setAttribute("height", 750 - y);
      q("[data-top]").setAttribute("transform", `translate(0 ${y - 390})`); q("[data-fl]").setAttribute("transform", `translate(0 ${y - 390})`);
      q("[data-fire]").textContent = on_ ? "Задути" : "Запалити";
      q("[data-more]").hidden = !on_;
      const m = q("[data-mic]"); m.hidden = !on_; m.textContent = mic ? "Мікрофон слухає" : "Задувати в мікрофон";
      el.querySelectorAll("[data-min]").forEach((b) => b.setAttribute("aria-pressed", candle.total === +b.dataset.min * 60));
      el.querySelectorAll("[data-snd]").forEach((b) => { const v = levels[b.dataset.snd]; b.style.setProperty("--h", v + "%"); b.setAttribute("aria-pressed", v >= 60); });
    }
    const hush = () => { if (mic) { mic.stop(); mic = null; } };
    const blow = () => { candle.left = left(); candle.end = 0; stash(); hush(); paint(); };
    async function listen() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
        if (!alive(el) || !lit()) return stream.getTracks().forEach((t) => t.stop());
        const ctx = new AudioContext(), an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(an);
        const data = new Uint8Array(an.frequencyBinCount); let hot = 0;
        const t = setInterval(() => { an.getByteFrequencyData(data); const low = data.slice(0, 12).reduce((a, b) => a + b, 0) / 12; hot = low > 190 ? hot + 1 : 0; if (hot >= 4) { blow(); say("Задув. Таймер зупинено."); } }, 100);
        mic = { stop: () => { clearInterval(t); stream.getTracks().forEach((x) => x.stop()); ctx.close(); } };
        paint();
      } catch (_) { say("Мікрофон недоступний. Задути можна кнопкою."); }
    }
    later(hush);
    q(".what").oninput = (e) => { candle.name = e.target.value; stash(); };
    el.onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if ("fire" in b.dataset) { if (lit()) return blow(); candle.end = Date.now() + candle.left * 1000; stash(); }
      if ("more" in b.dataset) { candle.end += 600000; candle.total += 600; stash(); }
      if ("mic" in b.dataset) return mic ? (hush(), paint()) : listen();
      if (b.dataset.min) { const s = +b.dataset.min * 60; candle.total = candle.left = s; if (lit()) candle.end = Date.now() + s * 1000; stash(); }
      if (b.dataset.snd) { const k = b.dataset.snd; levels[k] = levels[k] >= 100 ? 0 : levels[k] + 34 > 100 ? 100 : levels[k] + 34; keep("sk-candle-snd", levels); sound(k, levels[k]); }
      paint();
    };
    Object.keys(SOUNDS).forEach((k) => { if (levels[k] && !playing[k]) levels[k] = 0; }); // після перезапуску тиша, поки сам не ввімкнеш
    on(window, "sk-candle", () => { hush(); paint(); });
    paint(); every(500, paint);
  }

  /* ================= що глянути ================= */
  const DRUMS = [["Настрій", ["напружене", "смішне", "тепле", "розумне"]], ["Скільки часу", ["до години", "півтори", "дві години"]], ["З ким", ["сам", "з другом", "з родиною"]]];
  // [назва, настрої, тривалість (0 до години, 1 близько півтори, 2 дві й більше), з ким, опис, хвилин]
  const FILMS = [
    ["Мій сусід Тоторо", "тепле", 1, "012", "Дві сестри переїжджають у село й знайомляться з лісовим духом.", 86],
    ["Паддінгтон 2", "тепле смішне", 1, "012", "Ввічливий ведмідь потрапляє за ґрати через чужу крадіжку.", 104],
    ["Готель «Гранд Будапешт»", "смішне розумне", 1, "012", "Консьєрж і його помічник тікають із дорогоцінною картиною.", 100],
    ["Типу круті копи", "смішне напружене", 2, "01", "Столичного поліцейського відсилають у надто тихе містечко.", 121],
    ["Мисливці на дикунів", "смішне тепле", 1, "012", "Хлопчик і буркотливий дядько тікають у новозеландські ліси.", 101],
    ["Шон-вівця: фільм", "смішне тепле", 1, "12", "Отара вирушає в місто рятувати свого фермера.", 85],
    ["Клаус", "тепле", 1, "012", "Листоноша і самітник-тесля випадково створюють різдвяну легенду.", 96],
    ["1+1", "тепле смішне", 2, "012", "Аристократ у візку бере доглядальником хлопця з передмістя.", 112],
    ["Душа", "розумне тепле", 1, "012", "Учитель музики шукає, заради чого варто жити.", 100],
    ["Прибуття", "розумне напружене", 2, "01", "Лінгвістка намагається зрозуміти мову прибульців.", 116],
    ["Шоу Трумана", "розумне смішне", 2, "012", "Чоловік здогадується, що все його життя знімають.", 103],
    ["Інтерстеллар", "розумне напружене", 2, "012", "Пілот летить крізь червоточину, щоб урятувати людство.", 169],
    ["Одержимість", "напружене", 2, "01", "Молодий барабанщик і вчитель, який не знає меж.", 106],
    ["Божевільний Макс: Дорога гніву", "напружене", 2, "01", "Одна довга погоня пустелею.", 120],
    ["Тихе місце", "напружене", 1, "01", "Родина живе мовчки, бо чудовиська чують усе.", 90],
    ["Локк", "напружене розумне", 1, "0", "Одна нічна поїздка, один водій і телефонні розмови.", 85],
    ["Вартові галактики", "смішне напружене", 2, "012", "Збіговисько невдах рятує галактику під старі хіти.", 121],
    ["Ратату́й", "тепле смішне", 2, "012", "Щур мріє стати шеф-кухарем у Парижі.", 111],
    ["Офіс, серія «Стрес»", "смішне", 0, "01", "Пожежна тривога в офісі виходить з-під контролю.", 43],
    ["Аркейн, перша серія", "напружене тепле", 0, "01", "Дві сестри в місті, поділеному на верх і низ.", 45],
    ["Планета Земля II, «Острови»", "тепле розумне", 0, "012", "Ігуани, пінгвіни й найвідоміша погоня зі зміями.", 50],
    ["Шерлок Молодший", "смішне розумне", 0, "012", "Кіномеханік Бастера Кітона заходить прямо в екран.", 45],
    ["Чорне дзеркало, «Сан-Джуніперо»", "тепле розумне", 0, "01", "Дві жінки зустрічаються в місті, де завжди вісімдесяті.", 61],
  ];
  function watch(el) {
    const sel = read("sk-wt-sel", [1, 1, 1]).map((v, i) => Math.max(0, Math.min(DRUMS[i][1].length - 1, v | 0)));
    let seen = [], film = null;
    el.innerHTML = `<h1>Що глянемо?</h1>${DRUMS.map(([n, list], i) => { const x = 296 + i * 270; return `<div class="a lab" style="left:${x}px">${n}</div><div class="drum" tabindex="0" role="spinbutton" aria-label="${n}" data-drum="${i}" style="left:${x}px"><div class="reel">${list.map((v) => `<div>${v}</div>`).join("")}</div></div>`; }).join("")}
      <button class="lever" aria-label="Потягни вниз, щоб підібрати"><span class="rod"></span><span class="base"></span><span class="knob"></span></button><div class="a hint">Потягни<br>вниз</div><div data-res></div>${MASCOT(1130, 574, 250)}`;
    const roll = (i) => {
      const d = el.querySelector(`[data-drum="${i}"]`);
      d.querySelector(".reel").style.transform = `translateY(${164 - (sel[i] * 135 + 67.5)}px)`;
      d.querySelectorAll(".reel div").forEach((x, k) => x.classList.toggle("on", k === sel[i]));
      d.setAttribute("aria-valuetext", DRUMS[i][1][sel[i]]);
    };
    const move = (i, step) => { const n = DRUMS[i][1].length; sel[i] = (sel[i] + step + n) % n; keep("sk-wt-sel", sel); seen = []; roll(i); };
    function pick() {
      const mood = DRUMS[0][1][sel[0]];
      const score = (f) => (f[1].includes(mood) ? 4 : 0) + (f[2] === sel[1] ? 3 : 0) + (f[3].includes(String(sel[2])) ? 2 : 0);
      let pool = FILMS.filter((f) => !seen.includes(f[0])); if (!pool.length) { seen = []; pool = FILMS; }
      const best = Math.max(...pool.map(score)), top = pool.filter((f) => score(f) === best);
      film = top[Math.floor(Math.random() * top.length)]; seen.push(film[0]);
      const exact = best === 9;
      el.querySelector("[data-res]").innerHTML = `<div class="panel a res"><div class="post"><svg width="166" height="228" viewBox="0 0 160 220" preserveAspectRatio="none"><rect width="160" height="220" fill="#E79A63"/><circle cx="104" cy="70" r="30" fill="#FFE2C6"/><path d="M0 150L40 90L74 134L112 80L160 140V220H0Z" fill="#7A4658"/><path d="M0 180L60 140L110 176L160 150V220H0Z" fill="#2E1D27"/></svg><b>${esc(film[0])}</b></div>
        <h2>${esc(film[0])}</h2><p>${film[5]} хв. ${esc(film[4])}</p><div class="row"><button class="btn p" data-play>${svg("M8 5l11 7-11 7z")}Дивитись</button>${sel[2] ? '<button class="btn" data-invite>Покликати</button>' : ""}<button class="btn" data-other>Інший</button></div>
        <small>${exact ? `Підходить під усе: ${mood}, ${DRUMS[1][1][sel[1]]}, ${DRUMS[2][1][sel[2]]}.` : "Точнісінько такого в моєму списку немає, це найближче."}</small></div>`;
    }
    const knob = el.querySelector(".knob"), lever = el.querySelector(".lever");
    let pull = null;
    lever.onpointerdown = (e) => { pull = { y: e.clientY, d: 0 }; lever.setPointerCapture(e.pointerId); knob.style.transition = "none"; };
    lever.onpointermove = (e) => { if (!pull) return; pull.d = Math.max(0, Math.min(190, (e.clientY - pull.y) / (+box.dataset.s || 1))); knob.style.transform = `translateY(${pull.d}px)`; };
    lever.onpointerup = lever.onpointercancel = () => { if (!pull) return; const d = pull.d; pull = null; knob.style.transition = ""; knob.style.transform = ""; if (d > 90) pick(); else if (d < 6) { knob.style.transform = "translateY(150px)"; setTimeout(() => { knob.style.transform = ""; pick(); }, 260); } };
    lever.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } };
    el.querySelectorAll("[data-drum]").forEach((d) => {
      const i = +d.dataset.drum; let from = null;
      d.onwheel = (e) => { e.preventDefault(); move(i, e.deltaY > 0 ? 1 : -1); };
      d.onkeydown = (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); move(i, e.key === "ArrowDown" ? 1 : -1); } };
      d.onpointerdown = (e) => { from = { y: e.clientY, moved: false }; d.setPointerCapture(e.pointerId); };
      d.onpointermove = (e) => { if (!from) return; const dy = e.clientY - from.y; if (Math.abs(dy) > 40) { move(i, dy < 0 ? 1 : -1); from.y = e.clientY; from.moved = true; } };
      d.onpointerup = (e) => { if (from && !from.moved) { const r = d.getBoundingClientRect(), p = (e.clientY - r.y) / r.height; if (p < 0.34) move(i, -1); else if (p > 0.66) move(i, 1); } from = null; };
      roll(i);
    });
    el.onclick = (e) => {
      const b = e.target.closest("button"); if (!b || !film) return;
      if ("other" in b.dataset) pick();
      if ("play" in b.dataset) openUrl("https://www.google.com/search?q=" + encodeURIComponent(film[0] + " дивитись онлайн українською"));
      if ("invite" in b.dataset) navigator.clipboard.writeText(`Дивимось сьогодні «${film[0]}»? ${film[5]} хв.`).then(() => say("Запрошення скопійовано, встав його в чат")).catch(() => say("Не вдалося скопіювати"));
    };
    pick();
  }

  /* ================= покажи раз ================= */
  const rec = { frames: [], name: "", weekly: false };
  function show_(el) {
    let stream = null, timer = 0, started = 0, clock = 0;
    const steps = () => rec.frames.map((f) => f.text.trim()).filter(Boolean);
    function card() {
      const s = steps();
      const p = el.querySelector(".card p"); if (p) p.textContent = s.length ? "Я зрозумів так: " + s.join(", потім ") + "." : "Підпиши кадри кількома словами, і я зберу з них команду.";
      const go = el.querySelector("[data-save]"); if (go) go.disabled = !s.length;
    }
    function draw() {
      el.innerHTML = `<h1 style="font-size:40px;line-height:46px">Покажи раз, далі я сам</h1>
        ${stream ? `<div class="a rec"><i></i><span data-clock>Записую ${mmss(clock)}</span></div>` : ""}
        <div class="film"><div class="frames">${rec.frames.map((f, i) => `<div class="fr"><figure>${f.img ? `<img alt="Крок ${i + 1}" src="${f.img}">` : `<span style="display:grid;place-items:center;height:100%;font-size:44px;color:#B9A68F">${i + 1}</span>`}<button data-drop="${i}" aria-label="Прибрати кадр" style="color:#fff">×</button></figure><input data-cap="${i}" maxlength="60" placeholder="Що тут зробив?" value="${esc(f.text)}"></div>`).join("") || '<p style="margin:56px auto;color:#C9B7A4;text-align:center;max-width:620px">Натисни «Почати запис», обери вікно чи екран і зроби дію, як завжди. Я складу кадри, а ти підпишеш кроки.</p>'}</div></div>
        <div class="a down">${svg("M12 4v16M6 14l6 6 6-6", "i")}</div>
        <div class="card"><input data-name maxlength="40" placeholder="Назва команди" value="${esc(rec.name)}"><p></p>
          <div class="row"><button class="btn" data-save>Зібрати команду</button><button class="btn s" data-weekly aria-pressed="${rec.weekly}">${rec.weekly ? "✓ " : ""}Щоп'ятниці о 17:00</button></div>${MASCOT(560, -20, 250)}</div>
        <div class="a" style="left:296px;top:442px;display:flex;gap:10px"><button class="btn p" data-rec>${stream ? "Зупинити запис" : "Почати запис"}</button><button class="btn" data-step>+ Крок вручну</button>${rec.frames.length ? '<button class="btn" data-clear>Очистити</button>' : ""}</div>
        <div class="a note">Кадри лишаються тільки в пам'яті вікна. Не записуй вікна з паролями й кодами.</div>`;
      card();
    }
    function stop() {
      clearInterval(timer); timer = 0;
      if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    }
    async function start() {
      let media;
      try { media = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 4 }, audio: false }); } catch (_) { return say("Запис екрана не ввімкнувся. Кроки можна додати вручну."); }
      if (!alive(el)) return media.getTracks().forEach((t) => t.stop());
      stream = media;
      const video = document.createElement("video"); video.muted = true; video.srcObject = media; await video.play();
      const full = document.createElement("canvas"), tiny = document.createElement("canvas"); full.width = 428; full.height = 300; tiny.width = 32; tiny.height = 18;
      let prev = null, taken = 0; started = Date.now(); clock = 0;
      timer = setInterval(() => {
        clock = Math.floor((Date.now() - started) / 1000);
        const c = el.querySelector("[data-clock]"); if (c) c.textContent = "Записую " + mmss(clock);
        if (!video.videoWidth) return;
        const g = tiny.getContext("2d", { willReadFrequently: true }); g.drawImage(video, 0, 0, 32, 18);
        const d = g.getImageData(0, 0, 32, 18).data; let diff = 0; if (prev) for (let i = 0; i < d.length; i += 4) diff += Math.abs(d[i] - prev[i]);
        if ((!prev || diff / 576 > 9) && Date.now() - taken > 2500 && rec.frames.length < 12) {
          prev = d; taken = Date.now(); full.getContext("2d").drawImage(video, 0, 0, 428, 300);
          rec.frames.push({ img: full.toDataURL("image/jpeg", 0.7), text: "" });
          if (!el.contains(document.activeElement) || document.activeElement.tagName !== "INPUT") draw();
        }
      }, 500);
      media.getVideoTracks()[0].onended = () => { stop(); if (alive(el)) draw(); };
      draw();
    }
    later(stop);
    el.oninput = (e) => {
      if (e.target.dataset.cap != null) { rec.frames[+e.target.dataset.cap].text = e.target.value; card(); }
      if ("name" in e.target.dataset) rec.name = e.target.value;
    };
    el.onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if ("rec" in b.dataset) { if (stream) { stop(); draw(); } else start(); return; }
      if ("step" in b.dataset) { rec.frames.push({ img: "", text: "" }); draw(); const list = el.querySelectorAll("[data-cap]"); list[list.length - 1].focus(); return; }
      if (b.dataset.drop != null) { rec.frames.splice(+b.dataset.drop, 1); return draw(); }
      if ("clear" in b.dataset) { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = "Точно очистити?"; return; } rec.frames = []; rec.name = ""; return draw(); }
      if ("weekly" in b.dataset) { rec.weekly = !rec.weekly; return draw(); }
      if ("save" in b.dataset) toChat(`Збери сценарій «${rec.name.trim() || "Нова команда"}» з таких кроків:\n${steps().map((s, i) => `${i + 1}. ${s}`).join("\n")}${rec.weekly ? "\nЗапускай щоп'ятниці о 17:00." : ""}`);
    };
    draw();
  }

  /* ================= тиждень ================= */
  const PALETTES = [
    { l1: "#4E3D73", l2: "#17122A", r1: "#7A3F2E", r2: "#1D110D", c1: "#FFE0C2", c2: "#F0B486", c3: "#C9764F" },
    { l1: "#24506B", l2: "#0E1C27", r1: "#3F5C3A", r2: "#101A10", c1: "#E8F4FF", c2: "#A9CBEA", c3: "#5C85B5" },
    { l1: "#6B2E55", l2: "#220F1C", r1: "#6B5A24", r2: "#1D180A", c1: "#F3E6FF", c2: "#CFB8EC", c3: "#8E6CB4" },
  ];
  async function week(el) {
    let rows = [];
    try { rows = (await api("/agent/journal?limit=200")) || []; } catch (e) { say(e.message); }
    if (!alive(el)) return;
    const key = (d) => d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate();
    const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return key(d); });
    const mine = rows.map((r) => ({ r, d: new Date(typeof r.at === "number" && r.at < 1e12 ? r.at * 1000 : r.at) })).filter((x) => days.includes(key(x.d)));
    const counts = days.map((k) => mine.filter((x) => key(x.d) === k).length), total = mine.length, max = Math.max(1, ...counts);
    const lateness = (d) => ((d.getHours() + 18) % 24) * 60 + d.getMinutes(); // доба починається о 6:00
    const late = mine.slice().sort((a, b) => lateness(b.d) - lateness(a.d))[0];
    const use = Object.entries((typeof ST !== "undefined" && ST.appUse) || {}).sort((a, b) => b[1] - a[1])[0];
    const st = { time: late ? two(late.d.getHours()) + ":" + two(late.d.getMinutes()) : "—", app: use ? use[0] : "", uses: use ? use[1] : 0 };
    let pal = read("sk-wk-pal", 0) % PALETTES.length, hide = read("sk-wk-hide", false);
    const stars = Array.from({ length: 16 }, (_, i) => `<circle cx="${(i * 83 + 37) % 270 + 15}" cy="${(i * 137 + 30) % 280 + 20}" r="1.500" fill="#F5EBDD" opacity=".6"/>`).join("");
    el.innerHTML = `<h1>Твій тиждень</h1>
      <div class="card l"><svg class="a" width="300" height="520" style="left:0;top:0">${stars}<path d="M212 54A50 50 0 1 1 160 130A46 46 0 0 0 212 54Z" fill="#F5EBDD"/></svg>
        <div style="left:28px;top:318px;font-size:78px;line-height:80px;font-weight:700;letter-spacing:-4px;color:#F1E8FC">${st.time}</div>
        <div style="left:28px;top:408px;font-size:19px;line-height:27px;color:#CFC0EA">${late ? "Найпізніша справа<br>за цей тиждень." : "Справ за тиждень<br>ще не було."}</div></div>
      <div class="card c"><div style="left:32px;top:44px;font-size:23px;line-height:29px;font-weight:600;color:#3A1F14">Скайнет зробив<br>за мене</div>
        <div style="left:24px;top:104px;font-size:170px;line-height:160px;font-weight:700;letter-spacing:-11px">${total}</div>
        <div style="left:32px;top:266px;font-size:23px;font-weight:600;color:#3A1F14">${plural(total, "справу", "справи", "справ")} за сім днів</div>
        <div class="bars">${counts.map((n, i) => `<i class="${n && n === max ? "top" : ""}" style="height:${10 + (n / max) * 126}px;animation-delay:${i * 50}ms" title="${n}"></i>`).join("")}</div>
        <img alt="" src="look/mascot.png" style="position:absolute;left:104px;top:458px;width:236px;height:236px">
        <div style="left:32px;top:590px;font-size:20px;font-weight:700;color:#FFF3E4">SkyNet</div></div>
      <div class="card r"><div style="left:28px;top:44px;color:#F0B486">${svg("M7 8h10a4 4 0 0 1 4 4l-1 5c-1 2-3 1-5-2H9c-2 3-4 4-5 2l-1-5a4 4 0 0 1 4-4zM8 11v3M6.500 12.500h3M15 12h.010M17 14h.010", "i")}</div>
        <div style="left:28px;top:196px;font-size:44px;line-height:48px;font-weight:700;letter-spacing:-2px">${st.uses ? `${st.uses} ${plural(st.uses, "запуск", "запуски", "запусків")}<br><span>${esc(st.app)}</span>` : "Ще тихо"}</div>
        <div style="left:28px;top:312px;font-size:19px;line-height:27px;color:#E9C6B0">${st.uses ? "Найчастіше відкривав<br>через мене за весь час." : "Відкривай програми<br>через мене, і тут з'явиться."}</div></div>
      <div class="a acts"><button class="btn p" data-video>${svg("M12 4v11M7 11l5 5 5-5M5 20h14")}Зберегти відео 9:16</button><button class="btn" data-hide></button><button class="btn" data-pal>Змінити кольори</button></div>`;
    el.querySelector(".card.r svg").style.cssText = "width:96px;height:96px";
    const paint = () => {
      const p = PALETTES[pal]; Object.entries(p).forEach(([k, v]) => el.style.setProperty("--" + k, v));
      el.querySelector(".card.r").classList.toggle("off", hide); el.querySelector("[data-hide]").textContent = hide ? "Показати програми" : "Сховати програми";
    };
    paint();
    let busy = false;
    async function video(btn) {
      if (busy) return; busy = true; btn.disabled = true; btn.textContent = "Записую 5 секунд…";
      const c = document.createElement("canvas"); c.width = 1080; c.height = 1920;
      const g = c.getContext("2d"), p = PALETTES[pal], img = el.querySelector(".card.c img");
      const stream = c.captureStream(30), chunks = [], mr = new MediaRecorder(stream, { mimeType: "video/webm" });
      mr.ondataavailable = (e) => chunks.push(e.data);
      const done = new Promise((r) => (mr.onstop = r));
      const t0 = performance.now();
      const frame = (t) => {
        const k = Math.max(0, Math.min(1, (t - t0) / 2200)), ease = 1 - Math.pow(1 - k, 3);
        const bg = g.createLinearGradient(0, 0, 0, 1920); bg.addColorStop(0, p.c1); bg.addColorStop(0.45, p.c2); bg.addColorStop(1, p.c3); g.fillStyle = bg; g.fillRect(0, 0, 1080, 1920);
        g.fillStyle = "#1C1510"; g.font = "600 66px Onest, sans-serif"; g.fillText("Скайнет зробив за мене", 90, 220);
        g.font = "700 430px Onest, sans-serif"; g.fillText(String(Math.round(total * ease)), 70, 640);
        g.font = "600 66px Onest, sans-serif"; g.fillText(plural(total, "справу", "справи", "справ") + " за сім днів", 90, 760);
        counts.forEach((n, i) => { const h = (30 + (n / max) * 380) * ease; g.globalAlpha = n && n === max ? 1 : 0.3; g.beginPath(); g.roundRect(90 + i * 132, 1260 - h, 100, h, 28); g.fill(); g.globalAlpha = 1; });
        if (img.complete) g.drawImage(img, 250, 1280 + 40 * (1 - ease), 620, 620);
        g.font = "700 60px Onest, sans-serif"; g.fillText("SkyNet", 90, 1840);
        if (t - t0 < 5000) requestAnimationFrame(frame); else mr.stop();
      };
      mr.start(); requestAnimationFrame(frame); await done; stream.getTracks().forEach((x) => x.stop());
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(chunks, { type: "video/webm" })); a.download = "skynet-tyzhden.webm"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      busy = false; btn.disabled = false; btn.textContent = "Зберегти відео 9:16"; say("Відео skynet-tyzhden.webm у «Завантаженнях»");
    }
    el.onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if ("hide" in b.dataset) { hide = !hide; keep("sk-wk-hide", hide); paint(); }
      if ("pal" in b.dataset) { pal = (pal + 1) % PALETTES.length; keep("sk-wk-pal", pal); paint(); }
      if ("video" in b.dataset) video(b).catch((err) => { busy = false; b.disabled = false; say("Не вдалося записати: " + err.message); });
    };
  }

  /* ================= капсула часу ================= */
  const idb = () => new Promise((ok, no) => { const r = indexedDB.open("sk-capsules", 1); r.onupgradeneeded = () => r.result.createObjectStore("c", { keyPath: "id" }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tx = async (mode, fn) => { const db = await idb(); return new Promise((ok, no) => { const t = db.transaction("c", mode), r = fn(t.objectStore("c")); t.oncomplete = () => { db.close(); ok(r.result); }; t.onerror = () => { db.close(); no(t.error); }; }); };
  const KINDS = [["letter", "Лист", "M4 6h16v12H4zM4 7l8 6 8-6"], ["photo", "Фото", "M4 5h16v14H4zM4 17l5-5 4 4 3-3 4 4M9 9h.010"], ["voice", "Голос", "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4"]];
  const WHEN = [["Через тиждень", 7], ["Через місяць", 30], ["Через пів року", 182], ["Через рік", 365], ["Через 5 років", 1826]];
  const PILL = (c, c2) => `<svg width="184" height="80" viewBox="-92 -40 184 80"><rect x="-92" y="-40" width="184" height="80" rx="40" fill="${c}" opacity=".18"/><rect x="-80" y="-30" width="160" height="60" rx="30" fill="${c2}" opacity=".55"/><path d="M-80 0A30 30 0 0 1-50-30H-20V30H-50A30 30 0 0 1-80 0Z" fill="${c}"/><path d="M80 0A30 30 0 0 0 50-30H20V30H50A30 30 0 0 0 80 0Z" fill="${c}"/><path d="M-56-17H34" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity=".55"/><circle cy="2" r="9" fill="#FFF3E4"/></svg>`;
  async function capsule(el) {
    let list = [], kind = "letter", urls = [], recorder = null;
    const load = async () => { list = ((await tx("readonly", (s) => s.getAll())) || []).sort((a, b) => a.open - b.open); };
    await load(); if (!alive(el)) return;
    const free = () => { urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; if (recorder) { recorder.cancel(); recorder = null; } };
    later(free);
    const date = (t) => new Date(t).toLocaleDateString("uk-UA", { day: "numeric", month: "long", year: "numeric" });
    const until = (t) => { const d = Math.ceil((t - Date.now()) / 864e5); return d <= 0 ? "вже можна відкрити" : `через ${d} ${plural(d, "день", "дні", "днів")}`; };
    const layer = (y, fill) => `<path d="M-400 ${y}H0C160 ${y - 14} 260 ${y + 12} 420 ${y}S720 ${y - 10} 880 ${y + 4}S1200 ${y - 16} 1440 ${y}H1900V1000H-400Z" fill="${fill}"/>`;
    function draw() {
      const PLACE = [[840, 412], [480, 536], [1010, 660], [420, 800]];
      el.innerHTML = `<h1>Чим глибше закопав,<br>тим пізніше відкриється</h1>${MASCOT(560, 166, 190)}
        <svg class="soil" width="2300" height="1000" viewBox="-400 0 2300 1000" style="left:-400px">${layer(330, "#553B2F")}${layer(458, "#48302A")}${layer(578, "#38251F")}${layer(712, "#2A1C18")}</svg>
        ${list.slice(0, 4).map((c, i) => { const ready = c.open <= Date.now(), [x, y] = PLACE[i]; return `<button class="cap" data-cap="${c.id}" style="left:${x}px;top:${y}px">${PILL(ready ? "#BBA0DC" : "#F0B486", ready ? "#D9C6F2" : "#F3C7A2")}<span><b>${esc(c.title)}</b><small>${until(c.open)}, ${KINDS.find((k) => k[0] === c.kind)[1].toLowerCase()}</small></span></button>`; }).join("")}
        ${list.length > 4 ? `<button class="a btn" data-rest style="left:1160px;top:812px">Ще ${list.length - 4} глибше</button>` : ""}
        ${list.length ? "" : '<div class="a" style="left:520px;top:520px;font-size:18px;color:#D9C7B4">Ще нічого не закопано. Поклади перший лист собі в майбутнє.</div>'}
        <div class="panel a what"><h3>Що покласти?</h3><div class="kinds">${KINDS.map(([k, n, d]) => `<button data-kind="${k}" aria-pressed="${k === kind}">${svg(d)}<span>${n}</span></button>`).join("")}</div><button class="btn p" data-bury>Закопати</button></div>`;
    }
    const popup = (html, w = 460) => { free(); el.querySelector(".pop")?.remove(); const p = document.createElement("div"); p.className = "pop panel"; p.style.cssText = `left:${866 - w / 2}px;top:200px;width:${w}px`; p.innerHTML = html; el.append(p); return p; };
    function bury() {
      let blob = null;
      const p = popup(`<b style="font-size:22px">${kind === "letter" ? "Лист собі" : kind === "photo" ? "Фото в капсулу" : "Голос у капсулу"}</b>
        <form style="display:grid;gap:12px;margin-top:16px"><input name="title" maxlength="40" required placeholder="Назва, наприклад «Новий рік»">
        ${kind === "letter" ? '<textarea name="text" rows="6" required maxlength="4000" placeholder="Що ти хочеш собі сказати?" style="resize:none"></textarea>' : kind === "photo" ? '<input name="file" type="file" accept="image/*" required>' : '<button type="button" class="btn" data-talk>Почати запис</button><div data-heard></div>'}
        <select name="when">${WHEN.map(([n, d], i) => `<option value="${d}"${i === 1 ? " selected" : ""}>${n}</option>`).join("")}<option value="date">Обрати дату…</option></select><input name="date" type="date" hidden>
        <div style="display:flex;gap:8px"><button class="btn p">Закопати</button><button type="button" class="btn" data-no>Скасувати</button></div></form>`);
      const f = p.querySelector("form"), tomorrow = new Date(Date.now() + 864e5);
      f.date.min = `${tomorrow.getFullYear()}-${two(tomorrow.getMonth() + 1)}-${two(tomorrow.getDate())}`;
      f.when.onchange = () => { f.date.hidden = f.when.value !== "date"; f.date.required = !f.date.hidden; };
      p.querySelector("[data-no]").onclick = () => { free(); p.remove(); };
      const talk = p.querySelector("[data-talk]");
      if (talk) talk.onclick = async () => {
        if (recorder) return recorder.stop();
        let media;
        try { media = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (_) { return say("Мікрофон недоступний"); }
        const chunks = [], mr = new MediaRecorder(media);
        const off = () => media.getTracks().forEach((t) => t.stop());
        mr.ondataavailable = (e) => chunks.push(e.data);
        mr.onstop = () => { off(); recorder = null; blob = new Blob(chunks, { type: mr.mimeType }); const u = URL.createObjectURL(blob); urls.push(u); p.querySelector("[data-heard]").innerHTML = `<audio controls src="${u}" style="width:100%"></audio>`; talk.textContent = "Записати знову"; };
        recorder = { stop: () => mr.stop(), cancel: () => { mr.onstop = null; if (mr.state !== "inactive") mr.stop(); off(); } };
        mr.start(); talk.textContent = "Зупинити запис";
      };
      f.onsubmit = async (e) => {
        e.preventDefault();
        if (kind === "voice" && !blob) return say("Спершу запиши голос");
        const open = f.when.value === "date" ? new Date(f.date.value + "T00:00").getTime() : Date.now() + +f.when.value * 864e5;
        const file = kind === "photo" ? f.file.files[0] : blob;
        if (!f.title.value.trim()) return say("Дай капсулі назву");
        try { await tx("readwrite", (s) => s.put({ id: Date.now(), kind, title: f.title.value.trim(), open, text: kind === "letter" ? f.text.value : "", blob: file || null })); await load(); free(); draw(); say("Закопано. Відкриється " + date(open)); } catch (err) { say("Не вдалося зберегти: " + err.message); }
      };
      f.title.focus();
    }
    function look(c) {
      const ready = c.open <= Date.now();
      const p = popup(`<b style="font-size:22px">${esc(c.title)}</b><p style="color:#D9C7B4">${ready ? "Закопано " + date(c.id) : "Відкриється " + date(c.open) + ", " + until(c.open)}</p><div data-in></div><div style="display:flex;gap:8px;margin-top:14px"><button class="btn" data-del>Викинути</button><button class="btn" data-no>Закрити</button></div>`);
      const box_ = p.querySelector("[data-in]");
      if (ready && c.kind === "letter") box_.innerHTML = `<p style="white-space:pre-wrap;max-height:300px;overflow:auto;line-height:1.55">${esc(c.text)}</p>`;
      else if (ready && c.blob) { const u = URL.createObjectURL(c.blob); urls.push(u); box_.innerHTML = c.kind === "photo" ? `<img alt="" src="${u}" style="max-width:100%;max-height:340px;border-radius:16px">` : `<audio controls src="${u}" style="width:100%"></audio>`; }
      p.querySelector("[data-no]").onclick = () => { free(); p.remove(); };
      p.querySelector("[data-del]").onclick = async (e) => { if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = "Точно викинути назавжди?"; return; } await tx("readwrite", (s) => s.delete(c.id)); await load(); free(); draw(); };
    }
    el.onclick = (e) => {
      const b = e.target.closest("button"); if (!b || b.closest(".pop")) return;
      if (b.dataset.kind) { kind = b.dataset.kind; el.querySelectorAll("[data-kind]").forEach((x) => x.setAttribute("aria-pressed", x === b)); }
      if ("bury" in b.dataset) bury();
      if (b.dataset.cap) look(list.find((c) => c.id === +b.dataset.cap));
      if ("rest" in b.dataset) { const p = popup(`<b style="font-size:22px">Глибше лежить</b><div style="display:grid;gap:8px;margin:14px 0;max-height:360px;overflow:auto">${list.slice(4).map((c) => `<button class="btn" data-deep="${c.id}">${esc(c.title)} · ${until(c.open)}</button>`).join("")}</div>`); p.onclick = (ev) => { const d = ev.target.closest("[data-deep]"); if (d) look(list.find((c) => c.id === +d.dataset.deep)); }; }
    };
    draw();
  }

  /* ================= лінза ================= */
  const ASK = [["Перекласти", "Переклади українською все, що видно в цій ділянці.", 661, 165, "M4 6h9M8 4v2c0 5-2 8-4 9M6 10c1 3 4 5 6 5M13 20l4-10 4 10M14.500 17h5"], ["Пояснити", "Поясни простими словами, що тут показано.", 785, 302, "M12 4l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"], ["Знайти дешевше", "Назви товар із цієї ділянки й порадь, де пошукати дешевше.", 792, 488, "M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0"], ["Запам'ятати", "Випиши головне з цієї ділянки й запам'ятай про мене.", 678, 634, "M12 4l2.400 5 5.600.800-4 4 1 5.600-5-2.700-5 2.700 1-5.600-4-4 5.600-.800z"]];
  function lens(el) {
    const doc = (title, body) => `<h2>${title}</h2><p>${body}</p>`;
    el.innerHTML = `<div class="a hint"><span>Тягни лінзу по сторінці, а кнопки відкривають її на всьому екрані</span></div>
      <div class="a lns-win"><header><i></i><i></i><i></i></header><div class="lns-doc">${doc("Why quiet keyboards<br>became a trend", "The secret is not in the keys, but in what<br>sits underneath: two layers of foam<br>absorb the sound before the case.")}<s style="top:460px;width:480px"></s><s style="top:488px;width:410px"></s><s style="top:516px;width:450px"></s><div class="pic"><svg width="290" height="220" style="position:absolute;left:0;top:110px"><rect x="40" y="30" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="86" y="30" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="132" y="30" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="178" y="30" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="224" y="30" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="40" y="76" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="86" y="76" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="132" y="76" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="178" y="76" width="38" height="38" rx="9" fill="#F0B486"/><rect x="224" y="76" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="40" y="122" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="86" y="122" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="132" y="122" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="178" y="122" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="224" y="122" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="40" y="168" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="86" y="168" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="132" y="168" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="178" y="168" width="38" height="38" rx="9" fill="#4D3C31"/><rect x="224" y="168" width="38" height="38" rx="9" fill="#4D3C31"/></svg></div></div></div>
      <div class="lns-glass" tabindex="0" aria-label="Лінза, рухай стрілками"><span class="hand"></span><div class="eye"><div data-under style="position:absolute;width:1040px;height:660px">${doc("Чому тихі<br>клавіатури стали<br>трендом", "Секрет не в самих клавішах,<br>а в піні під ними.")}</div></div></div>
      ${ASK.map(([n, , x, y, d], i) => `<button class="btn do${i ? "" : " first"}" data-ask="${i}" style="left:${x}px;top:${y}px">${svg(d)}${n}</button>`).join("")}${MASCOT(1160, 616, 210)}`;
    const g = el.querySelector(".lns-glass"), under = el.querySelector("[data-under]");
    under.querySelector("h2").style.cssText = "position:absolute;left:90px;top:120px;margin:0;font-size:33px;line-height:38px;letter-spacing:-1.200px;white-space:nowrap";
    under.querySelector("p").style.cssText = "position:absolute;left:90px;top:262px;font-size:18px;line-height:27px;white-space:nowrap";
    let x = 355, y = 225, drag = null;
    const put = () => { g.style.transform = `translate(${x}px,${y}px)`; under.style.left = 301 - x + "px"; under.style.top = 199 - y + "px"; };
    const clamp = () => { x = Math.max(150, Math.min(880, x)); y = Math.max(80, Math.min(480, y)); put(); };
    g.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY, ox: x, oy: y }; g.setPointerCapture(e.pointerId); };
    g.onpointermove = (e) => { if (!drag) return; const s = +box.dataset.s || 1; x = drag.ox + (e.clientX - drag.x) / s; y = drag.oy + (e.clientY - drag.y) / s; clamp(); };
    g.onpointerup = g.onpointercancel = () => (drag = null);
    g.onkeydown = (e) => { const d = { ArrowLeft: [-30, 0], ArrowRight: [30, 0], ArrowUp: [0, -30], ArrowDown: [0, 30] }[e.key]; if (d) { e.preventDefault(); x += d[0]; y += d[1]; clamp(); } };
    put();
    el.onclick = (e) => {
      const b = e.target.closest("[data-ask]"); if (!b) return;
      const IPC = window.__TAURI__ && window.__TAURI__.core;
      if (!IPC) return say("Лінза на весь екран працює тільки в застосунку SkyNet");
      localStorage.setItem("sk-zone-q", ASK[+b.dataset.ask][1]);
      IPC.invoke("desk_window", { action: "zone_show" }).then(() => say("Обведи на екрані те, про що питаєш")).catch((err) => say("Лінза не відкрилась: " + (err.message || err)));
    };
  }

  const PAGES = {
    memory: { cls: "mm", mount: memory }, music: { cls: "mu", mount: music }, focus: { cls: "cd", full: true, mount: focus_ }, watch: { cls: "wt", mount: watch },
    show: { cls: "sh", mount: show_ }, week: { cls: "wk", mount: week }, capsule: { cls: "cp", mount: capsule }, lens: { cls: "ln", full: true, mount: lens },
  };
  window.SkMood = { open, close, now: () => now };
})();
