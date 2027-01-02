/* Skynet: характер маскота на робочому столі. Сам вирішує, куди йти, на яке вікно сісти й на що зреагувати.
   Про Windows нічого не знає: рухає вікно, читає екран і курсор через «shell» (pet.html дає справжній стіл, демо-сторінка — намальований).

   shell: { move(x, y, ms, ease), attach(id|null, dx), grab(on), hide(on), hit(rects), busy(on) }  // x, y — точка під ногами, пікселі екрана
   світ:  { area: {x,y,w,h}, wins: [{id,x,y,w,h,max}] згори вниз, cursor: {x,y}, full: bool } */
(() => {
  "use strict";
  const BOX = { w: 15.6, h: 21, foot: 2.7 }; // розмір вікна маскота в одиницях моделі; foot — запас під звислі ноги
  const SIZES = { s: 11, m: 15, l: 21 };
  const STEP = { walk: 4.4, run: 9.5 }; // одиниць моделі за секунду, щоб ноги не ковзали
  const SEAT_LEFT = 3.2, SEAT_RIGHT = 3, CLOSE = 150, HEAD = 11; // справа лишаємо вільними кнопки вікна
  const LONG = { wave: 2700, celebrate: 3000, think: 4000, palm: 21000, fish: 17800, float: 13600, flip: 2950, sneeze: 2950, sweep: 6000 }; // скільки триває рух, мс
  const HALT = Symbol("halt");
  const summer = () => [5, 6, 7].includes(new Date().getMonth()); // пальма — лише влітку
  const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pick = (list) => { let s = list.reduce((n, [w]) => n + w, 0) * Math.random(); for (const [w, v] of list) if ((s -= w) <= 0) return v; return list[list.length - 1][1]; };

  function create(view, shell, { size = "m", pace = 1, stay = false } = {}) {
    const m = view.model;
    let u = SIZES[size] || SIZES.m, W = null, token = 0, dead = false, hidden = false;
    let from = { x: 0, y: 0 }, to = { x: 0, y: 0 }, t0 = 0, dur = 0, ease = "line";
    let on = null; // вікно, на якому він зараз: {id, dx}; null = на підлозі
    let mode = null, held = false, quiet = performance.now(), cursorAt = performance.now(), lastWin = null, lastScare = 0, lastFun = "", asking = false, threw = -1e9;
    let holdTill = 0, nap = "sleep"; // nap: що робить, коли довго нікого немає; "" = нічого
    let loose = null; // у русі: {id, y} — поверхня, по якій іде; id null = підлога або повітря
    const now = () => performance.now();

    /* ---------- рух ---------- */
    const pos = () => {
      const k = dur ? clamp((now() - t0) / dur, 0, 1) : 1, e = ease === "fall" ? k * k : k;
      return { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
    };
    const move = (x, y, ms = 0, how = "line") => { from = pos(); to = { x, y }; t0 = now(); dur = ms; ease = how; shell.move(x, y, ms, how); };
    const stop = () => { const p = pos(); if (dur && now() - t0 < dur) move(p.x, p.y); };
    const wait = (ms, my) => new Promise((ok, no) => setTimeout(() => (my === token && !dead ? ok() : no(HALT)), ms));
    // одна справа за раз: нова перериває стару
    const act = (fn, falls = false) => {
      const my = ++token;
      stop(); if (m.busy) m.cancelPortal(); if (m.away) m.away = false;
      if (loose && !falls) { // перервали на ходу: стаємо там, де застали, або спершу падаємо
        const p = pos(), s = below(p.x, p.y);
        if (s.y - p.y < 6) stand(s.id, p.x); else { const then = fn; fn = async (t) => { await drop(t); await then(t); }; }
      }
      Promise.resolve().then(() => fn(my)).then(() => { if (my === token) idle(); }, (e) => { if (e !== HALT) { console.error(e); if (my === token) setTimeout(() => my === token && idle(), 1500); } });
      return my;
    };

    /* ---------- що є на екрані ---------- */
    const floorY = () => W.area.y + W.area.h;
    const winOf = (id) => W.wins.find((w) => w.id === id);
    // чи видно верхній край вікна в цьому місці, чи його закриває інше вікно
    const open = (w, x) => { for (const o of W.wins) { if (o === w) return true; if (o.x < x + 2 * u && o.x + o.w > x - 2 * u && o.y < w.y + 12 && o.y + o.h > w.y - 2) return false; } return false; };
    const span = (w) => [Math.max(w.x + SEAT_LEFT * u, W.area.x + 7 * u), Math.min(w.x + w.w - CLOSE - SEAT_RIGHT * u, W.area.x + W.area.w - 7 * u)];
    const roomy = (w) => { const [a, b] = span(w); return !w.max && b - a > u && w.y - W.area.y > HEAD * u && w.y < floorY() - 4 * u; };
    const seats = () => W.wins.filter((w) => roomy(w) && open(w, clamp((span(w)[0] + span(w)[1]) / 2, ...span(w))));
    const floorSpan = () => [W.area.x + 7 * u, W.area.x + W.area.w - 7 * u]; // щоб коса й кінчик капюшона не ховались за край екрана
    const range = () => { const w = on && winOf(on.id); return w ? span(w) : floorSpan(); };
    const level = () => { const w = on && winOf(on.id); return w ? w.y : floorY(); };
    // найближча опора під точкою: край вікна або підлога
    const below = (x, y) => { let best = { y: floorY(), id: null }; for (const w of W.wins) if (roomy(w) && w.y >= y - 4 && w.y < best.y && x > span(w)[0] - u && x < span(w)[1] + u && open(w, x)) best = { y: w.y, id: w.id }; return best; };
    const stand = (id, x) => { const w = id == null ? null : winOf(id); on = w ? { id, dx: x - w.x } : null; if (w) lastWin = id; loose = null; shell.attach(on ? id : null, on ? on.dx : 0); };
    const leave = (walking) => { loose = { id: walking && on ? on.id : null, y: level() }; on = null; m.ctx.ledge = false; shell.attach(null, 0); };

    /* ---------- уміння ---------- */
    const face = (x) => { const d = x - pos().x; m.ctx.face = d > 0 ? 1 : -1; return d; };
    async function go(x, fast, my) {
      const [a, b] = range(); x = clamp(x, a, b); const d = face(x); if (Math.abs(d) < u * 0.6) return;
      const ms = (Math.abs(d) / ((fast ? STEP.run : STEP.walk) * u)) * 1000;
      const id = on && on.id, y = level(); leave(true); m.play(fast ? "run" : "walk"); move(x, y, ms);
      await wait(ms, my); m.play("idle"); stand(id, x);
    }
    async function sit(my) { m.ctx.ledge = !!on; m.play("sit"); await wait(450, my); }
    // портал: зайшов тут, вийшов біля лівого чи правого краю іншого вікна
    async function portal(target, my, at) {
      const w = target && winOf(target.id), side = Math.random() < 0.5 ? 1 : -1;
      if (m.state === "sit" || m.state === "sleep") { m.play("idle"); await wait(400, my); }
      leave(false); await m.portalIn(side); if (my !== token) throw HALT;
      await wait(260 / pace, my);
      const fresh = w && winOf(w.id), place = fresh && roomy(fresh) ? fresh : null, [a, b] = place ? span(place) : floorSpan();
      const out = place ? (a > W.area.x + 7 * u && (Math.random() < 0.5 || b > W.area.x + W.area.w - 9 * u) ? -1 : 1) : Math.random() < 0.5 ? -1 : 1;
      const x = place ? (out < 0 ? a : b) : at != null ? clamp(at, a, b) : rnd(a + 4 * u, b - 4 * u), y = place ? place.y : floorY();
      move(x, y); await wait(120, my);
      await m.portalOut(out); if (my !== token) throw HALT;
      stand(place && place.id, x);
      if (place) { await go(clamp(x - out * rnd(2, 9) * u, a, b), false, my); await wait(250, my); }
    }
    async function drop(my, scared) {
      const p = pos(), land = below(p.x, p.y), h = land.y - p.y; leave(false); m.ctx.sway = 0;
      const [a, b] = land.id == null ? floorSpan() : span(winOf(land.id)), x = clamp(p.x, a, b);
      if (h > 6) { m.play("fall"); if (scared) m.emote("scared", 1); const ms = Math.sqrt((2 * h) / (55 * u)) * 1000; move(x, land.y, ms, "fall"); await wait(ms, my); } else move(x, land.y, 120);
      stand(land.id, x); m.play("land"); await wait(500, my);
      if (h > 30 * u) { m.emote("dizzy", 2.2); await wait(2200, my); } else if (h > 12 * u) { m.emote("wink", 1.4); await wait(900, my); }
    }

    /* ---------- вільний час ---------- */
    const rest = (a, b) => rnd(a, b) * 1000 / pace;
    async function sleepy(my) {
      if (m.state !== "sit") await sit(my);
      m.emote("sleepy", 2.4); await wait(2600, my); m.ctx.ledge = !!on; m.play("sleep"); quiet = now();
      for (let i = 0; i < 30 || now() - cursorAt > 60000; i++) await wait(5000, my); // раніше будить курсор, клік або новина
    }
    async function wander(my) {
      if (now() < holdTill) { if (m.state !== "sit") m.play("idle"); await wait(400, my); return; } // щось каже: стоїть, щоб можна було прочитати й натиснути
      if (!/^(idle|sit|sleep)$/.test(m.state)) m.play("idle");
      if (mode && (mode.kind !== "dance" || mode.fresh || Math.random() < 0.45)) { mode.fresh = false; await modes[mode.kind](my); return; }
      if (nap && now() - cursorAt > 600000 / pace) { if (nap === "sleep") return sleepy(my); await perform(nap, my); await sit(my); return wait(rest(40, 80), my); }
      if (nap === "sleep" && now() - quiet > 420000 / pace && Math.random() < 0.3) return sleepy(my);
      if (stay) { if (m.state !== "sit") await sit(my); await wait(rest(6, 14), my); if (Math.random() < 0.25) { await perform(on ? "fish" : pick([[summer() ? 2 : 0, "palm"], [2, "fish"], [1, "float"]]), my); await sit(my); } else await mood(my); return; }
      const others = seats().filter((w) => !on || w.id !== on.id), next = others.find((w) => w.id !== lastWin) || others[0];
      await pick([
        [next ? (on ? 3 : 6) : 0, async () => { await portal(next, my); await sit(my); await wait(rest(9, 22), my); }],
        [on ? 0.8 : 1.2, async () => { const [a, b] = range(); await go(rnd(a, b), false, my); await wait(rest(1, 3), my); }],
        [on ? 0.4 : 1.4, async () => { const [a, b] = range(); await go(pos().x > (a + b) / 2 ? a : b, true, my); m.emote("happy", 1.5); await wait(rest(1.5, 3), my); }],
        [2, async () => { await sit(my); await wait(rest(5, 14), my); await mood(my); await wait(rest(3, 7), my); }],
        [on ? 0.5 : 0, async () => { await portal(null, my); await wait(rest(1, 2), my); }],
        [0.6, async () => { m.play("think"); await wait(rest(3, 5), my); m.play("idle"); }],
        [0.4, async () => { m.play("wave"); await wait(2700, my); }],
        [2.2, async () => { const fun = pick([[on || !summer() ? 0 : 3, "palm"], [3, "fish"], [shell.snow?.() ? (now() - threw > 180000 ? 4 : 0) : 2, "snow"], [1.5, "flip"], [2, "float"], [1, "sneeze"], [on ? 0 : 1.5, "sweep"]].filter((f) => f[1] !== lastFun)); lastFun = fun; await perform(fun, my); await sit(my); await wait(rest(4, 9), my); }],
      ])();
    }
    const mood = async (my) => { m.emote(pick([[3, "happy"], [2, "wink"], [2, "proud"], [1.5, "bored"], [1, "confused"], [1, "sleepy"], [0.6, "love"], [0.6, "shy"]]), 2.4); await wait(2500, my); };
    /* один рух на прохання: кнопка в налаштуваннях, своя дія людини, правило «коли щось стається» */
    async function perform(move, my, aim) {
      if (move === "palm" && !summer()) move = "snow";
      if (move === "snow" && shell.snow?.()) return toss(my, aim);
      if (move === "sit" || move === "sleep") { if (m.state !== "sit") await sit(my); if (move === "sleep") { m.emote("sleepy", 2); m.ctx.ledge = !!on; m.play("sleep"); } return wait(5000, my); }
      m.ctx.ledge = move === "fish" && !!on; m.play(move); // рибалить і з краю вікна: волосінь звисає вниз
      if (move === "dance" || move === "wave") m.emote("happy", 2.4);
      await wait(LONG[move] || 6000, my);
      if (move === "celebrate") { m.emote("proud", 2); await wait(1400, my); }
    }
    /* ---------- гра зі снігом (вікно снігу, skynet-snow-play.js) ---------- */
    // ліпить сніжку й кидає у скло; aim — туди, де курсор
    async function toss(my, aim) {
      threw = now(); if (/^(sit|sleep)$/.test(m.state)) { m.play("idle"); await wait(350, my); }
      m.ctx.ledge = false; m.ctx.face = 1; m.play("snow"); await wait(1680, my);
      const p = pos(); shell.toss({ type: "throw", x: p.x + 3.7 * u, y: p.y - 6.6 * u, aim: !!aim }); await wait(1250, my);
    }
    // стати біля x на підлозі: далеко або з вікна — порталом
    async function near(x, my) {
      if (/^(sit|sleep)$/.test(m.state)) { m.play("idle"); await wait(350, my); }
      if (on || Math.abs(pos().x - x) > 34 * u) await portal(null, my, x);
      await go(x, true, my);
    }
    const playing = {
      hit: async (my, { power }) => { // влучили
        m.play("startle"); m.emote(power > 1500 ? "dizzy" : "surprised", 1.5); await wait(1300, my);
        m.emote(pick([[3, "laugh"], [1, "angry"], [1, "wink"]]), 1.8); await wait(700, my); await toss(my, true); m.emote("laugh", 1.8); await wait(900, my);
      },
      fight: async (my) => { m.emote("wink", 1.4); for (let i = 0; i < 2; i++) await toss(my, i > 0); m.emote("happy", 2); await wait(1200, my); },
      ball: async (my, { x, r, side, size, from }) => { // котить кулю до сніговика й ставить її нагору
        m.emote("happy", 1.6); const gap = 3.6 * u; await near(from + side * (12 + gap), my); face(x);
        const [a, b] = floorSpan(), end = clamp(x + side * (r + size * 2 + 4 + gap), a, b), ms = Math.max(700, Math.abs(end - pos().x) / (STEP.walk * u) * 1000);
        shell.toss({ type: "roll", from, ms }); await go(end, false, my); face(x); await wait(200, my);
        m.play("cast"); await wait(350, my); shell.toss({ type: "lift" }); await wait(1500, my); m.play("idle"); m.emote("proud", 1.4); await wait(500, my);
      },
      dress: async (my, { x, r }) => {
        const [a, b] = floorSpan(), side = x > (a + b) / 2 ? -1 : 1; await near(x + side * (r + 5 * u), my); face(x);
        m.play("cast"); await wait(500, my); shell.toss({ type: "dress" }); await wait(1300, my); m.play("celebrate"); m.emote("love", 2.4); await wait(3000, my);
      },
    };
    function snow(e) {
      const help = e.type === "help", what = help ? e.kind : e.type; if (!playing[what]) return;
      const taken = held || hidden || asking || !W || W.full || m.busy || (loose && loose.id == null) || (what !== "hit" && ((mode && mode.kind !== "dance") || now() < holdTill));
      if (taken) { if (help) shell.toss({ type: "busy" }); return; }
      quiet = cursorAt = now(); let over = false;
      const my = act(async (t) => { await playing[what](t, e); over = true; if (help) { shell.toss({ type: "done" }); await wait(what === "ball" ? 2500 : 0, t); } }); // після кулі чекає, чи треба ще
      if (help) { const look = setInterval(() => { if (over || dead) clearInterval(look); else if (my !== token) { clearInterval(look); shell.toss({ type: "busy" }); } }, 300); } // його відволікли
    }
    const modes = {
      loop: async (my) => { await perform(mode.move, my); if (/^(wave|celebrate|flip|sneeze|snow|sweep)$/.test(mode.move)) { await sit(my); await wait(rest(12, 25), my); } },
      work: async (my) => { m.ctx.ledge = false; m.play("work"); await wait(rest(6, 9), my); m.play("think"); await wait(3200, my); },
      dance: async (my) => { m.ctx.ledge = false; m.play("dance"); await wait(rest(9, 14), my); await sit(my); await wait(rest(12, 25), my); },
      listen: async (my) => { m.play(m.state === "sit" ? "sit" : "idle"); m.emote(mode.think ? "confused" : "surprised", 1.4); await wait(4000, my); },
    };
    const idle = () => { if (dead || held || hidden || !W) return; act(asking ? EVENTS.ask : wander); };

    /* ---------- події ---------- */
    // тривалі: агент працює, грає музика, його слухають
    function setMode(kind, extra) {
      if ((mode && mode.kind) === (kind || null) && !!(mode && mode.think) === !!(extra && extra.think) && (mode && mode.move) === (extra && extra.move)) return;
      const was = mode; mode = kind ? { kind, fresh: true, ...extra } : null; quiet = now(); if (held || hidden || asking) return;
      if (kind === "dance" && m.state === "sleep") return;
      if (kind || (was && m.state !== "sit")) act(async () => {});
    }
    // разові: показав емоцію й повернувся до своїх справ
    const EVENTS = {
      done: async (my) => { m.ctx.ledge = false; m.play("celebrate"); await wait(3000, my); m.emote("proud", 2); await wait(1600, my); },
      error: async (my) => { m.play("startle"); m.emote("sad", 4.5); await wait(4600, my); },
      alert: async (my) => { m.play("startle"); m.emote("surprised", 2.2); await wait(1200, my); m.play("wave"); await wait(2700, my); },
      message: async (my) => { m.play("startle"); m.emote("surprised", 1.6); await wait(1500, my); m.emote("happy", 2); await wait(1800, my); },
      ask: async (my) => { for (let i = 0; i < 40; i++) { m.play("wave"); m.emote("surprised", 2.4); await wait(6000, my); } }, // чекає дозволу, поки не вирішать
      hello: async (my) => { m.away = true; await m.portalOut(-1); if (my !== token) throw HALT; m.play("wave"); m.emote("happy", 2.4); await wait(2700, my); },
    };
    function react(kind) {
      if (kind === "ask") asking = true;
      if (kind === "answered") { if (!asking) return; asking = false; if (m.emotion) m.emote("happy", 1.5); quiet = now(); if (!held) act(async () => {}); return; }
      if (!EVENTS[kind] || held || hidden || (W && W.full)) return; quiet = now(); act(EVENTS[kind]);
    }

    /* ---------- миша ---------- */
    let pokes = 0, pokeAt = 0, stroke = 0, lastStroke = null;
    const hand = {
      poke() {
        quiet = cursorAt = now(); pokes = now() - pokeAt < 1600 ? pokes + 1 : 1; pokeAt = now();
        const n = pokes;
        act(async (my) => {
          if (n >= 6) { m.emote("angry", 2.6); m.play(m.state === "sit" ? "sit" : "idle"); await wait(1500, my); const [a, b] = range(); await go(pos().x > (a + b) / 2 ? a : b, true, my); return; }
          if (m.state === "sleep" || n === 1) { m.play("startle"); await wait(650, my); }
          m.emote(n >= 3 ? "laugh" : pick([[2, "happy"], [2, "laugh"], [1, "wink"], [1, "shy"]]), 2.2); if (n < 3 && Math.random() < 0.4) m.play("wave");
          await wait(2400, my);
        });
      },
      // гладять: курсор водить по капюшону туди-сюди
      stroke(x, y) {
        const t = now(); if (lastStroke && t - lastStroke.t < 300) stroke += Math.abs(x - lastStroke.x) + Math.abs(y - lastStroke.y); else stroke = 0;
        lastStroke = { x, y, t };
        if (stroke > u * 24 && !held) { stroke = 0; quiet = t; if (m.emotion !== "love") { if (m.state === "sleep") { m.emote("love", 2); return; } act(async (my) => { m.emote("love", 3); await wait(3000, my); }); } }
      },
      grab() { held = true; ++token; stop(); if (m.busy) m.cancelPortal(); leave(false); m.play("held"); shell.grab(true); },
      drag(vx) { m.ctx.sway += (clamp(vx * 0.0011, -0.6, 0.6) - m.ctx.sway) * 0.25; },
      drop(x, y) { held = false; shell.grab(false); from = to = { x, y }; dur = 0; quiet = cursorAt = now(); act((my) => drop(my, false), true); },
    };

    /* ---------- світ змінився ---------- */
    function world(next) {
      const c = W && W.cursor, first = !W; W = next;
      if (first || (c && Math.hypot(c.x - W.cursor.x, c.y - W.cursor.y) > 3)) { if (m.state === "sleep" && now() - cursorAt > 60000 / pace) react("alert"); cursorAt = now(); }
      if (first) { const [a, b] = floorSpan(); from = to = { x: a + (b - a) * 0.72, y: floorY() }; shell.move(to.x, to.y, 0); if (!hidden && !W.full) react("hello"); return; }
      const off = !!W.full; if (off !== hidden) { hidden = off; shell.hide(off); if (off) { ++token; stop(); if (m.busy) m.cancelPortal(); view.pause(); } else { view.resume(); m.away = false; act((my) => drop(my, false), true); } }
      if (hidden || held) return;
      // погляд за курсором, якщо той близько й рухається
      const p = pos(), dx = (W.cursor.x - p.x) / u, dy = (p.y - 6.5 * u - W.cursor.y) / u, near = Math.hypot(dx, dy);
      if (m.state !== "sleep" && near < 45 && now() - cursorAt < 4000) m.look(clamp(dx / 9, -1.3, 1.3), clamp(dy / 9, -1.1, 1.1)); else m.lookFree();
      // опора зрушила, зникла або її закрили
      if (on) {
        const w = winOf(on.id), x = w ? w.x + on.dx : p.x;
        if (!w || !roomy(w) || !open(w, x) || x > w.x + w.w) { act((my) => drop(my, true), true); return; }
        const speed = Math.hypot(x - p.x, w.y - p.y);
        if (speed > 0.5) { from = to = { x, y: w.y }; dur = 0; m.ctx.sway += (clamp((p.x - x) * 0.012, -0.35, 0.35) - m.ctx.sway) * 0.5; if (speed > 40 && now() - lastScare > 6000) { lastScare = now(); m.emote("scared", 1.4); } } else m.ctx.sway *= 0.6;
      } else {
        m.ctx.sway *= 0.6;
        const w = loose && loose.id != null && winOf(loose.id);
        if (loose ? loose.id != null && (!w || Math.abs(w.y - loose.y) > 4) : Math.abs(p.y - floorY()) > 2) act((my) => drop(my, !!loose), true);
      }
    }

    return {
      world, react, setMode, hand, snow, BOX,
      get unit() { return u; }, get pos() { return pos(); }, get on() { return on && on.id; }, get mode() { return mode && mode.kind; }, get held() { return held; },
      get stay() { return stay; }, set stay(v) { stay = !!v; act(async () => {}); },
      resize(s) { u = SIZES[s] || u; const p = pos(); move(p.x, p.y); act((my) => drop(my, false), true); },
      goTo(id) { const w = winOf(id); if (w) act(async (my) => { await portal(w, my); await sit(my); await wait(rest(9, 22), my); }); },
      show(move) { if (held || hidden || asking || !W || W.full) return; quiet = now(); act((my) => perform(move, my)); },
      get nap() { return nap; }, set nap(v) { nap = v || ""; },
      do(name, ms = 2500) { act(async (my) => { m.ctx.ledge = !!on; m.play(name); await wait(ms, my); }); },
      hold(ms) { holdTill = ms ? now() + ms : 0; if (ms && /^(walk|run)$/.test(m.state)) act(async () => {}); },
      run(x) { act((my) => go(x, true, my)); },
      dispose() { dead = true; ++token; },
    };
  }

  // камера так, щоб одиниця моделі = u пікселів, а ноги стояли на висоті BOX.foot
  const fit = (view) => { Object.assign(view.view, { yaw: 0, pitch: 0.03, zoom: 1, x: 0, y: BOX.h / 2 - BOX.foot, half: BOX.w / 2 }); view.render(); };
  // тіло маскота у вікні, пікселі CSS: решта вікна пропускає мишу
  const body = (u, sitting) => [(BOX.w / 2 - 4.6) * u, (BOX.h - BOX.foot - 11) * u, 8.4 * u, (sitting ? 10.8 : 11) * u];
  window.SkPetBrain = { create, fit, body, BOX, SIZES };
})();
