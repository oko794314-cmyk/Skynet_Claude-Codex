/* Малює сніг (поведінка — skynet-snow.js) на двох полотнах: те, що лежить, перемальовується лише коли змінилось; те, що летить, — щокадру.
   Холодний обідок навколо сніжинок і кучугур потрібен, щоб білий сніг було видно й на білих вікнах. */
(function (root) {
  "use strict";
  const { Snow, CELL } = root.SkynetSnow;
  const S = 18; // половина заготовки сніжинки, px: близько до справжнього розміру, щоб промені не рябіли

  function sprites() {
    return [0, 1, 2, 3].map((kind) => {
      const c = document.createElement("canvas"); c.width = c.height = S * 2; const g = c.getContext("2d"); g.translate(S, S);
      if (!kind) { // м'яка грудочка
        const r = g.createRadialGradient(0, 0, 0, 0, 0, S);
        r.addColorStop(0, "#fff"); r.addColorStop(.32, "#f7faff"); r.addColorStop(.62, "rgba(176,200,232,.72)"); r.addColorStop(1, "rgba(150,178,216,0)");
        g.fillStyle = r; g.fillRect(-S, -S, S * 2, S * 2); return c;
      }
      // кристалик: шість променів із гілочками, у кожного виду свої
      g.scale(S / 32, S / 32);
      const arm = () => {
        for (let i = 0; i < 6; i++) {
          g.save(); g.rotate(i * Math.PI / 3); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -26);
          for (const [at, len] of [[[17, 9], [10, 6]], [[20, 6], [13, 9]], [[12, 10]]][kind - 1]) { g.moveTo(-len * .8, -at - len * .7); g.lineTo(0, -at); g.lineTo(len * .8, -at - len * .7); }
          g.stroke(); g.restore();
        }
      };
      g.lineCap = g.lineJoin = "round"; g.strokeStyle = "rgba(118,150,196,.5)"; g.lineWidth = 8; arm(); g.strokeStyle = "#fff"; g.lineWidth = 4.4; arm();
      return c;
    });
  }

  root.SkynetSnowDraw = (lie, fly, { random, send } = {}) => {
    const snow = new Snow({ random }), game = root.SkynetSnowPlay, play = game && new game.Play(snow, { random, send }), L = lie.getContext("2d"), F = fly.getContext("2d"), art = sprites();
    let dpr = 1, W = 0, H = 0, last = 0, drawn = 0, resting = false, battery = false, weak = false, gap = 32, slowFor = 0, raf = 0, at = 0, wish = {};
    const fit = () => {
      dpr = root.devicePixelRatio || 1; W = innerWidth; H = innerHeight;
      for (const c of [lie, fly]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      snow.resize(W, H); wake();
    };

    function heap(p, lift, lip) {
      for (const [a, b] of p.parts) {
        const h = (x) => { const v = Math.min(p.at(x), snow.limit(p, x)); return v < .5 ? 0 : v + lift; };
        const xs = [a]; for (let x = p.x + Math.ceil((a - p.x) / CELL + .01) * CELL; x < b; x += CELL) xs.push(x); xs.push(b);
        L.moveTo(a, p.y);
        for (const x of xs) L.lineTo(x, p.y - h(x));
        // сніг трохи звисає за край вікна
        for (const x of xs.reverse()) { const q = x - p.x; L.lineTo(x, p.y + (lip ? Math.min(4.6, h(x) * .36) * (.45 + .33 * Math.sin(q * .13 + p.seed) + .22 * Math.sin(q * .047 + p.seed * 3)) : 0)); }
        L.closePath();
      }
    }
    function drawLie() {
      L.setTransform(dpr, 0, 0, dpr, 0, 0); L.clearRect(0, 0, W, H);
      for (const p of [...[...snow.piles.values()].reverse(), snow.ground]) {
        if (!p || !p.parts.length) continue;
        const tall = p.id === 0 ? snow.amount.ground : snow.amount.top, lip = p.id !== 0;
        L.beginPath(); heap(p, .9, lip); L.fillStyle = "rgba(112,143,190,.5)"; L.fill();
        const g = L.createLinearGradient(0, p.y - tall, 0, p.y + 3); g.addColorStop(0, "#ffffff"); g.addColorStop(.55, "#f6faff"); g.addColorStop(1, "#d5e3f5");
        L.beginPath(); heap(p, 0, lip); L.fillStyle = g; L.fill();
      }
    }
    function drawFly() {
      F.setTransform(dpr, 0, 0, dpr, 0, 0); F.clearRect(0, 0, W, H); F.imageSmoothingQuality = "high";
      for (const f of snow.flakes) {
        if (f.a < .03) continue;
        F.globalAlpha = f.a * (.55 + f.d * .45);
        const r = f.kind ? f.r * 1.8 : f.r * 1.5;
        if (f.kind) { const c = Math.cos(f.rot) * dpr, s = Math.sin(f.rot) * dpr; F.setTransform(c, s, -s, c, f.x * dpr, f.y * dpr); F.drawImage(art[f.kind], -r, -r, r * 2, r * 2); F.setTransform(dpr, 0, 0, dpr, 0, 0); }
        else F.drawImage(art[0], f.x - r, f.y - r, r * 2, r * 2);
      }
      for (const l of snow.loose) { F.globalAlpha = Math.min(1, (l.life - l.age) * 2.5); const r = l.r * 1.6; F.drawImage(art[0], l.x - r, l.y - r, r * 2, r * 2); }
      F.globalAlpha = 1;
      if (play) game.paint(F, play);
    }

    /** Комп'ютер не встигає — удвічі менше сніжинок і 30 кадрів на секунду, поки сніг не ввімкнуть знову. */
    function watch(ms) {
      gap += (ms - gap) * .05;
      slowFor = !weak && gap > 46 ? slowFor + ms : 0;
      if (slowFor > 4000) { weak = true; choose(); }
    }
    function frame(now) {
      raf = 0;
      if (resting) return;
      const every = play?.lively ? 16 : battery || weak ? 56 : 42; // 24 кадри: снігу досить, а відеокарті легше (екран на 144 Гц)
      const ms = now - last;
      if (ms >= every - 1) {
        last = now; if (ms < 200 && !battery && !play?.lively) watch(ms);
        snow.step(ms / 1000); play?.step(ms / 1000);
        if (snow.dirty && (snow.t - snow.touched < .6 || now - drawn > 110)) { drawn = now; snow.dirty = false; drawLie(); }
        drawFly();
        if (snow.idle && !play?.busy) return; // усе накрите: чекаємо, доки вікна зміняться
      }
      raf = requestAnimationFrame(frame);
    }
    function wake() { if (!raf && !resting) { last = performance.now(); raf = requestAnimationFrame(frame); } }
    function choose() { snow.set({ amount: wish.amount, over: wish.over }); if (weak) { snow.amount = { ...snow.amount, flakes: snow.amount.flakes / 2 }; snow.fill(); } wake(); }

    root.addEventListener("resize", fit); fit();
    return {
      snow, play, wake,
      set(o) { wish = o; choose(); },
      windows(list) { snow.windows(list); if (list.length || snow.ground) snow.touched = snow.t; wake(); },
      cursor(x, y) { const now = performance.now(); snow.cursor(x, y, (now - at) / 1000); at = now; },
      saving(on) { battery = on; },
      rest(on) { resting = on; if (on) { cancelAnimationFrame(raf); raf = 0; } else wake(); },
    };
  };
})(typeof self === "object" ? self : this);
