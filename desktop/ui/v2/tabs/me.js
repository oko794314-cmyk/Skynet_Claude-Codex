// Account: a pass on a lanyard with the news under it, and the real account beside them (tabs/cloud.js).
import { $, $$, icon, esc, on, toast, plural } from '../core/lib.js';
import { head, btn } from '../core/page.js';
import { host, api } from '../core/host.js';
import { session, v1 } from '../core/session.js';
import { profile } from '../core/profile.js';
import { music } from '../core/music.js';
import { mountCloud } from './cloud.js';
import { mountSpend } from './spend.js';
import { mountPlans, FREE_NOW } from './plans.js';
import { showNews } from '../core/news.js';
import { editProfile, bannerOf, noteOf } from './profile-edit.js';

/** The song on the pass. The phone has nothing to play it with, so there it is only shown. */
async function playSong(s) {
  if (!host.real) { for (let i = 0; i < 3 && music.now?.title !== s.title; i++) music.next(); music.toggle(); return; }
  if (music.now?.title === s.title) { music.toggle(); return; }
  toast(`Вмикаю «${s.title}»`);
  try { toast((await api('/music/play', 'POST', { query: `${s.artist} ${s.title}`.trim() })).message); } catch (e) { toast(e.message); }
}

export const account = { mount(main) {
  let stopCloud = null;
  main.innerHTML = `<div class="page me-page"><div class="left"><div class="lanyard"><div class="swing"><i class="strap"></i><button type="button" class="pass" aria-label="Перепустка: натисни, щоб перевернути"><div class="front"></div><div class="rear"></div></button></div>
      <div class="chips-row">${btn('Оформити профіль', 'pencil', 'data-a="edit"', true)}<button type="button" class="round" data-a="flip" aria-label="Перевернути: тариф і пристрої" title="На звороті тариф і пристрої">${icon('rotate-ccw', 19)}</button></div></div>
      <div class="box news" hidden></div></div>
    <div class="right">${head('Акаунт')}
      <div class="cloud"><div class="who-box"></div>${host.real ? '' : '<div class="box"><h3>Акаунт і пристрої</h3><p class="muted">Реєстрація, вхід і пристрої працюють у додатку. Тут, у браузері, ядра немає.</p></div><div class="tariff-spot"></div>'}
        <details class="box more"><summary><b>Витрати моделей</b><small>скільки токенів пішло</small></summary><div class="spending"></div></details><div class="leave-box"></div></div></div></div>`;
  /* Only the pass is drawn again when the profile changes; whatever is being typed beside it stays. */
  function draw() {
    const p = profile.get(), nick = profile.nick, mail = session.signed && session.me?.email;
    $('.strap', main).style.setProperty('--c', p.colour);
    const f = $('.front', main);
    f.innerHTML = `<div class="ban"></div><img class="ava" src="${esc(p.photo || 'mascot.webp')}" alt="" style="--c:${esc(p.colour)}"><h2>${esc(p.name)}</h2>${nick ? `<p>@${esc(nick)}</p>` : ''}${mail ? `<small class="mail">${esc(mail)}</small>` : ''}<small class="bio">${esc(p.bio)}</small>
      ${p.song ? `<span class="song" ${host.phone ? '' : `role="button" tabindex="0" aria-label="Увімкнути ${esc(p.song.title)}"`}>${noteOf(p.song, 34)}<span><b>${esc(p.song.title)}</b><small>${esc(p.song.artist)}</small></span></span>` : ''}<span class="pq" role="button" tabindex="0" aria-label="QR-код">${icon('qr-code', 34, 1.6)}<span class="pq-big"></span></span>`;
    $('.ban', f).style.backgroundImage = bannerOf(p);
    const s = $('.song', f);
    if (s && !host.phone) {
      const go = (e) => { e.stopPropagation(); playSong(p.song); };
      s.onpointerdown = (e) => e.stopPropagation(); s.onclick = go;
      s.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } };
    }
    playing(); passQr(p); rear();
  }
  function playing() { const s = $('.song', main); if (s) s.classList.toggle('on', !!music.now?.playing && music.now.title === profile.get().song?.title); }
  let tick = 0;
  /* The code unfolds on hover. A real one-time code is asked for only then: it lives two minutes. */
  function passQr(p) {
    const q = $('.pq', main), big = $('.pq-big', main), pass = $('.pass', main);
    const fillBoth = (html) => { big.innerHTML = html; };
    let got = 0, shut = 0, pinned = false;
    clearInterval(tick);
    tick = setInterval(() => { // two minutes is the life of a code: counted down on the screen, then a new one
      if (!q.isConnected) return clearInterval(tick);
      const left = $('[data-left]', big); if (!left || !q.classList.contains('open')) return;
      const s = Math.max(0, Math.round(118 - (Date.now() - got) / 1000));
      left.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      if (!s) { got = 0; fill(); }
    }, 1000);
    const img = (svg) => `<img alt="QR" src="data:image/svg+xml,${encodeURIComponent(svg)}">`;
    async function fill() {
      if (Date.now() - got < 118e3) return;
      got = Date.now();
      if (!host.real) { fillBoth(`${icon('qr-code', 150, 1.1)}<small>Справжній код з’явиться в додатку</small>`); return; }
      fillBoth('<i class="spin"></i>');
      try {
        if (session.signed) {
          const v = await v1('invite', {}), svg = v.qr || (await api(`/system/qr?text=${encodeURIComponent(v.code)}`)).svg;
          fillBoth(`${img(svg)}<b>${esc(v.code)}</b><small>Код для входу. Новий через <span data-left>1:58</span></small>`);
        } else {
          fillBoth(`${img((await api(`/system/qr?text=${encodeURIComponent(`SkyNet: ${profile.nick ? `@${profile.nick}` : p.name}`)}`)).svg)}<small>Це твоя візитка. Увійди в акаунт, і тут буде код для телефона</small>`);
        }
      } catch (e) { got = 0; fillBoth(`<small>${esc(e.message)}</small>`); }
    }
    const open = () => { clearTimeout(shut); q.classList.add('open'); fill(); };
    const close = () => { if (!pinned) shut = setTimeout(() => q.classList.remove('open'), 180); };
    q.onpointerenter = (e) => { if (e.pointerType === 'mouse') open(); };
    q.onpointerleave = (e) => { if (e.pointerType === 'mouse') close(); };
    q.onpointerdown = (e) => e.stopPropagation();
    q.onclick = (e) => { e.stopPropagation(); if (e.pointerType === 'mouse') { pinned = !pinned; if (pinned) open(); return; } if (q.classList.contains('open')) q.classList.remove('open'); else open(); };
    q.onkeydown = (e) => { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); e.stopPropagation(); if (q.classList.contains('open')) q.classList.remove('open'); else open(); };
    pass.addEventListener('keydown', (e) => { if (e.key === 'Escape') q.classList.remove('open'); });
  }
  /* The back of the pass: the plan, when it ends, and which devices are in the account. */
  function rear() {
    const box = $('.pass .rear', main); if (!box) return;
    const me = host.real ? (session.signed ? session.me : null) : { plan: { title: 'Pro', active: true, until: Date.now() / 1000 + 38 * 86400 }, max_devices: 3, devices: [{ name: 'Комп’ютер', kind: 'pc', current: true }, { name: 'Телефон', kind: 'phone' }] };
    const until = me?.plan.active && me.plan.until ? new Date(me.plan.until * 1000) : null, days = until && Math.max(0, Math.ceil((until - Date.now()) / 864e5));
    const devices = me?.devices || [{ name: host.phone ? 'Цей телефон' : 'Цей комп’ютер', kind: host.phone ? 'phone' : 'pc', current: true }];
    box.innerHTML = `<small class="lab">Тариф</small><h2>${esc(FREE_NOW ? 'Ультра' : me?.plan.title || 'Без тарифу')}</h2>
      <p>${FREE_NOW ? 'зараз безкоштовно для всіх' : until ? `до ${until.toLocaleDateString('uk', { day: 'numeric', month: 'long', year: 'numeric' })}<br>лишилось ${days} ${plural(days, 'день', 'дні', 'днів')}` : me ? 'без строку' : 'увійди в акаунт'}</p>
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
  main.onclick = (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'edit') editProfile(); else if (a === 'flip') $('.pass', main).classList.toggle('flip');
  };
  draw(); swing();
  mountSpend($('.spending', main));
  showNews($('.news', main));
  stopCloud = host.real ? mountCloud($('.cloud', main), () => (profile.get().name === 'Я' ? '' : profile.get().name)) : mountPlans($('.tariff-spot', main));
  let who = '';
  const offs = [on('profile', draw), on('music', playing), on('session', () => { const now = `${session.signed}${session.me?.email}`; if (now !== who) { if (who) main.scrollTo(0, 0); who = now; draw(); } else rear(); })];
  return () => { offs.forEach((f) => f()); stopCloud?.(); main.onclick = null; };
} };
