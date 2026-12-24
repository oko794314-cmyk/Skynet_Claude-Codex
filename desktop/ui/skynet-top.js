/* Плашка вгорі, як на прев'ю: погода, заряд і час. Ховається там, де вгорі вже щось є. */
(() => {
  "use strict";
  if (/\/(island|toast|zone|overlay)\.html$/.test(location.pathname) || !document.getElementById("dock")) return;
  const el = document.createElement("div"); el.id = "skTop"; el.setAttribute("aria-hidden", "true");
  el.innerHTML = "<span></span><span></span><b></b>"; document.body.append(el);
  const [temp, power, time] = el.children;
  let battery = null;
  if (navigator.getBattery) navigator.getBattery().then((b) => { battery = b; tick(); }).catch(() => {});
  function tick() {
    if (document.hidden) return;
    let t = null;
    try { t = JSON.parse(localStorage.getItem("sk-wx")); t = t && t.d && t.d.cur && t.d.cur.t; } catch (_) {}
    const deg = parseInt(t, 10);
    temp.textContent = Number.isFinite(deg) ? deg + "°" : ""; temp.hidden = !Number.isFinite(deg);
    power.textContent = battery ? Math.round(battery.level * 100) + "%" : ""; power.hidden = !battery;
    time.textContent = new Date().toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
    el.classList.toggle("off", !!document.querySelector(".lk-hi:not(.out), .lv-view.tickets:not(.out)"));
  }
  tick(); setInterval(tick, 1000);
})();
