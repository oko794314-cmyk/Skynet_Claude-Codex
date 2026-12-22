// Живий 3D-маскот замість картинки. Модуль важить ~600 КБ, тому вантажиться лише тоді, коли маскот справді потрібен.
// Немає WebGL, вимкнено або помилка — лишається look/mascot.png.
(() => {
  let module, current;
  const off = () => { try { return localStorage.getItem("skynet.mascot3d") === "0"; } catch (_) { return false; } };

  async function mount(img, state = "idle") {
    if (!img || off() || matchMedia("(prefers-reduced-motion:reduce)").matches) return null;
    try {
      const { createMascot } = await (module ||= import("./mascot/mascot.js"));
      if (!img.isConnected) return null;
      unmount(); // один живий маскот за раз
      const box = document.createElement("div"), size = getComputedStyle(img);
      box.className = "sk-mascot"; box.setAttribute("aria-hidden", "true");
      Object.assign(box.style, { width: size.width, height: size.height, margin: size.margin, flex: "none" });
      img.before(box); img.hidden = true; img.style.display = "none";
      let view;
      try { view = createMascot(box, { state, quality: "low", maxFps: 30, pixelRatio: 1.5 }); }
      catch (e) { box.remove(); img.hidden = false; img.style.display = ""; throw e; }
      // прибрали картку з екрана — звільняємо відеопам'ять
      const gone = new MutationObserver(() => { if (!box.isConnected) unmount(); });
      gone.observe(document.body, { childList: true, subtree: true });
      current = { view, gone, box, img };
      return view;
    } catch (e) { module = undefined; console.warn("Маскот лишився картинкою:", e.message); return null; }
  }

  function unmount() {
    if (!current) return;
    const { view, gone, box, img } = current; current = null;
    gone.disconnect(); view.dispose(); box.remove(); img.hidden = false; img.style.display = "";
  }

  window.SkMascot = { mount, unmount, get view() { return current && current.view; } };
})();
