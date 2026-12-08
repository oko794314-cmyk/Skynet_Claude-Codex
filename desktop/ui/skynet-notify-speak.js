/* Skynet: голосові сповіщення. Поки увімкнено голосовий чат, нове повідомлення в месенджері, подія чи збій озвучується коротким рядком
   («У Telegram нове повідомлення від Максима»), а завершення роботи — «Готово: …». Не перебиває: чекає, поки агент договорить
   і поки користувач не закінчить фразу. Історичні сповіщення при запуску мовчки пропускаються. Лише головне вікно. */
(() => {
  "use strict";
  if (/[?&]win=/.test(location.search) || location.pathname.endsWith("island.html")) return;
  const POLL_MS = 3000, MAX_QUEUE = 4, MAX_AGE_MS = 90000;
  let seq = null, busy = false; const queue = [];

  const voiceOn = () => !!(window.SkVoice && window.SkVoice.active);
  const phase = () => { const el = document.querySelector("[data-vs]"); return el ? el.dataset.vs || "" : ""; };
  const short = (t, n) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t; };

  function line(n) {
    const title = String(n.title || "").trim(), text = short(n.text, 140), data = n.data || {};
    if (n.kind === "done") return text ? "Готово: " + text : "Завдання виконано";
    if (n.kind === "alert") return short(title + (text ? ". " + text : ""), 200);
    if (n.kind === "message") {
      if (/:\s*нове$/i.test(title)) return title + (text ? ". " + text : ""); // від спостерігача: «Telegram: нове. Максим: привіт»
      const ch = data.channel ? " у " + (data.channel === "telegram" ? "Telegram" : data.channel === "discord" ? "Discord" : data.channel) : "";
      return "Нове повідомлення" + ch + (title ? " від " + title.replace(/\s*\([^)]*\)\s*$/, "") : "") + (text ? ": " + text : "");
    }
    return "";
  }
  const speakable = (n) => ["message", "alert", "done"].includes(n.kind);

  async function poll() {
    const B = window.SkBackend; if (busy || !B || !B.state || !B.state.url) return;
    busy = true;
    try {
      const list = await B.api("/notifications?after=" + (seq == null ? 0 : seq));
      const top = list.reduce((m, n) => Math.max(m, n.seq || 0), seq || 0);
      if (seq == null) seq = top; // перший запуск: усе, що було, — історія, не озвучуємо
      else {
        seq = top;
        const now = Date.now() / 1000;
        for (const n of list) { if (speakable(n) && now - (n.ts || now) < MAX_AGE_MS / 1000) { const l = line(n); if (l && !queue.some((q) => q.text === l)) queue.push({ text: l, at: Date.now() }); } }
        while (queue.length > MAX_QUEUE) queue.shift();
      }
    } catch (_) { /* backend ще піднімається — спробуємо знову */ }
    busy = false;
  }

  function drain() {
    if (!queue.length || !voiceOn()) { if (!voiceOn()) queue.length = 0; return; } // голосовий чат вимкнено — не озвучуємо, а й не копимо
    const v = window.SkVoice, p = phase();
    if (v.busy || p === "hearing" || p === "speaking" || p === "recognizing") return; // агент говорить або користувач щойно говорить — чекаємо
    while (queue.length && Date.now() - queue[0].at > MAX_AGE_MS) queue.shift();
    if (!queue.length) return;
    const more = queue.length > 2 ? queue.splice(1).length : 0;
    const item = queue.shift();
    try { v.say(item.text + (more ? `. І ще ${more} ${more === 1 ? "сповіщення" : "сповіщень"}` : "")); } catch (_) {}
  }

  setInterval(poll, POLL_MS); setTimeout(poll, 1500);
  setInterval(drain, 700);
})();
