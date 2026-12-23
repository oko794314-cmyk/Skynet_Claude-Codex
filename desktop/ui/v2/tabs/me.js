// Account: a pass on a lanyard, and the real account under it (tabs/cloud.js).
import { $, $$, icon, esc, store, toast, on, shrinkImage, sheet, plural, dayKey, calm } from '../core/lib.js';
import { head, btn, mascot, ask, glide } from '../core/page.js';
import { SCENES } from '../core/scene.js';
import { host, api } from '../core/host.js';
import { log } from '../core/log.js';
import { emit } from '../core/lib.js';
import { pushProfile, session, v1 } from '../core/session.js';
import { mountCloud } from './cloud.js';
import { mountSpend } from './spend.js';

export const profile = {
  get: () => ({ name: host.real ? 'Я' : 'Svat', nick: host.real ? '' : 'svat', bio: host.real ? '' : 'Роблю свого Скайнета', colour: '#bba0dc', photo: '', back: 'dyuny', ...store.get('profile', {}) }),
  set(p) { const ok = store.set('profile', { ...this.get(), ...p }); emit('profile'); if ('name' in p || 'photo' in p) pushProfile(); return ok; },
};
const RIBBON = ['#bba0dc', '#f0b486', '#a9cf9a', '#a9cbea', '#f0a3b8'];

// four drawers, each saying what is in it
const TABS = [['look', 'Профіль', 'фото й перепустка', 'user-round'], ['guard', 'Безпека', 'вхід і пароль', 'shield'], ['devices', 'Пристрої', 'телефон і комп’ютери', 'monitor'], ['spend', 'Підписка', 'тариф і витрати', 'sparkles']];
let tab = 'look';

export const account = { mount(main) {
  let stopCloud = null;
  const spots = new Map(), pills = () => glide($$('.me-tabs', main), spots);
  const sized = new ResizeObserver(pills);
  /** Only the chosen drawer is on screen; what was in the others stays where it was. */
  function show(k) {
    tab = k;
    const page = $('.me-page', main);
    page.dataset.tab = k;
    $$('.me-tabs button', page).forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === k));
    pills();
    if (calm()) return;
    const jelly = getComputedStyle(document.documentElement).getPropertyValue('--jelly').trim() || 'ease-out';
    $$('[data-of]', page).filter((n) => n.offsetParent).forEach((n, i) => n.animate([{ opacity: 0, transform: 'translateY(22px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 560, delay: i * 55, easing: jelly, fill: 'backwards' }));
  }
  function draw() {
    const p = profile.get(), week = Array.from({ length: 7 }, (_, i) => { const d = new Date(Date.now() - (6 - i) * 864e5); return { n: d.toLocaleDateString('uk', { weekday: 'short' }), c: log.all().filter((e) => dayKey(new Date(e.at)) === dayKey(d)).length }; }), total = week.reduce((s, x) => s + x.c, 0), max = Math.max(1, ...week.map((x) => x.c));
    main.innerHTML = `<div class="page me-page"><div class="lanyard"><div class="swing"><i class="strap" style="--c:${p.colour}"></i><button type="button" class="pass" aria-label="Перепустка: натисни, щоб перевернути"><div class="front"><div class="art" style="background-image:url('scenes/${p.back}.svg')"><img src="${p.photo || 'mascot.webp'}" alt=""></div><h2>${esc(p.name)}</h2>${p.nick ? `<p>@${esc(p.nick)}</p>` : ''}<small>${esc(p.bio)}</small><span class="pq" role="button" tabindex="0" aria-label="QR-код">${icon('qr-code', 34, 1.6)}<span class="pq-big"></span></span></div><div class="rear"></div></button></div><p class="muted">Тягни перепустку, вона гойдається. Клік перевертає: на звороті тариф і пристрої.</p></div>
      <div class="right">${head('Акаунт')}
      <div class="me-tabs" role="group" aria-label="Розділи акаунта">${TABS.map(([k, n, about, ic]) => `<button type="button" data-tab="${k}" aria-pressed="${tab === k}">${icon(ic, 22)}<b>${n}</b><small>${about}</small></button>`).join('')}</div>
      <div class="box" data-of="look"><h3>Вигляд перепустки</h3><div class="scenes small">${Object.entries(SCENES).map(([k, s]) => `<button type="button" data-back="${k}" aria-pressed="${p.back === k}" aria-label="${s[0]}" style="background-image:url('scenes/${k}.svg')"></button>`).join('')}</div><div class="row"><span>Стрічка</span>${RIBBON.map((c) => `<button type="button" class="ribbon" data-col="${c}" aria-pressed="${p.colour === c}" aria-label="Колір стрічки" style="--c:${c}"></button>`).join('')}</div><div class="chips-row">${btn('Змінити фото', 'image-plus', 'data-a="photo"')}${btn('Ім’я', 'pencil', 'data-a="name"')}${btn('Нік', 'at-sign', 'data-a="nick"')}${btn('Про себе', 'type', 'data-a="bio"')}</div></div>
      <div class="box" data-of="look"><h3>Справи за тиждень: ${total}</h3><div class="week-bars">${week.map((d) => `<div><i style="height:${d.c / max * 100}%"></i><span>${d.n}</span></div>`).join('')}</div></div>
      <div class="box spending" data-of="spend"></div>
      <div class="cloud">${host.real ? '' : '<div class="box" data-of="guard devices spend"><h3>Акаунт і пристрої</h3><p class="muted">Вхід, пристрої та Skynet Defense працюють у додатку на ноутбуці. Тут, у браузері, ядра немає.</p></div>'}</div></div></div>`;
    $('.me-page', main).dataset.tab = tab;
    swing();
    passQr(p);
    rear();
    mountSpend($('.spending', main));
    pills();
    sized.disconnect(); sized.observe($('.me-tabs', main));
    stopCloud?.(); stopCloud = null;
    if (host.real) stopCloud = mountCloud($('.cloud', main), () => (profile.get().name === 'Я' ? '' : profile.get().name));
  }
  /* The code unfolds on hover. A real one-time code is asked for only then: it lives two minutes. */
  function passQr(p) {
    const q = $('.pq', main), big = $('.pq-big', main), pass = $('.pass', main);
    const fillBoth = (html) => { big.innerHTML = html; };
    let got = 0, shut = 0;
    const img = (svg) => `<img alt="QR" src="data:image/svg+xml,${encodeURIComponent(svg)}">`;
    async function fill() {
      if (Date.now() - got < 100e3) return;
      got = Date.now();
      if (!host.real) { fillBoth(`${icon('qr-code', 150, 1.1)}<small>Справжній код з’явиться в додатку</small>`); return; }
      fillBoth('<i class="spin"></i>');
      try {
        if (session.signed) {
          const v = await v1('invite', {}), svg = v.qr || (await api(`/system/qr?text=${encodeURIComponent(v.code)}`)).svg;
          fillBoth(`${img(svg)}<b>${esc(v.code)}</b><small>Під’єднати пристрій. Код одноразовий, на 2 хвилини</small>`);
        } else {
          fillBoth(`${img((await api(`/system/qr?text=${encodeURIComponent(`SkyNet: ${p.nick ? `@${p.nick}` : p.name}`)}`)).svg)}<small>Це твоя візитка. Увійди в акаунт, і тут буде код для телефона</small>`);
        }
      } catch (e) { got = 0; fillBoth(`<small>${esc(e.message)}</small>`); }
    }
    const open = () => { clearTimeout(shut); q.classList.add('open'); fill(); };
    const close = () => { shut = setTimeout(() => q.classList.remove('open'), 180); };
    q.onpointerenter = (e) => { if (e.pointerType === 'mouse') open(); };
    q.onpointerleave = (e) => { if (e.pointerType === 'mouse') close(); };
    q.onpointerdown = (e) => e.stopPropagation();
    q.onclick = (e) => { e.stopPropagation(); if (e.pointerType === 'mouse') return; if (q.classList.contains('open')) q.classList.remove('open'); else open(); };
    q.onkeydown = (e) => { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); e.stopPropagation(); if (q.classList.contains('open')) q.classList.remove('open'); else open(); };
    pass.addEventListener('keydown', (e) => { if (e.key === 'Escape') q.classList.remove('open'); });
  }
  /* The back of the pass: the plan, when it ends, and which devices are in the account. */
  function rear() {
    const box = $('.pass .rear', main); if (!box) return;
    const me = host.real ? (session.signed ? session.me : null) : { plan: { title: 'Pro', active: true, until: Date.now() / 1000 + 38 * 86400 }, max_devices: 3, devices: [{ name: 'Комп’ютер', kind: 'pc', current: true }, { name: 'Телефон', kind: 'phone' }] };
    const until = me?.plan.active && me.plan.until ? new Date(me.plan.until * 1000) : null, days = until && Math.max(0, Math.ceil((until - Date.now()) / 864e5));
    const devices = me?.devices || [{ name: 'Цей комп’ютер', kind: 'pc', current: true }];
    box.innerHTML = `<small class="lab">Тариф</small><h2>${esc(me?.plan.title || 'Без тарифу')}</h2>
      <p>${until ? `до ${until.toLocaleDateString('uk', { day: 'numeric', month: 'long', year: 'numeric' })}<br>лишилось ${days} ${plural(days, 'день', 'дні', 'днів')}` : me ? 'без строку' : 'увійди в акаунт'}</p>
      <small class="lab">Пристрої${me ? ` ${devices.length}/${me.max_devices}` : ''}</small>
      <ul>${devices.map((d) => `<li style="--i:${devices.indexOf(d)}">${icon(d.kind === 'phone' ? 'smartphone' : 'monitor', 18)}<span>${esc(d.name)}</span>${d.current ? '<i title="цей пристрій"></i>' : ''}</li>`).join('')}</ul>
      ${host.real ? '' : '<small>Приклад. Справжні дані будуть у додатку</small>'}`;
  }
  function swing() {
    const s = $('.swing', main), pass = $('.pass', main);
    let a = 0, v = 0, raf = 0, drag = null;
    const tick = () => { v += -a * .012; v *= .985; a += v; s.style.rotate = `${a}deg`; raf = Math.abs(a) > .05 || Math.abs(v) > .05 ? requestAnimationFrame(tick) : 0; };
    pass.onpointerdown = (e) => { pass.setPointerCapture(e.pointerId); drag = { x: e.clientX, a, moved: false }; cancelAnimationFrame(raf); raf = 0; };
    pass.onpointermove = (e) => { if (!drag) return; const d = e.clientX - drag.x; if (Math.abs(d) > 5) drag.moved = true; const n = Math.max(-7, Math.min(7, drag.a - d / 16)); v = (n - a) * .3; a = n; s.style.rotate = `${a}deg`; };
    pass.onpointerup = pass.onpointercancel = () => { if (!drag) return; if (drag.moved) pass.dataset.drag = 1; drag = null; if (!raf) tick(); };
    pass.onclick = () => { if (pass.dataset.drag) { delete pass.dataset.drag; return; } pass.classList.toggle('flip'); };
    if (!matchMedia('(prefers-reduced-motion:reduce)').matches) { v = .28; tick(); }
  }
  const file = document.createElement('input'); file.type = 'file'; file.accept = 'image/*';
  file.onchange = async () => { try { if (!profile.set({ photo: await shrinkImage(file.files[0], 400) })) toast('Фото завелике'); draw(); } catch { toast('Це фото не відкрилося'); } file.value = ''; };
  main.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.tab) show(d.tab);
    else if (d.back) { profile.set({ back: d.back }); draw(); } else if (d.col) { profile.set({ colour: d.col }); draw(); }
    else if (d.a === 'photo') file.click();
    else if (d.a) { const v = await ask({ name: 'Ім’я', nick: 'Нік', bio: 'Про себе' }[d.a], profile.get()[d.a]); if (v) { profile.set({ [d.a]: v.slice(0, d.a === 'bio' ? 60 : 20).replace(d.a === 'nick' ? /[^\w.]/g : /$^/, '') }); draw(); } }
  };
  draw();
  const off = on('profile', draw), offMe = on('account', rear);
  return () => { offMe(); off(); sized.disconnect(); stopCloud?.(); main.onclick = null; };
} };
