// Спільний спостерігач сторінки. Старі шари інтерфейсу ставлять ~30 окремих MutationObserver на весь документ, і кожна
// дрібна зміна (секунда годинника, рядок відповіді) запускала їх усі одразу. Тут вони діляться одним справжнім
// спостерігачем: зміни збираються пачкою, і всі перевірки йдуть раз на ~120 мс. Підключається першим.
(() => {
  "use strict";
  const Native = window.MutationObserver, GAP = 120, subs = new Set();
  const QUIET = "#homeWidgets,#notch,skynet-island,.approved-island-frame,[data-quiet]"; // власні перемальовування, старим шарам не цікаві
  let queue = [], timer = 0, last = 0, real = null;
  const flush = () => {
    timer = 0; last = performance.now();
    const recs = queue; queue = [];
    subs.forEach((s) => { try { s.cb(recs, s.api); } catch (e) { console.warn("observer", e); } });
  };
  const listen = () => {
    if (real || !document.documentElement) return;
    real = new Native((recs) => {
      for (const r of recs) { const t = r.target.nodeType === 1 ? r.target : r.target.parentElement; if (t && t.closest(QUIET)) continue; queue.push(r); }
      if (queue.length && !timer) timer = setTimeout(flush, Math.max(0, GAP - (performance.now() - last)));
    });
    real.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  };
  window.MutationObserver = class {
    constructor(cb) { this.cb = cb; this.own = null; this.sub = null; }
    observe(target, opt = {}) {
      const page = target === document.body || target === document.documentElement;
      if (page && opt.childList && opt.subtree && !opt.attributes) { if (!this.sub) { this.sub = { cb: this.cb, api: this }; subs.add(this.sub); } listen(); return; }
      if (!this.own) this.own = new Native((r) => this.cb(r, this));
      this.own.observe(target, opt);
    }
    disconnect() { if (this.sub) { subs.delete(this.sub); this.sub = null; } if (this.own) this.own.disconnect(); }
    takeRecords() { return this.own ? this.own.takeRecords() : []; }
  };
  window.SkHub = { subs, Native };
})();
