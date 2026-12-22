/* Skynet Nova: гаманець, речі для чіл-зони та їхній стан. Один файл для головного вікна й для сторінки чіл-зони (iframe):
   обидва читають той самий localStorage, а подія `storage` тримає їх узгодженими.
   Баланс поки локальний: справжнє поповнення з'явиться разом із власним провайдером, тоді зміниться лише цей файл. */
(() => {
  "use strict";
  const K = "skynet.wallet", R = "skynet.room", START = 1200;
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v && typeof v === "object" ? { ...d, ...v } : { ...d }; } catch (_) { return { ...d }; } };
  const day = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

  /* kind: plant / pet / record / decor / view */
  const ITEMS = [
    { id: "pl-sprout", kind: "plant", name: "Монстера", price: 0, note: "Росте, поки ти її поливаєш" },
    { id: "pl-lavender", kind: "plant", name: "Лаванда", price: 120, note: "П'ять стеблин, що хитаються від дотику" },
    { id: "pl-sunflower", kind: "plant", name: "Соняшник", price: 180, note: "Повертає голову за курсором" },
    { id: "pl-cactus", kind: "plant", name: "Кактус із квіткою", price: 150, note: "Пробачає, якщо забудеш полити" },
    { id: "pl-tulip", kind: "plant", name: "Тюльпани", price: 220, note: "Розкриваються вдень, закриваються вночі" },
    { id: "pl-moon", kind: "plant", name: "Місячна лілія", price: 640, note: "Світиться після заходу сонця", rare: 1 },
    { id: "pt-spark", kind: "pet", name: "Іскрик", price: 0, note: "Дух SkyNet: гуляє, спить і радіє, коли гладиш" },
    { id: "pt-hedgehog", kind: "pet", name: "Їжачок", price: 420, note: "Згортається клубком від несподіванки" },
    { id: "pt-duck", kind: "pet", name: "Каченя", price: 360, note: "Ходить перевальцем" },
    { id: "pt-fox", kind: "pet", name: "Лисеня", price: 780, note: "Найшвидше бігає за м'ячиком", rare: 1 },
    { id: "rc-rain", kind: "record", name: "Дощ на даху", price: 0, note: "Краплі та теплий гул", tone: ["#6f8fae", "#2f4358"] },
    { id: "rc-lofi", kind: "record", name: "Кухня о другій", price: 0, note: "М'який лоу-фай, 72 удари", tone: ["#e7b38a", "#7a4a3a"] },
    { id: "rc-forest", kind: "record", name: "Ліс на світанку", price: 140, note: "Птахи, вітер, далекий дзвін", tone: ["#9dbf8a", "#35533f"] },
    { id: "rc-train", kind: "record", name: "Нічний потяг", price: 200, note: "Колеса, акорди, вогні за вікном", tone: ["#8d86c9", "#2d2a55"] },
    { id: "rc-snow", kind: "record", name: "Фортепіано й сніг", price: 260, note: "Рідкі ноти з довгим відлунням", tone: ["#dfe6ee", "#7f93a8"] },
    { id: "rc-space", kind: "record", name: "Орбіта", price: 340, note: "Повільний космос без ритму", tone: ["#c08ad6", "#241a4a"], rare: 1 },
    { id: "dc-garland", kind: "decor", name: "Гірлянда", price: 160, note: "Смикни за край, щоб засвітити" },
    { id: "dc-lava", kind: "decor", name: "Лава-лампа", price: 280, note: "Клацни, і кульки попливуть" },
    { id: "dc-aquarium", kind: "decor", name: "Акваріум", price: 520, note: "Рибки припливають до пальця", rare: 1 },
    { id: "vw-hills", kind: "view", name: "Карпатські гори", price: 0, note: "Небо за справжнім часом і погодою" },
    { id: "vw-sea", kind: "view", name: "Море", price: 300, note: "Маяк запалюється ввечері" },
    { id: "vw-city", kind: "view", name: "Нічне місто", price: 380, note: "Вікна гаснуть, коли пізно" },
  ];
  ITEMS.push({ id: "sc-garland", kind: "screen", name: "Гірлянда на екран", price: 240, note: "Висить угорі екрана поверх усіх програм, гойдається й світиться" });
  const KIND = { screen: "На екран", plant: "Рослини", pet: "Тваринки", record: "Платівки", decor: "Декор", view: "Краєвиди" };
  const free = ITEMS.filter((i) => !i.price).map((i) => i.id);
  const byId = (id) => ITEMS.find((i) => i.id === id);

  const code = () => String(100 + Math.floor(Math.random() * 900));
  function wallet() {
    const w = read(K, { balance: START, owned: free.slice(), log: [], code: "", num: "", gift: "" });
    if (!w.code) { w.code = code(); w.num = String(1000 + Math.floor(Math.random() * 9000)); w.log = [{ t: Date.now(), a: START, n: "Стартовий баланс" }]; put(w); }
    if (free.some((id) => !w.owned.includes(id))) { w.owned = [...new Set([...w.owned, ...free])]; put(w); }
    return w;
  }
  function put(w) { try { localStorage.setItem(K, JSON.stringify(w)); } catch (_) {} tell("wallet"); }
  const DEF = { plants: ["pl-sprout"], pet: "pt-spark", record: "", decor: [], view: "vw-hills", water: {}, grow: {}, can: 0.6, food: 0.5, joy: 0.7, petName: "", t: Date.now() };
  const room = () => { const r = read(R, DEF); if (r.pet === "pt-cat") r.pet = "pt-spark"; return r; };
  function setRoom(p) { const r = { ...room(), ...p, t: Date.now() }; try { localStorage.setItem(R, JSON.stringify(r)); } catch (_) {} tell("room"); return r; }
  const subs = new Set();
  function tell(what) { subs.forEach((f) => { try { f(what); } catch (_) {} }); }
  addEventListener("storage", (e) => { if (e.key === K) tell("wallet"); if (e.key === R) tell("room"); });

  function move(a, n) { const w = wallet(); w.balance = Math.max(0, Math.round(w.balance + a)); w.log = [{ t: Date.now(), a, n }, ...w.log].slice(0, 60); put(w); return w.balance; }
  /* невеликі нагороди: не частіше ніж раз на день за кожну причину, щоб баланс не крутився від клацання */
  function reward(key, a, n) { const w = wallet(), d = day(); w.got = w.got && w.got.d === d ? w.got : { d, k: {} }; if (w.got.k[key]) return 0; w.got.k[key] = 1; put(w); move(a, n); return a; }
  function giftReady() { return wallet().gift !== day(); }
  function gift() { const w = wallet(); if (w.gift === day()) return 0; const y = day(Date.now() - 864e5); w.streak = w.gift === y ? (w.streak || 0) + 1 : 1; w.gift = day(); put(w); const a = 40 + Math.min(6, w.streak - 1) * 10; move(a, `Щоденний подарунок, день ${w.streak}`); return a; }

  function buy(id) {
    const it = byId(id), w = wallet(); if (!it) return { ok: false, why: "Такої речі немає" };
    if (w.owned.includes(id)) return { ok: false, why: "Уже твоє" };
    if (w.balance < it.price) return { ok: false, why: `Бракує ${it.price - w.balance} токенів` };
    w.owned = [...w.owned, id]; put(w); move(-it.price, it.name); place(id, true); return { ok: true, item: it };
  }
  const MAXP = 4;
  function placed(id) { const it = byId(id), r = room(); if (!it) return false; if (it.kind === "screen") return !!(window.NvDecor && window.NvDecor.get().garland.on); return it.kind === "plant" ? r.plants.includes(id) : it.kind === "decor" ? r.decor.includes(id) : it.kind === "pet" ? r.pet === id : it.kind === "view" ? r.view === id : r.record === id; }
  function place(id, on) {
    const it = byId(id), r = room(); if (!it || !wallet().owned.includes(id)) return;
    if (it.kind === "screen") { if (window.NvDecor) window.NvDecor.set("garland", { on }); tell("room"); return; }
    if (it.kind === "plant") { let p = r.plants.filter((x) => x !== id); if (on) { p.push(id); if (p.length > MAXP) p = p.slice(-MAXP); } setRoom({ plants: p }); }
    else if (it.kind === "decor") setRoom({ decor: on ? [...new Set([...r.decor, id])] : r.decor.filter((x) => x !== id) });
    else if (it.kind === "pet") setRoom({ pet: on ? id : r.pet });
    else if (it.kind === "view") setRoom({ view: on ? id : "vw-hills" });
    else setRoom({ record: on ? id : "" });
  }
  window.NvStore = { ITEMS, KIND, byId, wallet, room, setRoom, buy, place, placed, move, reward, gift, giftReady, day, newCode() { const w = wallet(); w.code = code(); put(w); return w.code; }, style(p) { const w = wallet(); Object.assign(w, p); put(w); }, on(f) { subs.add(f); return () => subs.delete(f); }, fmt: (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ") };
})();
