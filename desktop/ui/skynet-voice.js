/* Skynet: голосовий чат. Мікрофон слухає безперервно; твоє мовлення розпізнається локально (backend, faster-whisper)
   і «друкується» в чаті як повідомлення, яке ще не відправлене. Після паузи в мовленні повідомлення йде агентові,
   а слухання триває.

   Режими активації (налаштування «Голос»): «За кнопкою», «Рація» (тримаєш клавішу — говориш, відпустив — відправлено),
   «За фразою» (фраза початку й фраза завершення). Кнопка «Заглушити» вимикає мікрофон, не зупиняючи ні відповідь, ні чат.

   Озвучка відповіді прив'язана до ЗАПУСКУ (runId): пізні події скасованого чи старого запуску ніколи не озвучуються. */
(() => {
  "use strict";
  const SILENCE_MS = 900, PARTIAL_MS = 500, BANDS = 14, MIN_SPEECH_MS = 350, TARGET_RATE = 16000;
  const BAD = /(редактор\s+субтитр|корректор|коректор|семкин|егорова|єгорова|субтитр|amara\.org|дякую\s+за\s+(перегляд|увагу)|дякуємо\s+за\s+(перегляд|увагу)|спасибо\s+за\s+(просмотр|внимание)|thanks?\s+for\s+watching|підписуйтес|продовження\s+буде|продолжение\s+следует)|^[\s.,!?…-]*(дякую|дякуємо|спасибо|thank you|thanks|до побачення|ага|угу|гм+|ем+)[\s.,!?…-]*$/i; // «галюцинації» тиші
  let S = null;
  let H = null; // хуки поточного чату: чат перемальовується, тож їх можна підмінити на ходу (rebind)
  let MUTED = false; // мікрофон заглушено (не зупиняє ні чат, ні відповідь агента)
  const CTRLS = []; // композери чатів, що вміють запускати/зупиняти голосовий чат (для рації та ключової фрази)

  /* ---------- налаштування (ST — глобальний let у index.html, не window.ST) ---------- */
  const cfg = () => {
    const s = typeof ST !== "undefined" && ST ? ST : {};
    return { mode: s.voiceMode === "ptt" || s.voiceMode === "phrase" ? s.voiceMode : "button", ptt: s.pttKey || "ControlRight", wake: (s.wakePhrase || "Skynet привіт").trim(), end: (s.endPhrase || "Skynet відбій").trim() };
  };

  /* ---------- фрази: нечіткий збіг (кирилиця/латиниця, «скайнет» ≈ «skynet») ---------- */
  const TL = { а: "a", б: "b", в: "v", г: "g", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z", и: "i", і: "i", ї: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sh", ь: "", ю: "iu", я: "ia", ы: "i", э: "e", ъ: "" };
  const skel = (w) => {
    let s = String(w).toLowerCase().replace(/[ʼ’`']/g, "");
    s = [...s].map((ch) => (TL[ch] !== undefined ? TL[ch] : ch)).join("").replace(/[^a-z0-9]/g, "");
    return s.replace(/ph/g, "f").replace(/kh/g, "h").replace(/c(?=[eiy])/g, "s").replace(/c/g, "k").replace(/q/g, "k").replace(/w/g, "v").replace(/x/g, "ks").replace(/[yj]/g, "i").replace(/(.)\1+/g, "$1");
  };
  const lev = (a, b) => {
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
    return prev[n];
  };
  const words = (t) => String(t).split(/[^\p{L}\p{N}'ʼ’]+/u).filter(Boolean);
  /* Шукає фразу в тексті. → { ok, rest } де rest — решта тексту без фрази (до неї + після), або { ok:false } */
  function matchPhrase(text, phrase) {
    const pw = words(phrase), ps = skel(pw.join("")), tw = words(text);
    if (!pw.length || ps.length < 3 || !tw.length) return { ok: false, rest: String(text || "").trim() };
    let best = null;
    for (let i = 0; i < tw.length; i++) for (let L = Math.max(1, pw.length - 1); L <= pw.length + 1 && i + L <= tw.length; L++) {
      const cs = skel(tw.slice(i, i + L).join("")); if (!cs) continue;
      const d = lev(cs, ps), lim = Math.max(1, Math.floor(ps.length * 0.22));
      if (d <= lim && (!best || d < best.d || (d === best.d && L > best.L))) best = { d, i, L };
    }
    if (!best) return { ok: false, rest: tw.join(" ") };
    return { ok: true, rest: [...tw.slice(0, best.i), ...tw.slice(best.i + best.L)].join(" ").trim(), after: tw.slice(best.i + best.L).join(" ").trim() };
  }

  /* ---------- звуковий сигнал початку/кінця ---------- */
  let beepCtx = null;
  function earcon(kind) {
    try {
      beepCtx = beepCtx || new (window.AudioContext || window.webkitAudioContext)(); beepCtx.resume && beepCtx.resume();
      const t = beepCtx.currentTime, f = kind === "on" ? [660, 880] : [880, 520];
      f.forEach((hz, i) => {
        const o = beepCtx.createOscillator(), g = beepCtx.createGain(); o.type = "sine"; o.frequency.value = hz;
        g.gain.setValueAtTime(0.0001, t + i * 0.1); g.gain.exponentialRampToValueAtTime(0.06, t + i * 0.1 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.1 + 0.09);
        o.connect(g); g.connect(beepCtx.destination); o.start(t + i * 0.1); o.stop(t + i * 0.1 + 0.1);
      });
    } catch (_) {}
  }

  /* ---- голос агента: локальна озвучка (Piper) по реченнях, поки приходить відповідь ---- */
  // run — id запуску, чию відповідь зараз озвучуємо; gen — «покоління» черги (скидання/новий запуск відсікає старі цикли)
  const T = { queue: [], playing: false, spoken: 0, audio: null, gen: 0, run: null, stopAudio: null };
  const voiceName = () => (typeof ST !== "undefined" && ST.agentVoice) || "male"; // ST — глобальний let (не window.ST): раніше тут завжди вибирався «male»
  const LOCAL_VOICE = /^(male|female|female2)$/;
  const warned = new Set();
  // помилку озвучки показуємо один раз (а не мовчимо): користувач бачить, чому голос не грає
  function warnOnce(msg) {
    if (warned.has(msg)) return; warned.add(msg);
    try { if (H && H.say) H.say(msg); else if (typeof toast === "function") toast(msg); } catch (_) {}
  }
  async function fetchWav(text, voice) {
    const b = window.SkBackend; await b.ready;
    const v = voice || voiceName();
    let r; const ac = typeof AbortController !== "undefined" ? new AbortController() : null, to = ac && setTimeout(() => ac.abort(), 30000); // сервіс не відповідає — не тримаємо чергу вічно
    try { r = await fetch(b.state.url + "/voice/speak", { method: "POST", signal: ac ? ac.signal : undefined, headers: { Authorization: "Bearer " + b.state.token, "Content-Type": "application/json" }, body: JSON.stringify({ text, voice: v }) }); }
    catch (_) { r = null; }
    finally { to && clearTimeout(to); }
    if (!r || !r.ok) {
      const j = r ? await r.json().catch(() => null) : null;
      const why = (j && j.error && j.error.message) || (r ? "Озвучка недоступна" : "немає зв'язку з backend");
      if (!LOCAL_VOICE.test(v) && v !== "off" && !voice) { // хмарний чи онлайн-голос не вдався: цю відповідь озвучуємо локальним голосом
        warnOnce(`Голос «${v}» не спрацював: ${why}. Озвучую локальним голосом.`);
        return fetchWav(text, "male");
      }
      throw new Error(why);
    }
    return URL.createObjectURL(await r.blob()); // WAV (Piper) або MP3 (Microsoft, ElevenLabs, OpenAI): <audio> грає обидва за типом відповіді
  }
  const playUrl = (url) => new Promise((res) => {
    const a = new Audio(url); T.audio = a;
    let done = false, guard = setTimeout(() => end(), 120000); // страховка: подія завершення не прийшла — не блокуємо мікрофон вічно
    const end = () => { if (done) return; done = true; clearTimeout(guard); try { URL.revokeObjectURL(url); } catch (_) {} if (T.stopAudio === stop) T.stopAudio = null; res(); };
    const stop = () => { try { a.pause(); } catch (_) {} end(); };
    T.stopAudio = stop; // скидання черги одразу завершує очікування цього шматка
    a.onloadedmetadata = () => { if (isFinite(a.duration)) { clearTimeout(guard); guard = setTimeout(() => end(), a.duration * 1000 + 6000); } };
    a.onended = end;
    a.onerror = () => { warnOnce("Не вдалося відтворити звук озвучки"); end(); };
    a.play().catch((e) => { warnOnce("Звук не відтворюється: " + (e && e.message || "браузер заблокував")); end(); });
  });
  async function pump() {
    if (T.playing) return; T.playing = true; const gen = T.gen;
    let ahead = null; // синтез наступного шматка йде паралельно з відтворенням поточного — без пауз між реченнями
    try {
      while (gen === T.gen && (ahead || T.queue.length)) {
        const url = await (ahead || fetchWav(T.queue.shift())); ahead = null;
        if (gen !== T.gen) { URL.revokeObjectURL(url); break; }
        if (T.queue.length) { ahead = fetchWav(T.queue.shift()); ahead.catch(() => {}); }
        await playUrl(url);
      }
    } catch (e) { if (gen === T.gen) { T.queue.length = 0; warnOnce("Озвучка не спрацювала: " + (e && e.message || "невідома помилка")); } }
    if (gen !== T.gen) return; // чергу скинули або почався новий запуск: цей цикл застарів і не має чіпати стан нового (раніше саме це давало подвійне читання)
    T.playing = false; T.audio = null;
    if (T.queue.length) pump(); // шматки, що прийшли, поки закінчувався цикл
  }
  const clean = (t) => t.replace(/```[\s\S]*?```/g, " ").replace(/[*_#>|~]+/g, " ").replace(/\s+/g, " ").trim();
  function clearSpeech() { // обриває звук і порожнить чергу, але не чіпає стан «агент думає»
    T.gen++; T.queue.length = 0; T.spoken = 0;
    const stop = T.stopAudio; T.stopAudio = null; T.audio = null; T.playing = false;
    try { stop && stop(); } catch (_) {}
  }
  const speakApi = {
    /* повне скидання: стара відповідь замовкає, пізні події тієї відповіді більше не озвучуються */
    reset() { clearSpeech(); T.run = null; if (S) S.waiting = false; },
    /* початок нового запуску: усе від попереднього замовкає, лічильник озвученого починається з нуля */
    begin(runId) { clearSpeech(); T.run = runId == null ? null : String(runId); return T.run; },
    /* full — увесь текст відповіді НА ЦЬОМУ ЗАПУСКУ на цей момент; озвучуємо лише завершені речення */
    feed(full, done, runId) {
      if (runId != null && String(runId) !== T.run) return; // подія старого/скасованого запуску
      if (done && S) S.waiting = false;
      if (voiceName() === "off" || !S) return;
      if (full.length < T.spoken) return; // текст «зменшився» — це не наша відповідь
      const rest = full.slice(T.spoken); let cut = 0, m; const re = /[.!?…]+(\s|$)|\n/g;
      while ((m = re.exec(rest))) cut = m.index + m[0].length;
      if (!done && !cut && T.spoken === 0) { // перший шматок відповіді озвучуємо не чекаючи кінця речення: за комою/двокрапкою або після ~5 слів
        const clause = /[,;:—–]\s/g; let c;
        while ((c = clause.exec(rest))) if (c.index >= 14) { cut = c.index + c[0].length; break; }
        if (!cut && rest.length >= 38) { const sp = rest.lastIndexOf(" ", 46); if (sp >= 20) cut = sp + 1; }
      }
      const chunk = done ? rest : rest.slice(0, cut);
      if (!chunk.trim()) return;
      T.spoken += chunk.length;
      const text = clean(chunk); if (text.length > 1) { T.queue.push(text); pump(); }
    },
    say(text) { const t = clean(text); if (t) { T.queue.push(t); pump(); } },
    get busy() { return T.playing || T.queue.length > 0; },
  };

  function wavOf(chunks, rate) {
    let n = 0; chunks.forEach((c) => (n += c.length));
    const all = new Float32Array(n); let o = 0; chunks.forEach((c) => { all.set(c, o); o += c.length; });
    let peak = 0; for (let i = 0; i < n; i++) { const a = Math.abs(all[i]); if (a > peak) peak = a; }
    if (peak > 0.002 && peak < 0.6) { const gain = Math.min(9, 0.85 / peak); for (let i = 0; i < n; i++) all[i] *= gain; } // тихий запис (шепіт) доводимо до нормальної гучності
    const ratio = rate / TARGET_RATE, len = Math.floor(n / ratio), pcm = new Int16Array(len);
    for (let i = 0; i < len; i++) {
      const a = Math.floor(i * ratio), b = Math.min(n, Math.floor((i + 1) * ratio)); let s = 0;
      for (let j = a; j < b; j++) s += all[j];
      const v = Math.max(-1, Math.min(1, s / Math.max(1, b - a))); pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    const buf = new ArrayBuffer(44 + len * 2), dv = new DataView(buf), w = (p, t) => [...t].forEach((ch, i) => dv.setUint8(p + i, ch.charCodeAt(0)));
    w(0, "RIFF"); dv.setUint32(4, 36 + len * 2, true); w(8, "WAVEfmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, TARGET_RATE, true); dv.setUint32(28, TARGET_RATE * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, "data"); dv.setUint32(40, len * 2, true);
    new Int16Array(buf, 44).set(pcm);
    return new Blob([buf], { type: "audio/wav" });
  }

  async function transcribe(blob) {
    const b = window.SkBackend; await b.ready;
    const r = await fetch(b.state.url + "/voice/transcribe?language=uk", { method: "POST", headers: { Authorization: "Bearer " + b.state.token, "Content-Type": "audio/wav" }, body: blob });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error((j && j.error && j.error.message) || "Розпізнавання недоступне");
    return (j && j.text || "").trim();
  }

  /* ---------- вигляд «живої» бульбашки ---------- */
  if (typeof document !== "undefined" && document.head) {
    const css = document.createElement("style");
    css.textContent = `
.voice-live .vt:empty::before{content:"Слухаю";opacity:.5}
.voice-live .vdots{display:none;margin-left:6px;vertical-align:middle}
.voice-live.is-wait .vdots,.voice-live.is-final .vdots{display:inline-flex;gap:3px}
.voice-live .vdots b{width:4px;height:4px;border-radius:50%;background:var(--acc);opacity:.35;animation:vdot 1.1s ease-in-out infinite}
.voice-live .vdots b:nth-child(2){animation-delay:.18s}.voice-live .vdots b:nth-child(3){animation-delay:.36s}
.voice-live.is-final .vcur{display:none}.voice-live.is-final .m{opacity:.62}
.voice-live .vcur{animation:vpulse 1.2s ease-in-out infinite}
@keyframes vdot{0%,100%{opacity:.25;transform:translateY(0)}50%{opacity:1;transform:translateY(-2px)}}
@keyframes vpulse{0%,100%{opacity:.25}50%{opacity:1}}
.sk-mute{position:absolute;right:48px;bottom:8px;z-index:11;width:32px;height:32px;padding:0;border:0;border-radius:999px;background:transparent;color:var(--mut);cursor:default;display:none;align-items:center;justify-content:center;transition:color .2s,background .2s,opacity .2s;outline:none}
.sk-mute svg{width:17px;height:17px}.sk-mute:hover{background:color-mix(in srgb,var(--ink) 10%,transparent);color:var(--ink)}.sk-mute:focus-visible{box-shadow:0 0 0 2px var(--acc)}
.sk-mute .on{display:none}.sk-mute.muted .on{display:block}.sk-mute.muted .off{display:none}.sk-mute.muted{color:#e8836f;background:color-mix(in srgb,#e8836f 16%,transparent)}
.sk-cmp.rec .sk-mute{display:flex}
.sk-cmp.rec .sk-wave{right:84px}.sk-cmp.rec .sk-vs{right:226px}
.sk-cmp[data-vs="muted"] .sk-wave i{opacity:.25;background:var(--mut)}.sk-cmp[data-vs="muted"] .sk-vs{color:#e8836f}
.sk-cmp[data-vs="recognizing"] .sk-vs,.sk-cmp[data-vs="reconnecting"] .sk-vs{color:var(--acc);animation:vpulse 1.2s ease-in-out infinite}
.sk-cmp[data-vs="ptt"] .sk-vs{color:var(--mut)}
@media(prefers-reduced-motion:reduce){.voice-live .vcur,.voice-live .vdots b,.sk-cmp[data-vs] .sk-vs{animation:none}}`;
    document.head.append(css);
  }
  function liveBubble() {
    const hooks = { box: () => H && H.box() };
    let el = null, shown = "", target = "", timer = 0, mode = "wait";
    const ensure = () => {
      const box = hooks.box(); if (!box) return null;
      if (!el || !el.isConnected) {
        el = document.createElement("div"); el.className = "mline u voice-live";
        el.innerHTML = '<div class="m u"><span class="vt"></span><i class="vcur"></i><i class="vdots"><b></b><b></b><b></b></i></div>';
        box.querySelector(".typing")?.remove(); box.append(el);
      }
      el.classList.toggle("is-wait", mode === "wait" && !shown); el.classList.toggle("is-final", mode === "final");
      return el;
    };
    const paint = () => { const e = ensure(); if (!e) return; e.querySelector(".vt").textContent = shown; const box = hooks.box(); if (box) box.scrollTop = box.scrollHeight; };
    const step = () => {
      if (shown === target) { timer = 0; return; }
      if (!target.startsWith(shown)) { let i = 0; while (i < shown.length && shown[i] === target[i]) i++; shown = shown.slice(0, i); } // уточнення тексту: відкочуємось до спільного початку
      else shown = target.slice(0, shown.length + Math.max(1, Math.ceil((target.length - shown.length) / 6)));
      paint(); timer = setTimeout(step, 28);
    };
    return {
      set(text) { target = text; if (!timer) step(); else paint(); },
      clear() { clearTimeout(timer); timer = 0; shown = target = ""; mode = "wait"; el?.remove(); el = null; },
      get text() { return target; },
      showListening() { shown = target = ""; mode = "wait"; paint(); },
      /* «Обробляю…»: текст стабільний, іде повний фінальний прохід — крапки замість курсора */
      finalizing() { mode = "final"; paint(); },
    };
  }

  /* Потокове розпізнавання: PCM 16 кГц іде в backend шматками, слова з'являються наживо (WebSocket /voice/stream).
     Токен — першим повідомленням, а не в адресі. Якщо потоку немає — розпізнавання по HTTP; обрив з'єднання
     відновлюється сам (з наростаючою паузою), а користувач бачить статус «З'єднуюсь…». */
  function openStream(st) {
    const b = window.SkBackend; if (!b || !b.state.url) return null;
    let ws; try { ws = new WebSocket(b.state.url.replace(/^http/, "ws") + "/voice/stream"); } catch (_) { return null; }
    ws.binaryType = "arraybuffer";
    const s = { ws, ready: false, failed: false, fatal: false, onFinal: null };
    ws.onopen = () => ws.send(JSON.stringify({ type: "auth", token: b.state.token, language: "uk" }));
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch (_) { return; }
      if (m.type === "ready") { s.ready = true; st.wsTries = 0; st.reconnecting = false; }
      else if (m.type === "partial") {
        if (S === st && st.speaking) {
          // сервер (Silero VAD) каже, чи в записі справді мовлення: клавіші й шум не вважаємо голосом
          if (m.speech === true) st.confirmed = true; else if (m.speech === false && !st.confirmed) st.nospeech = true;
          const full = ((m.stable || "") + " " + (m.tail || "")).trim(); if (full !== st.lastText) { st.lastText = full; st.lastTextAt = Date.now(); }
          // у бульбашці лише СТАБІЛЬНИЙ текст, що тільки дописується: речення не перебудовується на очах
          const stb = (m.stable || "").trim(), nz = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, "").replace(/\s+/g, " ").trim();
          if (stb && !BAD.test(stb) && stb.length > (st.shown || "").length && nz(stb).startsWith(nz(st.shown || ""))) { st.shown = stb; st.bubble.set(stb); }
        }
      }
      else if (m.type === "final") { const f = s.onFinal; s.onFinal = null; f && f(m.text || ""); }
      else if (m.type === "error") { s.failed = true; s.fatal = true; const f = s.onFinal; s.onFinal = null; f && f(null); } // напр. не встановлено локальне розпізнавання: повтори марні
    };
    const down = () => {
      if (s.down) return; s.down = true; s.ready = false; s.failed = true;
      const f = s.onFinal; s.onFinal = null; f && f(null);
      if (S !== st || st.stream$ !== s || st.closing || s.fatal) return; // сесію закрито або повторювати немає сенсу
      st.wsTries = (st.wsTries || 0) + 1; if (st.wsTries > 8) return; // далі працює розпізнавання по HTTP
      st.reconnecting = true;
      st.rt = setTimeout(() => { if (S !== st || st.closing) return; const n = openStream(st); if (n) st.stream$ = n; }, Math.min(15000, 600 * 2 ** (st.wsTries - 1)));
    };
    ws.onclose = down; ws.onerror = down;
    return s;
  }
  // ресемплер 48/44.1 кГц → 16 кГц зі станом між шматками + м'яке АРУ: тихе мовлення (шепіт) доводиться до робочої гучності
  function makePcm(rate) {
    const r = { pos: 0, sum: 0, cnt: 0, env: 0.02 }, ratio = rate / 16000;
    return (c) => {
      let peak = 0; for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > peak) peak = a; }
      r.env = r.env * 0.9 + peak * 0.1;
      const gain = r.env < 0.02 ? 1 : Math.max(1, Math.min(3, 0.3 / r.env)); // тишу не підсилюємо: інакше шум стає «мовленням»
      const out = [];
      for (let i = 0; i < c.length; i++) {
        r.sum += c[i] * gain; r.cnt++; r.pos += 1;
        if (r.pos >= ratio) { out.push(r.sum / r.cnt); r.pos -= ratio; r.sum = 0; r.cnt = 0; }
      }
      const pcm = new Int16Array(out.length);
      for (let i = 0; i < out.length; i++) { const v = Math.max(-1, Math.min(1, out[i])); pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff; }
      return pcm;
    };
  }
  /* Аудіопотік поза головним потоком: AudioWorklet збирає кадри по 2048 семплів у власному аудіопотоці браузера,
     тож мікрофон не «заїкається», коли вікно зайняте (перемальовка, довга відповідь). Немає AudioWorklet — старий ScriptProcessor. */
  const TAP_CODE = "class SkTap extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(2048);this.n=0}" +
    "process(i){const c=i[0]&&i[0][0];if(c){for(let k=0;k<c.length;k++){this.b[this.n++]=c[k];if(this.n===2048){this.port.postMessage(this.b.slice(0));this.n=0}}}return true}}" +
    "registerProcessor('sk-tap',SkTap);";
  async function tapNode(ctx, onChunk) {
    if (!ctx.audioWorklet || typeof AudioWorkletNode === "undefined") return null;
    if (!ctx.__skTap) ctx.__skTap = ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([TAP_CODE], { type: "application/javascript" })));
    await ctx.__skTap;
    const n = new AudioWorkletNode(ctx, "sk-tap", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
    n.port.onmessage = (e) => onChunk(e.data);
    return n;
  }
  const getMic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });

  /* ---------- голосовий чат ---------- */
  async function start(hooks) {
    if (S) { H = hooks; return true; }
    H = hooks;
    let stream;
    try { stream = await getMic(); }
    catch (_) { H = null; hooks.say("Немає доступу до мікрофона"); return false; }
    stopWake(); // ключова фраза більше не потрібна: чат уже слухає
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    // ланцюг обробки: прибираємо гул (<75 Гц), стискаємо динаміку й підсилюємо тихе — шепіт доходить до моделі чітким
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 75; hp.Q.value = 0.7;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -50; comp.knee.value = 30; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.22;
    const makeup = ctx.createGain(); makeup.gain.value = 1.8;
    hp.connect(comp); comp.connect(makeup);
    const an = ctx.createAnalyser(); an.fftSize = 64; makeup.connect(an);
    const bubble = liveBubble(), fq = new Uint8Array(an.frequencyBinCount);
    const st = { stream, ctx, hp, makeup, an, bubble, noise: 0.01, speaking: false, utt: [], pre: [], lastVoice: 0, startedAt: 0, loud: 0, busy: false, tick: 0, raf: 0, seq: 0, waiting: false, phase: "", muted: MUTED, finishing: 0, held: false, lastFrame: Date.now(), wsTries: 0, closing: false };
    S = st;
    st.toPcm = makePcm(ctx.sampleRate);
    st.stream$ = openStream(st);
    const live = () => !!(st.stream$ && st.stream$.ready && !st.stream$.failed && st.stream$.ws.readyState === 1);
    const sendPcm = (c) => { if (live()) { const pcm = st.toPcm(c); if (pcm.length) st.stream$.ws.send(pcm.buffer); } };

    /* мікрофон і вузол обробки можна перез'єднати: пристрій відключили, система приспала контекст — чат не «глухне» */
    const connectSource = (strm) => {
      try { st.src && st.src.disconnect(); } catch (_) {}
      st.stream = strm; st.src = ctx.createMediaStreamSource(strm); st.src.connect(hp); st.track = strm.getAudioTracks()[0] || null;
      applyTrack();
    };
    const wantOpen = () => !st.muted && (cfg().mode !== "ptt" || st.held);
    const applyTrack = () => { if (st.track) st.track.enabled = wantOpen(); };
    const makeProc = () => {
      try { if (st.proc) { st.proc.onaudioprocess = null; if (st.proc.port) st.proc.port.onmessage = null; st.proc.disconnect(); } } catch (_) {}
      st.proc = null; st.lastFrame = Date.now();
      const gen = (st.procGen = (st.procGen || 0) + 1);
      const legacy = () => {
        if (gen !== st.procGen || S !== st) return;
        st.proc = ctx.createScriptProcessor(2048, 1, 1); makeup.connect(st.proc); st.proc.connect(ctx.destination);
        st.proc.onaudioprocess = onFrame; st.lastFrame = Date.now();
      };
      tapNode(ctx, (c) => onFrame({ inputBuffer: { getChannelData: () => c } })).then((n) => {
        if (!n) return legacy();
        if (gen !== st.procGen || S !== st) { try { n.port.onmessage = null; n.disconnect(); } catch (_) {} return; }
        st.proc = n; makeup.connect(n); n.connect(ctx.destination); st.lastFrame = Date.now();
      }).catch(legacy);
    };
    connectSource(stream);

    const setPhase = () => {
      const ptt = cfg().mode === "ptt";
      const phase = st.muted ? "muted" : speakApi.busy ? "speaking" : st.finishing ? "recognizing" : st.speaking ? (st.confirmed || !live() ? "hearing" : "listening")
        : st.waiting ? "thinking" : st.reconnecting && !live() ? "reconnecting" : ptt ? "ptt" : "listening";
      if (phase !== st.phase) { st.phase = phase; H && H.phase && H.phase(phase, { ptt: cfg().ptt }); }
    };
    let healthT = 0;
    const lv = () => {
      an.getByteFrequencyData(fq);
      const usable = Math.floor(fq.length * 0.75), k = Math.max(1, Math.floor(usable / BANDS)); // верхні частоти майже порожні
      const out = Array.from({ length: BANDS }, (_, i) => { let s = 0; for (let j = 0; j < k; j++) s += fq[i * k + j] || 0; return Math.min(1, (s / k / 255) * 1.35); });
      if (st.waiting && Date.now() - (st.waitAt || 0) > 90000) st.waiting = false; // страховка: «думаю» не може тривати вічно
      setPhase();
      if (st.phase === "speaking" || st.phase === "thinking" || st.phase === "recognizing" || st.phase === "reconnecting") { // агент говорить/думає: хвиля «дихає», щоб було видно — слухання живе
        const t = performance.now() / 1000;
        for (let i = 0; i < BANDS; i++) out[i] = st.phase === "speaking" ? 0.25 + 0.35 * Math.abs(Math.sin(t * 5 + i * 0.7)) : 0.12 + 0.1 * Math.sin(t * 2.2 + i * 0.5);
      } else if (st.muted) out.fill(0);
      H && H.level(out);
      const now = Date.now();
      if (now - healthT > 1500) { healthT = now; health(); }
      st.raf = requestAnimationFrame(lv);
    };
    // «лікування» слуху: контекст приспано, пристрій відключено, вузол обробки перестав викликатись
    let reacq = 0;
    const health = () => {
      if (S !== st) return;
      try { if (ctx.state !== "running") ctx.resume().catch(() => {}); } catch (_) {}
      applyTrack();
      const ended = !st.track || st.track.readyState === "ended";
      if (ended && Date.now() - reacq > 3000) { reacq = Date.now(); getMic().then((s2) => { if (S !== st) { s2.getTracks().forEach((t) => t.stop()); return; } try { st.stream.getTracks().forEach((t) => t.stop()); } catch (_) {} connectSource(s2); }).catch(() => {}); }
      else if (ctx.state === "running" && Date.now() - st.lastFrame > 3000) makeProc();
      if (!st.stream$ && !st.rt) { const n = openStream(st); if (n) st.stream$ = n; } // потік так і не відкрився: пробуємо знову
    };
    lv();

    const partial = async () => {
      if (live()) return; // слова приходять із потоку; HTTP-розпізнавання — лише запасний шлях
      if (st.busy || !st.speaking || !st.utt.length) return;
      st.busy = true; const mine = ++st.seq;
      try { const t = await transcribe(wavOf(st.utt, ctx.sampleRate)); if (S === st && mine === st.seq && st.speaking && t && !BAD.test(t)) bubble.set(t); }
      catch (e) { if (!st.warned) { st.warned = true; H && H.say(e.message); } }
      st.busy = false;
    };

    /* початок фрази: передзапис теж іде в потік */
    const beginUtterance = (now, rms) => {
      st.speaking = true; st.voicedN = 0; st.peak = rms; st.lastText = ""; st.lastTextAt = 0; st.shown = ""; st.confirmed = false; st.nospeech = false;
      st.startedAt = now; st.lastVoice = now; st.utt = [...st.pre]; st.pre = []; bubble.showListening(); st.tick = setInterval(partial, PARTIAL_MS);
      if (live()) { st.stream$.ws.send(JSON.stringify({ type: "reset" })); st.utt.forEach(sendPcm); }
    };
    const cancelUtterance = () => {
      st.speaking = false; clearInterval(st.tick); st.tick = 0; st.utt = []; st.pre = []; st.loud = 0;
      if (!st.finishing) bubble.clear();
      if (live()) st.stream$.ws.send(JSON.stringify({ type: "reset" }));
    };

    /* кінець фрази: фінали виконуються по черзі (нова фраза не затирає попередню), а мікрофон тим часом слухає далі */
    const finish = (forced) => {
      st.speaking = false; clearInterval(st.tick); st.tick = 0;
      const job = { chunks: st.utt, spokeMs: Date.now() - st.startedAt, voicedN: st.voicedN || 0, noSpeech: st.nospeech && !st.confirmed, text0: bubble.text, forced: !!forced };
      st.utt = [];
      st.chain = (st.chain || Promise.resolve()).then(() => runFinish(job)).catch(() => {});
    };
    const idleBubble = () => { if (!st.speaking) bubble.clear(); };
    async function runFinish(job) {
      st.finishing++;
      try {
        if (job.noSpeech) { idleBubble(); return; } // сервер не знайшов у записі мовлення
        if (job.spokeMs < (job.forced ? 250 : MIN_SPEECH_MS) || !job.chunks.length || (!job.forced && job.voicedN < 6)) { idleBubble(); return; } // замало справжнього голосу — це шум
        bubble.finalizing();
        for (let i = 0; i < 50 && st.busy; i++) await new Promise((r) => setTimeout(r, 60)); // HTTP-проміжний запит довше 3 с не чекаємо
        let text = job.text0, got = false;
        if (live()) { // фінальний повний прохід по запису в потоці: найточніший текст
          try {
            const final = await new Promise((resolve) => { const t = setTimeout(() => { st.stream$.onFinal = null; resolve(null); }, 7000); st.stream$.onFinal = (x) => { clearTimeout(t); resolve(x); }; st.stream$.ws.send(JSON.stringify({ type: "final" })); });
            if (final) { text = final; got = true; }
          } catch (_) { /* нижче — запасний шлях */ }
        }
        if (!got) { try { text = (await transcribe(wavOf(job.chunks, ctx.sampleRate))) || text; } catch (_) { /* лишаємо останній частковий */ } }
        idleBubble();
        if (S !== st || !text || BAD.test(text)) return;
        // фраза завершення («Skynet відбій»): не йде агентові; решта тексту (якщо є) відправляється, чат закривається
        const c = cfg();
        if (c.mode === "phrase" && c.end) {
          const m = matchPhrase(text, c.end);
          if (m.ok) {
            const rest = m.rest;
            if (rest && words(rest).length >= 2) { st.waiting = true; st.waitAt = Date.now(); H && H.submit(rest); }
            earcon("off"); setTimeout(() => endChat(), rest ? 600 : 0);
            return;
          }
        }
        st.waiting = true; st.waitAt = Date.now(); H && H.submit(text);
      } finally { st.finishing--; }
    }

    /* заглушений мікрофон і «Рація»: кадри або ігноруються, або потрапляють у фразу лише поки тримають клавішу */
    function onFrame(e) {
      const d = e.inputBuffer.getChannelData(0), c = new Float32Array(d); let sum = 0;
      st.lastFrame = Date.now();
      if (st.muted) { st.pre = []; st.loud = 0; st.barge = 0; return; }
      for (let i = 0; i < c.length; i++) sum += c[i] * c[i];
      const mode = cfg().mode;
      const rms = Math.sqrt(sum / c.length), now = Date.now(), voiced = rms > Math.max(0.012, st.noise * 3);
      st.peak = Math.max((st.peak || 0) * 0.998, rms); // рівень голосу цієї фрази: кінець мовлення міряємо відносно нього, а не фіксованим порогом
      const endThr = Math.max(0.012, st.noise * 2.3, st.peak * 0.22);
      if (mode === "ptt") { // рація: фраза починається й закінчується клавішею, а не тишею
        if (!st.held && !st.speaking) { st.pre = []; return; }
        if (st.speaking) { st.utt.push(c); sendPcm(c); if (voiced) st.voicedN++; if (st.utt.length > 700) finish(true); }
        else { st.pre.push(c); if (st.pre.length > 6) st.pre.shift(); }
        return;
      }
      if (speakApi.busy && !st.speaking) { // агент говорить: власну озвучку не слухаємо, але гучний голос користувача його перериває
        st.pre = [];
        st.barge = rms > Math.max(0.06, st.noise * 6) ? st.barge + 1 : 0;
        if (st.barge >= 3) { st.barge = 0; speakApi.reset(); st.waiting = false; if (H && H.interrupt) H.interrupt(); }
        return;
      }
      if (!st.speaking) {
        if (rms < Math.max(0.02, st.noise * 2)) st.noise = Math.min(0.015, st.noise * 0.96 + rms * 0.04); // голос і різкі звуки шум не підіймають: поріг лишається стабільним
        st.pre.push(c); if (st.pre.length > 6) st.pre.shift();
        st.loud = voiced ? st.loud + 1 : 0;
        if (st.loud >= 4) beginUtterance(now, rms); // ~170 мс стабільного голосу, а не клац/шурхіт
      } else {
        st.utt.push(c); sendPcm(c);
        if (st.nospeech && !st.confirmed && now - st.startedAt > 1200) { cancelUtterance(); return; } // шум чи клавіші: скасовуємо, нічого не відправляємо
        if (voiced) st.voicedN++;
        if (rms > endThr) st.lastVoice = now;
        if (now - st.lastVoice > SILENCE_MS) finish();
        else if (live() && st.lastTextAt && now - st.lastTextAt > 1800 && now - st.lastVoice > 450 && st.utt.length > 8) finish(); // текст давно не змінюється — фраза закінчена, навіть якщо фон гуде
        if (st.utt.length > 700) finish(); // ≈ 90 с монологу — відправляємо, далі слухаємо
      }
    }
    makeProc();

    /* керування ззовні (заглушення, рація) */
    st.api = {
      mute(on) {
        st.muted = !!on; applyTrack();
        if (st.muted && st.speaking) cancelUtterance();
        if (H && H.muted) H.muted(st.muted);
        setPhase();
      },
      pttDown() {
        if (st.held || st.muted) return;
        st.held = true; applyTrack();
        if (speakApi.busy) { speakApi.reset(); H && H.interrupt && H.interrupt(); } // натиснув рацію — агент замовкає
        beginUtterance(Date.now(), 0.05); st.confirmed = true; // у рації мовлення визначає людина, а не VAD
      },
      pttUp() {
        if (!st.held) return;
        setTimeout(() => { st.held = false; if (st.speaking) finish(true); applyTrack(); }, 260); // хвостик, щоб не обрізати останній склад
      },
    };
    if (H && H.muted) H.muted(st.muted);
    return true;
  }

  async function stop() {
    const st = S; if (!st) return; S = null; st.closing = true;
    cancelAnimationFrame(st.raf); clearInterval(st.tick); clearTimeout(st.rt); try { st.proc.onaudioprocess = null; } catch (_) {}
    try { st.stream$ && st.stream$.ws.close(); } catch (_) {}
    try { st.stream.getTracks().forEach((t) => t.stop()); } catch (_) {} st.ctx.close().catch(() => {});
    st.bubble.clear(); speakApi.reset(); H = null;
    if (MUTED) { MUTED = false; CTRLS.forEach((c) => { try { c.hooks.muted && c.hooks.muted(false); } catch (_) {} }); } // новий голосовий чат не починається заглушеним
    setTimeout(wakeMaybe, 400); // у режимі фрази знову слухаємо ключову фразу
  }
  const pickCtrl = () => { for (let i = CTRLS.length - 1; i >= 0; i--) if (CTRLS[i].alive()) return CTRLS[i]; return null; };
  const endChat = () => { const c = (H && CTRLS.find((x) => x.hooks === H && x.alive())) || pickCtrl(); if (c) c.stop(); else stop(); };
  async function ensureChat() { // запускає голосовий чат у відкритому чаті (за потреби відкриває чат)
    if (S) return true;
    let c = pickCtrl();
    if (!c) { try { if (typeof openApp === "function") openApp("chat"); } catch (_) {} for (let i = 0; i < 25 && !c; i++) { await new Promise((r) => setTimeout(r, 120)); c = pickCtrl(); } }
    if (!c) return false;
    await c.start(); return !!S;
  }

  /* ---------- мікрофон: заглушити / увімкнути ---------- */
  function setMuted(on) {
    MUTED = !!on;
    if (S) S.api.mute(MUTED); else if (H && H.muted) H.muted(MUTED);
    if (MUTED) stopWake(); else wakeMaybe();
    CTRLS.forEach((c) => { try { c.hooks.muted && c.hooks.muted(MUTED); } catch (_) {} });
  }

  /* ---------- рація: тримаєш клавішу — говориш ---------- */
  const comboOf = (e) => (e.ctrlKey && !/^Control/.test(e.code) ? "Ctrl+" : "") + (e.altKey && !/^Alt/.test(e.code) ? "Alt+" : "") + (e.shiftKey && !/^Shift/.test(e.code) ? "Shift+" : "") + e.code;
  const keyMatches = (e, want) => { const w = String(want || ""); return w.includes("+") ? comboOf(e) === w : e.code === w; };
  let pttOn = false;
  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("keydown", async (e) => {
      const c = cfg(); if (c.mode !== "ptt" || e.repeat || !keyMatches(e, c.ptt) || pttOn || MUTED) return;
      pttOn = true; e.preventDefault();
      if (!S) { if (!(await ensureChat())) { pttOn = false; return; } }
      if (pttOn && S) S.api.pttDown();
    }, true);
    document.addEventListener("keyup", (e) => {
      const c = cfg(); if (!pttOn) return;
      const w = String(c.ptt); if (!(e.code === w || (w.includes("+") && w.endsWith(e.code)) || (w.includes("+") && /^(Control|Alt|Shift)/.test(e.code)))) return;
      pttOn = false; if (S) S.api.pttUp();
    }, true);
    addEventListener("blur", () => { if (pttOn) { pttOn = false; if (S) S.api.pttUp(); } }); // втратили фокус — відпускаємо, щоб мікрофон не лишився відкритим
  }

  /* ---------- ключова фраза: легкий слухач, поки голосовий чат вимкнено ---------- */
  const Wake = { on: false, starting: false, stream: null, ctx: null, proc: null, status: "", seg: null, last: 0, busy: false };
  const wakeStatus = (t) => { Wake.status = t; try { dispatchEvent(new CustomEvent("sk-wake", { detail: t })); } catch (_) {} };
  async function wakeMaybe() {
    if (cfg().mode !== "phrase" || S || MUTED || Wake.on || Wake.starting) return;
    Wake.starting = true;
    try {
      // фраза слухає постійно, тому аудіо не має іти в хмару: потрібне локальне розпізнавання
      const b = window.SkBackend; await b.ready;
      const info = await b.api("/voice/engine").catch(() => null);
      if (info && /^cloud:/.test(info.model || "")) { wakeStatus("Для ключової фрази обери локальну модель розпізнавання (зараз хмарна: аудіо йшло б у хмару)"); return; }
      const stream = await getMic().catch(() => null);
      if (!stream) { wakeStatus("Немає доступу до мікрофона"); return; }
      if (S || cfg().mode !== "phrase" || MUTED) { stream.getTracks().forEach((t) => t.stop()); return; }
      const ctx = new (window.AudioContext || window.webkitAudioContext)(), src = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(2048, 1, 1);
      src.connect(proc); proc.connect(ctx.destination);
      Object.assign(Wake, { on: true, stream, ctx, proc, noise: 0.01, loud: 0, pre: [], seg: null, quiet: 0 });
      proc.onaudioprocess = (e) => wakeFrame(new Float32Array(e.inputBuffer.getChannelData(0)));
      wakeStatus("Слухаю фразу «" + cfg().wake + "»");
    } catch (e) { wakeStatus("Не вдалося запустити слухача фрази"); }
    finally { Wake.starting = false; }
  }
  function stopWake() {
    if (!Wake.on) return; Wake.on = false;
    try { Wake.proc.onaudioprocess = null; Wake.stream.getTracks().forEach((t) => t.stop()); Wake.ctx.close().catch(() => {}); } catch (_) {}
    Wake.stream = Wake.ctx = Wake.proc = Wake.seg = null; wakeStatus("");
  }
  function wakeFrame(c) {
    if (!Wake.on) return;
    let sum = 0; for (let i = 0; i < c.length; i++) sum += c[i] * c[i];
    const rms = Math.sqrt(sum / c.length), voiced = rms > Math.max(0.015, Wake.noise * 3.2);
    if (speakApi.busy) { Wake.seg = null; Wake.pre = []; return; } // власну озвучку не слухаємо
    if (!Wake.seg) {
      if (rms < Math.max(0.02, Wake.noise * 2)) Wake.noise = Math.min(0.015, Wake.noise * 0.96 + rms * 0.04);
      Wake.pre.push(c); if (Wake.pre.length > 5) Wake.pre.shift();
      Wake.loud = voiced ? Wake.loud + 1 : 0;
      if (Wake.loud >= 3) Wake.seg = { chunks: [...Wake.pre], voiced: Wake.loud, quiet: 0, start: Date.now() };
      return;
    }
    Wake.seg.chunks.push(c); if (voiced) { Wake.seg.voiced++; Wake.seg.quiet = 0; } else Wake.seg.quiet++;
    const long = Wake.seg.chunks.length > 4.5 * 48000 / 2048;
    if (Wake.seg.quiet > 14 || long) { // ~0,6 с тиші після фрази, або запис задовгий
      const seg = Wake.seg; Wake.seg = null; Wake.loud = 0; Wake.pre = [];
      const secs = seg.chunks.length * 2048 / (Wake.ctx ? Wake.ctx.sampleRate : 48000);
      if (seg.voiced >= 6 && secs >= 0.5 && !Wake.busy && Date.now() - Wake.last > 1200) wakeSegment(seg, secs);
    }
  }
  async function wakeSegment(seg) {
    Wake.busy = true; Wake.last = Date.now();
    try {
      const text = await transcribe(wavOf(seg.chunks, Wake.ctx ? Wake.ctx.sampleRate : 48000)); // лише короткий уривок і лише на локальний backend
      if (!Wake.on || !text || BAD.test(text)) return;
      const m = matchPhrase(text, cfg().wake);
      if (!m.ok) return;
      stopWake(); earcon("on");
      const rest = (m.after || "").trim();
      if (await ensureChat() && rest && words(rest).length >= 1 && H) setTimeout(() => { H && H.submit(rest); if (S) { S.waiting = true; S.waitAt = Date.now(); } }, 250); // «Skynet привіт, відкрий хром» — перша команда одразу
    } catch (_) { /* розпізнавання недоступне — спробуємо з наступним уривком */ }
    finally { Wake.busy = false; if (!S) wakeMaybe(); }
  }
  // зміна режиму в налаштуваннях і старт застосунку
  function applyMode() {
    const mode = cfg().mode;
    if (mode !== "phrase") stopWake(); else wakeMaybe();
    if (S) { S.api.mute(S.muted); }
    pttOn = false;
  }
  if (typeof window !== "undefined" && window.addEventListener) setTimeout(() => { try { wakeMaybe(); } catch (_) {} }, 3500);

  window.SkVoice = {
    start, stop, applyMode,
    rebind(h) { if (S) { H = h; if (S.phase) h.phase && h.phase(S.phase, { ptt: cfg().ptt }); if (h.muted) h.muted(S.muted); } },
    register(ctrl) { if (ctrl && ctrl.hooks && !CTRLS.includes(ctrl)) { CTRLS.push(ctrl); if (CTRLS.length > 12) CTRLS.splice(0, CTRLS.length - 12); } },
    mute: setMuted, toggleMute() { setMuted(!MUTED); return MUTED; },
    get muted() { return MUTED; },
    get active() { return !!S; },
    get wakeStatus() { return Wake.status; },
    matchPhrase,
    ...speakApi,
  };
  // для тестів логіки (node): внутрішній стан не показуємо у звичайній роботі
  window.SkVoice._t = { T, skel, matchPhrase, setSession(x) { S = x; }, cfg };
})();
