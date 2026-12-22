// Швидкодія: пауза анімацій у схованому вікні і «легкий режим» без розмиття (зберігається між запусками).
(() => {
  const html = document.documentElement, KEY = "skynet.lite";
  const sync = () => html.classList.toggle("sk-hidden", document.hidden);
  document.addEventListener("visibilitychange", sync); sync();
  const lite = (on) => { if (on === undefined) return html.classList.contains("sk-lite"); html.classList.toggle("sk-lite", !!on); try { localStorage.setItem(KEY, on ? "1" : "0"); } catch (_) {} return !!on; };
  try { if (localStorage.getItem(KEY) === "1") html.classList.add("sk-lite"); } catch (_) {}
  window.SkPerf = { lite };
})();
