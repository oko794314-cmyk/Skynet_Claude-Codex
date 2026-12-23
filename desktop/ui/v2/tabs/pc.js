// «Комп’ютер»: apps as bubbles, a swipe that tidies the desktop.
import { appIcon } from '../core/appicon.js';
import { $, $$, icon, esc, store, uid, toast, on, clamp, calm, plural, sheet } from '../core/lib.js';
import { head, btn, mascot, choose, ask } from '../core/page.js';
import { apps } from '../core/apps.js';
import { run } from '../core/actions.js';
import { log } from '../core/log.js';
import { host, api } from '../core/host.js';
import { modes } from './modes.js';

/* ---------- Програми: the more often opened, the bigger the bubble ---------- */
export const appsTab = { mount(main) {
  let open = null;
  const pins = () => store.get('pins', []);
  function draw() {
    const all = apps.all(), max = Math.max(1, ...all.map((a) => a.count)), W = Math.min(main.clientWidth - 32, 900), H = Math.max(460, Math.min(main.clientHeight - 240, 600));
    // the favourite in the middle, the others on rings around it, each pushed out until it touches nobody
    const placed = [];
    all.forEach((a, i) => {
      const size = Math.round((i ? 82 + a.count / max * 64 : 176) * clamp(W / 800, .64, 1));
      let x = 0, y = 0;
      if (i) for (let t = 1; t < 600; t++) { const an = i * 2.4 + t * .21, r = 60 + t * 1.1; x = Math.cos(an) * r * clamp(W / H, .7, 1.7); y = Math.sin(an) * r; if (Math.abs(x) + size / 2 < W / 2 && Math.abs(y) + size / 2 < H / 2 && placed.every((p) => Math.hypot(p.x - x, p.y - y) > (p.size + size) / 2 + (W > 600 ? 26 : 10))) break; }
      placed.push({ a, x, y, size });
    });
    const o = placed.find((p) => p.a.id === open);
    main.innerHTML = `<div class="page pc">${head('Чим частіше відкриваєш, тим більша кулька', 'Натисни на кульку, і вона розкриється.', btn('Додати', 'plus', 'data-p="add"') + btn('Закріпити свої', 'pin', 'data-p="pins"'))}
      ${!o && all[0]?.count ? `<button type="button" class="hintcard" data-a="${all[0].id}">${icon(all[0].i, 22)}<span>Найчастіше ти відкриваєш ${esc(all[0].n)}.</span></button>` : ''}
      ${all.length ? '' : `<p class="muted">Тут ще порожньо. Натисни «Додати» і вибери програму${host.real ? ' з цього ноутбука' : ''}.</p>`}
      <div class="bubbles ${o ? 'opened' : ''}" style="height:${H}px">${o ? `<div class="hub" style="--s:${Math.min(170, W * .36)}px">${appIcon(o.a.core?.split(':').pop() || o.a.n, o.a.i, 40)}<b>${esc(o.a.n)}</b></div>${[['open', 'play', 'Відкрити'], ['pin', 'pin', pins().includes(o.a.id) ? 'Відкріпити' : 'Закріпити'], ['time', 'trophy', `${o.a.count} ${plural(o.a.count, 'раз', 'рази', 'разів')}`], ['mode', 'sliders-horizontal', 'У режим'], ['key', 'keyboard', 'Фраза'], ['rm', 'trash-2', 'Прибрати']].map(([k, i, n], j) => `<button type="button" class="sat ${j ? '' : 'go'}" data-s="${k}" style="--x:${Math.cos(j / 6 * 6.283 - 1.571) * Math.min(190, W * .34)}px;--y:${Math.sin(j / 6 * 6.283 - 1.571) * Math.min(190, W * .34)}px">${icon(i, 22)}<span>${n}</span></button>`).join('')}<button type="button" class="chip back" data-p="back">${icon('arrow-left', 16)}Назад</button>`
      : placed.map((p, i) => `<button type="button" class="bubble ${i ? '' : 'fav'}" data-a="${p.a.id}" style="--s:${p.size}px;--x:${p.x}px;--y:${p.y}px;animation-delay:-${i * .7}s;--i:${i}">${appIcon(p.a.core?.split(':').pop() || p.a.n, p.a.i, p.size > 100 ? 34 : 24)}<span>${esc(p.a.n)}</span></button>`).join('')}</div></div>`;
  }
  async function add() {
    if (host.real) { try { const all = await apps.installed(); choose('Додати програму', all.slice(0, 300).map((x) => ({ id: x.id, name: x.name, icon: 'app-window' })), (id) => { apps.add({ n: all.find((x) => x.id === id).name, id }); draw(); }); } catch (e) { toast(e.message); } return; }
    const n = await ask('Адреса сайту', '', 'youtube.com'); if (!n) return;
    try { const u = new URL(/^https?:/.test(n) ? n : `https://${n}`); if (!u.hostname.includes('.')) throw new Error(); apps.add({ n: u.hostname.replace(/^www\./, '').split('.')[0].replace(/^./, (c) => c.toUpperCase()), url: u.href }); draw(); } catch { toast('Перевір адресу сайту'); }
  }
  main.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const a = apps.all().find((x) => x.id === (b.dataset.a || open));
    if (b.dataset.a) { open = b.dataset.a; draw(); }
    else if (b.dataset.p === 'back') { open = null; draw(); }
    else if (b.dataset.p === 'add') add();
    else if (b.dataset.p === 'pins') sheet('Свої програми', (s) => { const paint = () => { s.innerHTML = `<p class="muted">Закріплені відкриваються разом у режимі «Своя».</p>${apps.all().map((x) => `<button type="button" class="pick" data-id="${esc(x.id)}" aria-pressed="${pins().includes(x.id)}">${icon(x.i, 20)}<span>${esc(x.n)}</span>${pins().includes(x.id) ? icon('check', 18) : ''}</button>`).join('')}`; }; s.onclick = (ev) => { const id = ev.target.closest('[data-id]')?.dataset.id; if (!id) return; const l = pins(); store.set('pins', l.includes(id) ? l.filter((x) => x !== id) : [...l, id]); paint(); }; paint(); });
    else if (b.dataset.s === 'open') { run({ kind: 'app', value: a.id }); draw(); }
    else if (b.dataset.s === 'pin') { const p = pins(); store.set('pins', p.includes(a.id) ? p.filter((x) => x !== a.id) : [...p, a.id]); toast(p.includes(a.id) ? `${a.n} відкріплено` : `${a.n} закріплено: відкривається в режимі «Своя»`); draw(); }
    else if (b.dataset.s === 'time') toast(`Відкривав звідси ${a.count} ${plural(a.count, 'раз', 'рази', 'разів')}`);
    else if (b.dataset.s === 'key') toast(`Напиши на Головній «відкрий ${a.n.toLowerCase()}»`);
    else if (b.dataset.s === 'mode') choose(`У якому режимі відкривати ${a.n}`, modes.all().map((m) => ({ id: m.id, name: m.name, icon: m.icon, note: m.apps?.includes(a.id) ? 'уже є' : '' })), (id) => { const l = modes.all(), m = l.find((x) => x.id === id); m.apps = m.apps?.includes(a.id) ? m.apps.filter((x) => x !== a.id) : [...(m.apps || []), a.id]; modes.save(l); toast(m.apps.includes(a.id) ? `Режим «${m.name}» відкриватиме ${a.n}` : `Прибрав ${a.n} з режиму «${m.name}»`); });
    else if (b.dataset.s === 'rm') { const back = apps.remove(a.id); open = null; draw(); toast(`${a.n} прибрано`, { label: 'Повернути', run: () => { back(); draw(); } }); }
  };
  draw();
  let w = main.clientWidth;
  const ro = new ResizeObserver(() => { if (Math.abs(main.clientWidth - w) > 8) { w = main.clientWidth; draw(); } });
  ro.observe(main);
  const off = on('apps', draw);
  return () => { ro.disconnect(); off(); main.onclick = null; };
} };

/* ---------- Прибрати стіл: swipe, and files fly into folders ---------- */
const GROUPS = { 'Документи': ['file-text', '#f5ebdd'], 'Фото': ['image', '#f0a878'], 'Відео': ['film', '#cfb8ec'], 'Музика': ['music', '#a9cf9a'], 'Встановлення': ['package', '#a89484'], 'Архіви': ['archive', '#c99a6b'] };
const SAMPLE = { 'Документи': ['лекція.pdf', 'рахунок.docx', 'есе.docx', 'план.txt', 'таблиця.xlsx', 'квиток.pdf', 'конспект.md'], 'Фото': ['кадр.png', 'літо.jpg', 'кіт.jpg', 'скрін.png', 'постер.webp'], 'Відео': ['ролик.mp4', 'гра.mkv', 'урок.mp4'], 'Встановлення': ['setup.exe', 'драйвер.msi', 'blender.msi'] };
export const tidy = { mount(main) {
  let st = null, alive = true, busy = false;
  const local = () => store.get('tidied', null);
  async function load() {
    if (host.real) { try { const s = await api('/system/tidy'); st = { plan: s.plan, done: s.done }; } catch (e) { toast(e.message); st = { plan: {}, done: null }; } }
    else st = local() ? { plan: {}, done: local() } : { plan: SAMPLE, done: null };
    if (alive) draw();
  }
  function draw() {
    const files = Object.entries(st.plan).flatMap(([g, l]) => l.map((n) => ({ n, g }))), total = files.length;
    const counts = total ? st.plan : (st.done?.groups || st.done?.plan || (st.done?.moved ? {} : {}));
    const doneN = total ? 0 : st.done?.count || Object.values(counts).reduce((s, x) => s + (Array.isArray(x) ? x.length : x), 0) || st.done?.moved?.length || 0;
    main.innerHTML = `<div class="page pc tidy">${head(total ? 'Змахни, і стіл чистий' : doneN ? `${doneN} ${plural(doneN, 'файл', 'файли', 'файлів')} на своїх місцях` : 'Стіл уже чистий', total ? `${total} ${plural(total, 'файл', 'файли', 'файлів')} лежить абияк. Проведи пальцем або мишкою по них.` : 'Нічого не видалив. Ярлики й теки не чіпав.', total ? btn('Прибрати', 'wand-sparkles', 'data-t="go"', true) : st.done ? btn('Розкидати назад', 'rotate-ccw', 'data-t="undo"', true) : btn('Перевірити ще раз', 'repeat', 'data-t="again"'))}
      ${host.real ? '' : '<p class="muted">Тут приклад файлів. У додатку це твій справжній робочий стіл.</p>'}
      <div class="desk">${files.slice(0, 60).map((f, i) => `<i class="file" data-g="${f.g}" style="left:${(i * 37.3 + 7) % 92}%;top:${(i * 53.7 + 11) % 76}%;rotate:${(i * 47) % 30 - 15}deg;--c:${GROUPS[f.g]?.[1] || '#ddd'}">${icon(GROUPS[f.g]?.[0] || 'file', 24)}<span>${esc(f.n)}</span></i>`).join('')}${total ? '' : mascot(180)}</div>
      <div class="folders">${Object.entries(GROUPS).filter(([g]) => st.plan[g] || counts[g]).map(([g, [ic, c]]) => `<button type="button" data-f="${g}" style="--c:${c}">${icon(ic, 20)}<span>${g}</span><b>${Array.isArray(counts[g]) ? counts[g].length : counts[g] || 0}</b></button>`).join('')}</div></div>`;
  }
  async function fly() {
    if (busy) return; busy = true;
    const els = $$('.file', main);
    if (!calm()) await Promise.all(els.map((el, i) => { const f = $(`[data-f="${el.dataset.g}"]`, main); if (!f) return null; const a = el.getBoundingClientRect(), b = f.getBoundingClientRect(); return el.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${b.left - a.left + 20}px,${b.top - a.top}px) scale(.4)`, opacity: .2 }], { duration: 600, delay: i * 30, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' }).finished; }));
    try {
      if (host.real) await api('/system/tidy', 'POST');
      else store.set('tidied', { groups: Object.fromEntries(Object.entries(SAMPLE).map(([g, l]) => [g, l.length])) });
      log.add('wand-sparkles', 'Прибрав робочий стіл');
    } catch (e) { toast(e.message); }
    busy = false; load();
  }
  main.onclick = async (e) => {
    const t = e.target.closest('[data-t]')?.dataset.t, f = e.target.closest('[data-f]')?.dataset.f;
    if (t === 'go') fly();
    else if (t === 'undo') { try { if (host.real) await api('/system/tidy/undo', 'POST'); else store.set('tidied', null); log.add('rotate-ccw', 'Повернув файли на стіл'); } catch (err) { toast(err.message); } load(); }
    else if (t === 'again') { if (!host.real) store.set('tidied', null); load(); }
    else if (f) { if (host.real) api('/system/tidy/open', 'POST', { name: f }).catch((err) => toast(err.message)); else toast(`Теку «${f}» відкриє додаток`); }
  };
  main.onpointerdown = (e) => {
    const d = e.target.closest('.desk'); if (!d || !$('.file', d)) return;
    const x0 = e.clientX, y0 = e.clientY;
    const move = (ev) => { if (Math.hypot(ev.clientX - x0, (ev.clientY - y0) * 2) > 120) { stop(); fly(); } };
    const stop = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); };
    addEventListener('pointermove', move); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
  };
  load();
  return () => { alive = false; main.onclick = main.onpointerdown = null; };
} };
