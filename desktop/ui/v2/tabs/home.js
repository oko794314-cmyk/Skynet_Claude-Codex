// Home: clock, command line, apps and two columns of widgets the person arranges.
import { appIcon } from '../core/appicon.js';
import { $, $$, icon, esc, on, emit, store, toast, sheet, uid, clamp, calm, shrinkImage } from '../core/lib.js';
import { needRoom, pin } from '../core/shell.js';
import { SCENES, scene, setScene, restoreScene } from '../core/scene.js';
import { evening } from '../core/sound.js';
import { host } from '../core/host.js';
import { apps } from '../core/apps.js';
import { WIDGETS } from './home-widgets.js';
import { drawClock } from './home-clock.js';
import { mountLine } from './home-line.js';

const make = (type) => ({ id: uid(), type, h: WIDGETS[type].h, data: {} });
export const fresh = () => host.phone ? { cols: [[make('plan')], [make('weather')]], face: 'digits', apps: false, seconds: false } : ({ cols: [[make('zones'), make('plan')], [make('weather'), make(WIDGETS.music ? 'music' : 'timer')]], face: 'digits', apps: true, seconds: false });
const FACES = { digits: 'Цифри', arrows: 'Стрілки', words: 'Словами', horizon: 'Горизонт' };

export function mount(main) {
  let st = store.get('home', null) || fresh();
  st.cols = st.cols.map((c) => c.filter((w) => WIDGETS[w.type])); // a widget may be gone in a newer version
  let editing = false, before = null, line;
  const live = new Map(); // id -> {w, el, off}
  const save = () => store.set('home', st);

  const me = store.get('profile', {}), top = host.phone ? `<div class="hi"><button type="button" class="face" data-go="account" aria-label="Акаунт" ${me.photo ? `style="background-image:url('${me.photo}')"` : ''}>${me.photo ? '' : esc([...(me.name || 'Я')][0].toUpperCase())}</button><button type="button" class="round" data-go="settings" aria-label="Налаштування">${icon('settings-2', 20)}</button></div>` : '';
  main.innerHTML = `${top}<div class="grid"><section class="col" data-col="0" aria-label="Ліві віджети"></section>
    <section class="mid"><button type="button" class="clock"></button><p class="date"></p><div class="cmd"></div><div class="apps"></div></section>
    <section class="col" data-col="1" aria-label="Праві віджети"></section></div>
    <button type="button" class="tune" aria-label="Налаштувати Головну">${icon('sliders-horizontal', 18)}<span>Налаштувати</span></button>`;
  const cols = $$('.col', main), clock = $('.clock', main), appBox = $('.apps', main);

  /* ---------- widgets ---------- */
  function build(w) {
    const t = WIDGETS[w.type], el = document.createElement('article');
    el.className = 'w'; el.dataset.id = w.id; el.dataset.type = w.type; el.style.setProperty('--h', `${w.h}px`);
    el.innerHTML = `<header>${icon(t.icon, 19)}<h3>${t.name}</h3>${t.edit ? `<button type="button" class="round set" aria-label="${t.edit}" title="${t.edit}">${icon('settings-2', 17)}</button>` : ''}</header><div class="in"></div>
      <button type="button" class="grip" aria-label="Перемістити «${t.name}». Можна стрілками">${icon('grip-vertical', 20)}</button><button type="button" class="kill" aria-label="Прибрати «${t.name}»">${icon('x', 16, 2.2)}</button><button type="button" class="size" aria-label="Висота «${t.name}». Можна стрілками">${icon('maximize-2', 15, 2.2)}</button>`;
    const off = t.mount($('.in', el), w, { save, title: (s) => { $('h3', el).textContent = s; }, onEdit: (fn) => { $('.set', el).onclick = fn; } });
    live.set(w.id, { w, el, off });
    return el;
  }
  const drop = (id) => { const x = live.get(id); x?.off?.(); x?.el.remove(); live.delete(id); };
  const readOrder = () => { st.cols = cols.map((c) => $$('.w', c).map((e) => live.get(e.dataset.id).w)); save(); drawPalette(); };
  /** Runs a DOM change and lets everything that moved glide to its new place. */
  function glide(change) {
    const els = $$('.w', main), old = els.map((e) => e.getBoundingClientRect());
    change();
    if (!calm()) els.forEach((e, i) => { if (!e.isConnected || e.classList.contains('fly')) return; const r = e.getBoundingClientRect(), x = old[i].left - r.left, y = old[i].top - r.top; if (x || y) e.animate([{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)' }); });
  }
  const height = (c) => $$('.w', c).reduce((s, e) => s + e.offsetHeight, 0);
  function add(type, { quiet } = {}) {
    const w = make(type), el = build(w);
    glide(() => (height(cols[0]) <= height(cols[1]) ? cols[0] : cols[1]).append(el));
    lock(el); readOrder();
    el.animate([{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
    if (!quiet) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return w;
  }
  function kill(el) {
    const w = live.get(el.dataset.id).w, col = el.parentElement, i = $$('.w', col).indexOf(el);
    glide(() => drop(w.id)); readOrder();
    toast(`«${WIDGETS[w.type].name}» прибрано`, { label: 'Повернути', run: () => { const n = build(w); glide(() => col.insertBefore(n, $$('.w', col)[i] || null)); lock(n); readOrder(); } });
  }
  function drawAll() {
    [...live.keys()].forEach(drop);
    st.cols.forEach((c, i) => c.forEach((w) => { const el = build(w); cols[i].append(el); lock(el); }));
  }
  const lock = (el) => { $('.in', el).inert = editing; $('header', el).inert = editing; };

  /* ---------- clock and apps ---------- */
  const tick = () => {
    drawClock(clock, st.face, st.seconds);
    const d = new Date().toLocaleDateString('uk', { weekday: 'long', day: 'numeric', month: 'long' }), p = $('.date', main);
    if (p.textContent !== d) p.textContent = d;
  };
  const face = (f) => { st.face = f; save(); tick(); drawPalette(); };
  clock.onclick = () => { const k = Object.keys(FACES); face(k[(k.indexOf(st.face) + 1) % k.length]); };

  function drawApps() {
    appBox.hidden = !st.apps;
    const tile = (a) => `<i>${appIcon(a.core?.split(':').pop() || a.n, a.i, 24)}</i><span>${esc(a.n)}</span>`;
    appBox.innerHTML = apps.all().slice(0, 6).map((a) => `<div data-id="${a.id}">${!host.real && a.url ? `<a class="app" href="${esc(a.url)}" target="_blank" rel="noopener">${tile(a)}</a>` : `<button type="button" class="app">${tile(a)}</button>`}<button type="button" class="kill" aria-label="Прибрати ${esc(a.n)}">${icon('x', 14, 2.4)}</button></div>`).join('') + `<div><button type="button" class="app" data-add><i>${icon('plus', 24)}</i><span>Додати</span></button></div>`;
    line?.redraw();
  }
  appBox.onclick = (e) => {
    const id = e.target.closest('[data-id]')?.dataset.id, a = apps.all().find((x) => x.id === id);
    if (e.target.closest('[data-add]')) return addApp();
    if (!a) return;
    if (e.target.closest('.kill')) { const back = apps.remove(id); toast(`${a.n} прибрано`, { label: 'Повернути', run: back }); return; }
    if (editing) { e.preventDefault(); return; }
    if (e.target.closest('.app')) setTimeout(() => apps.open(a)); // after the link itself has been followed
  };
  function addApp() {
    sheet('Додати програму', async (b, close) => {
      if (host.real) {
        b.innerHTML = '<input class="field" type="search" aria-label="Пошук програми" placeholder="Знайти програму"><div class="found">Шукаю програми</div>';
        try {
          const all = await apps.installed(), box = $('.found', b), inp = $('input', b);
          const draw = () => { const q = inp.value.toLowerCase(), hit = all.filter((x) => x.name.toLowerCase().includes(q)).slice(0, 40); box.innerHTML = hit.map((x) => `<button type="button" class="pick" data-id="${esc(x.id)}">${icon('app-window', 20)}<span>${esc(x.name)}</span></button>`).join('') || 'Такої програми немає'; };
          inp.oninput = draw; draw(); inp.focus();
          box.onclick = (e) => { const x = all.find((y) => y.id === e.target.closest('[data-id]')?.dataset.id); if (x) { apps.add({ n: x.name, id: x.id }); close(); } };
        } catch (e) { $('.found', b).textContent = e.message; }
        return;
      }
      b.innerHTML = '<form><input class="field" name="n" maxlength="20" required aria-label="Назва" placeholder="Назва, наприклад YouTube"><input class="field" name="u" inputmode="url" required aria-label="Адреса сайту" placeholder="youtube.com"><button class="btn main">Додати</button></form><p class="sub2">На ноутбуці тут буде список усіх твоїх програм.</p>';
      $('form', b).onsubmit = (e) => {
        e.preventDefault();
        let u; try { u = new URL(/^https?:\/\//i.test(e.target.u.value) ? e.target.u.value.trim() : `https://${e.target.u.value.trim()}`); } catch { /* checked below */ }
        if (!u || !u.hostname.includes('.')) return toast('Перевір адресу сайту');
        apps.add({ n: e.target.n.value.trim(), url: u.href }); close();
      };
    });
  }

  /* ---------- editing ---------- */
  const panel = document.createElement('aside');
  panel.className = 'palette'; panel.setAttribute('aria-label', 'Налаштування Головної');
  document.body.append(panel);

  function drawPalette() {
    if (!editing) return;
    const used = new Set(st.cols.flat().map((w) => w.type)), e = evening.get(), top = $('.scroll', panel)?.scrollTop || 0;
    panel.innerHTML = `<header><div><h2>Додати на Головну</h2><p>${matchMedia('(hover:none)').matches ? 'Натисни, щоб додати' : 'Перетягни або натисни'}</p></div></header><div class="scroll"><div class="tiles">${Object.entries(WIDGETS).map(([k, t]) => { const has = used.has(k) && !t.many; return `<button type="button" data-add="${k}" class="${has ? 'has' : ''}">${icon(t.icon, 21)}${icon(has ? 'check' : 'grip-vertical', 16)}<span>${t.name}</span></button>`; }).join('')}</div>
      <hr><h3>Годинник</h3><div class="seg">${Object.entries(FACES).map(([k, n]) => `<button type="button" data-face="${k}" aria-pressed="${st.face === k}">${n}</button>`).join('')}</div>
      <h3>Фон</h3><div class="scenes">${Object.entries(SCENES).map(([k, s]) => `<button type="button" data-scene="${k}" aria-pressed="${scene.name === k}" style="background-image:url('scenes/${k}.svg')"><span>${s[0]}</span></button>`).join('')}<button type="button" data-scene="photo" aria-pressed="${scene.name === 'photo'}" ${scene.photo ? `style="background-image:url('${scene.photo}')"` : ''}>${icon('image-plus', 20)}<span>Своє фото</span></button></div>
      <hr>${[['apps', 'Програми внизу', st.apps], ['seconds', 'Секунди на годиннику', st.seconds], ['motion', 'Рух на фоні', scene.motion]].map(([k, n, v]) => `<label class="row"><span>${n}</span><input type="checkbox" class="tog" data-tog="${k}" ${v ? 'checked' : ''}></label>`).join('')}
      ${e ? `<div class="row"><span>Щовечора: ${[e.volume != null && `гучність ${e.volume}`, e.warmth != null && `тепло ${e.warmth}`].filter(Boolean).join(', ')}</span><button type="button" class="round" data-p="noevening" aria-label="Прибрати вечірнє правило">${icon('x', 18, 2)}</button></div>` : ''}
      <button type="button" class="reset" data-p="reset">${icon('rotate-ccw', 17)}Повернути як було спочатку</button></div>
      <footer><button type="button" class="btn" data-p="cancel">Скасувати</button><button type="button" class="btn main" data-p="done">Готово</button></footer>`;
    $('.scroll', panel).scrollTop = top;
  }
  const photo = document.createElement('input'); photo.type = 'file'; photo.accept = 'image/*';
  photo.onchange = async () => {
    const f = photo.files[0]; photo.value = ''; if (!f) return;
    try { if (!setScene({ name: 'photo', photo: await shrinkImage(f, 1920) })) toast('Фото завелике, збережеться лише до закриття'); drawPalette(); } catch { toast('Це фото не відкрилося'); }
  };
  let dragged = false;
  panel.onclick = (e) => {
    if (dragged) { dragged = false; return; }
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.add) {
      if (b.classList.contains('has')) { const el = $(`.w[data-type=${d.add}]`, main); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.animate([{ scale: 1 }, { scale: 1.05 }, { scale: 1 }], 420); } else add(d.add);
    } else if (d.face) face(d.face);
    else if (d.scene === 'photo') { if (scene.photo && scene.name !== 'photo') { setScene({ name: 'photo' }); drawPalette(); } else photo.click(); } else if (d.scene) { setScene({ name: d.scene }); drawPalette(); } else if (d.p === 'noevening') { evening.set(null); drawPalette(); } else if (d.p === 'reset') { st = { ...fresh() }; save(); setScene({ name: 'hory', motion: true }); drawAll(); drawApps(); tick(); drawPalette(); toast('Повернув початковий вигляд', { label: 'Скасувати', run: () => restore() }); } else if (d.p === 'cancel') { restore(); edit(false); } else if (d.p === 'done') edit(false);
  };
  panel.onchange = (e) => {
    const k = e.target.dataset.tog; if (!k) return;
    if (k === 'motion') setScene({ motion: e.target.checked }); else { st[k] = e.target.checked; save(); drawApps(); tick(); }
  };
  function restore() { st = JSON.parse(before.home); save(); restoreScene(before.scene); drawAll(); drawApps(); tick(); drawPalette(); }

  function edit(yes) {
    if (yes === editing) return;
    editing = yes;
    if (yes) before = { home: JSON.stringify(st), scene: { ...scene } };
    document.body.classList.toggle('editing', yes);
    needRoom(yes);
    pin(yes ? { icon: 'sliders-horizontal', text: 'Налаштовуєш Головну', actions: [{ label: 'Готово', run: () => edit(false) }] } : null);
    $$('.w', main).forEach(lock);
    panel.inert = !yes;
    drawPalette();
    if (!yes) { save(); $('.tune', main).focus({ preventScroll: true, focusVisible: false }); }
  }
  panel.inert = true;
  $('.tune', main).onclick = () => edit(true);

  /* dragging: a widget by its body (mouse) or grip (touch), a new one from the palette */
  const hole = document.createElement('div'); hole.className = 'hole';
  function place(x, y) {
    let col = null, best = 1e9;
    for (const c of cols) { const r = c.getBoundingClientRect(), dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom), d = dx * 1.0 + dy * (r.width > 0 && cols[0].getBoundingClientRect().left === cols[1].getBoundingClientRect().left ? 1 : 0.2); if (d < best) { best = d; col = c; } }
    // a neighbour gives way soon after the finger reaches it; the margin grows for tall ones so it never flickers
    const list = $$('.w:not(.fly)', col), here = hole.parentElement === col, hy = here ? hole.getBoundingClientRect().top : 0;
    const next = list.find((e) => {
      const r = e.getBoundingClientRect(), d = Math.max(Math.min(50, r.height / 2), (r.height - hole.offsetHeight) / 2);
      return !here ? y < r.top + r.height / 2 : r.top < hy ? y < r.bottom - d : y < r.top + d;
    }) || null;
    if (hole.parentElement === col && hole.nextElementSibling === next) return;
    glide(() => col.insertBefore(hole, next));
  }
  function drag(e, el, type) {
    const x0 = e.clientX, y0 = e.clientY, id = e.pointerId;
    let on_ = false, r, raf = 0, px = x0, py = y0;
    const target = el || e.target.closest('[data-add]');
    const begin = () => {
      on_ = true;
      if (!el) { const w = make(type); el = build(w); el.style.width = `${Math.max(200, cols[0].offsetWidth)}px`; r = { left: x0 - 100, top: y0 - 40, width: cols[0].offsetWidth || 240, height: w.h }; } else { r = el.getBoundingClientRect(); hole.style.height = `${r.height}px`; el.before(hole); }
      hole.style.height = `${Math.min(r.height, 320)}px`;
      el.classList.add('fly'); el.style.width = `${r.width}px`; el.style.left = `${r.left}px`; el.style.top = `${r.top}px`;
      document.body.append(el); document.body.classList.add('dragging'); lock(el);
    };
    const move = (ev) => {
      if (ev.pointerId !== id) return;
      px = ev.clientX; py = ev.clientY;
      if (!on_) { if (Math.hypot(px - x0, py - y0) < 6) return; begin(); }
      ev.preventDefault();
      if (!raf) raf = requestAnimationFrame(step);
    };
    const step = () => {
      raf = 0; if (!on_) return;
      el.style.transform = `translate(${px - x0}px,${py - y0}px) rotate(${clamp((px - x0) / 40, -4, 4)}deg)`;
      const m = main.getBoundingClientRect(), edge = py < m.top + 70 ? -9 : py > Math.min(m.bottom, innerHeight - (innerWidth <= 760 ? innerHeight * 0.44 : 0)) - 60 ? 9 : 0;
      const overPanel = !target.classList.contains('w') && panel.contains(document.elementFromPoint(px, py));
      if (overPanel) hole.remove(); else { if (edge) main.scrollTop += edge; place(px, py); }
      if (edge && !overPanel) raf = requestAnimationFrame(step);
    };
    const end = (ev) => {
      if (ev.pointerId !== id) return;
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
      cancelAnimationFrame(raf);
      if (!on_) return;
      dragged = !!type; setTimeout(() => { dragged = false; }, 50);
      const from = el.getBoundingClientRect(), keep = hole.isConnected;
      el.classList.remove('fly'); el.style.cssText = `--h:${live.get(el.dataset.id).w.h}px`;
      document.body.classList.remove('dragging');
      if (!keep) { drop(el.dataset.id); return; } // a new widget let go over the palette
      hole.replaceWith(el);
      const to = el.getBoundingClientRect();
      if (!calm()) el.animate([{ transform: `translate(${from.left - to.left}px,${from.top - to.top}px)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
      readOrder();
    };
    addEventListener('pointermove', move, { passive: false }); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  }
  function resize(e, el) {
    const w = live.get(el.dataset.id).w, y0 = e.clientY, h0 = el.offsetHeight;
    e.preventDefault(); e.target.closest('.size').setPointerCapture(e.pointerId);
    const move = (ev) => setH(el, w, h0 + ev.clientY - y0);
    const b = e.target.closest('.size');
    b.addEventListener('pointermove', move);
    const end = () => { b.removeEventListener('pointermove', move); b.removeEventListener('pointerup', end); b.removeEventListener('pointercancel', end); save(); };
    b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end);
  }
  const setH = (el, w, h) => { w.h = Math.round(clamp(h, 150, 560)); el.style.setProperty('--h', `${w.h}px`); };

  main.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.w'); if (!editing || !el || e.button) return;
    if (e.target.closest('.kill')) return;
    if (e.target.closest('.size')) return resize(e, el);
    if (e.pointerType === 'touch' && !e.target.closest('.grip')) return;
    drag(e, el);
  });
  panel.addEventListener('pointerdown', (e) => { const t = e.target.closest('[data-add]'); if (t && !e.button && !t.classList.contains('has') && e.pointerType === 'mouse') drag(e, null, t.dataset.add); });
  const clicks = (e) => { const k = e.target.closest('.w > .kill'); if (k) kill(k.parentElement); };
  const keys = (e) => {
    const el = e.target.closest?.('.w');
    if (!editing) return;
    if (e.key === 'Escape' && !$('dialog[open]')) { edit(false); return; }
    if (!el || !e.key.startsWith('Arrow')) return;
    const dy = { ArrowUp: -1, ArrowDown: 1 }[e.key] || 0, btn = e.target;
    if (btn.matches('.size') && dy) { e.preventDefault(); setH(el, live.get(el.dataset.id).w, el.offsetHeight + dy * 16); save(); return; }
    if (!btn.matches('.grip')) return;
    e.preventDefault();
    const col = el.parentElement, sib = $$('.w', col), i = sib.indexOf(el);
    glide(() => { if (dy < 0 && i) sib[i - 1].before(el); else if (dy > 0 && sib[i + 1]) sib[i + 1].after(el); else if (e.key === 'ArrowLeft') cols[0].append(el); else if (e.key === 'ArrowRight') cols[1].append(el); });
    btn.focus(); readOrder();
  };
  main.addEventListener('click', clicks);
  document.addEventListener('keydown', keys);

  /* ---------- the line can write into widgets ---------- */
  function note(text) {
    let w = st.cols.flat().find((x) => x.type === 'note');
    const made = !w; if (made) w = add('note', { quiet: true });
    w.data.text = w.data.text ? `${w.data.text}\n${text}` : text;
    save(); emit('note', w.id);
    const el = live.get(w.id).el; el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    el.animate([{ scale: 1 }, { scale: 1.04 }, { scale: 1 }], 420);
    toast(made ? 'Записав. Поклав нотатку на Головну' : 'Записав у нотатку');
  }
  drawAll(); tick();
  line = mountLine($('.cmd', main), { note, face });
  drawApps();
  const t = setInterval(tick, 1000), offs = [on('apps', drawApps), on('evening-rule', drawPalette)];

  return () => { // the tab is being left
    edit(false); clearInterval(t); offs.forEach((f) => f()); line.off(); [...live.keys()].forEach(drop);
    main.removeEventListener('click', clicks); document.removeEventListener('keydown', keys); panel.remove();
  };
}
