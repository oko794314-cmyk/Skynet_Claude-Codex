// Notes: a stack of cards. The front one is open and is written on in place, the others stand behind it and stick out by
// their tabs: a click pulls one out. «Усі картки» lays the whole stack out on a wall.
import { $, $$, icon, esc, store, uid, toast, shrinkImage, on, calm } from '../core/lib.js';
import { head, btn, ask } from '../core/page.js';
import { sendToChat } from './chat.js';
import { log } from '../core/log.js';
import { host } from '../core/host.js';
import { openRecords } from './records.js';

const first = () => host.real ? [] : [
  { id: uid(), tab: 'Ідеї для відео', title: 'Як Скайнет сам купує квитки', text: 'Коротке відео, до 30 секунд. Почати одразу з дії, без вступу.', items: [['Записати екран із вибором місць', true], ['Показати кнопку «Стоп» великим планом', false], ['Озвучити голосом Скайнета', false]] },
  { id: uid(), tab: 'Навчання', title: 'Що здати до канікул', text: '', items: [['Есе з історії', false], ['Лабораторна 4', false]] },
  { id: uid(), tab: 'Клієнти', title: 'Кому відповісти', text: 'Спитати, чи зручно в суботу.', items: [['Надіслати макет', false]] },
  { id: uid(), tab: 'Покупки', title: 'Що купити', text: '', items: [['Килимок для мишки', false], ['Чай', true]] },
  { id: uid(), tab: 'Подарунки', title: 'Ідеї на Новий рік', text: 'Мамі: теплий плед. Олегу: килимок для мишки.', items: [] },
];
export const notes = {
  all: () => store.get('notes', null) || first(),
  save: (l) => { if (!store.set('notes', l)) toast('Сховище заповнене: ця зміна не збережеться'); },
};

const TINTS = ['#f0b486', '#bba0dc', '#a9cf9a', '#a9cbea', '#f0a3b8', '#e8d18a'];
const tint = (tab) => TINTS[[...String(tab)].reduce((a, c) => a + c.codePointAt(0), 0) % TINTS.length];
const JELLY = () => getComputedStyle(document.documentElement).getPropertyValue('--jelly').trim() || 'ease-out';

const BEHIND = 4; // cards seen behind the front one
let order = []; // ids, the front card first: the stack stays as it was left while the app is open

export function mount(main) {
  let list = notes.all(), folder = '', wide = store.get('notes-view', 'stack') === 'wall', typed = 0, turned = 0;
  main.innerHTML = `<div class="page notes">${head('Нотатки', '', `<input class="field seek" type="search" placeholder="Знайти" aria-label="Пошук у нотатках"><button type="button" class="btn" data-n="view"></button>${host.phone ? '' : btn('Записи', 'film', 'data-n="records"')}<button type="button" class="btn main" data-n="new">${icon('plus', 19)}Нова картка</button>`)}<div class="nd-body"></div></div>`;
  const body = $('.nd-body', main), find = $('.seek', main);
  const save = () => notes.save(list);
  const byId = (id) => list.find((n) => n.id === id);
  const empty = (n) => !n.title && !n.text && !n.items.length && !n.photo;
  const fits = (n) => { const q = find.value.toLowerCase().trim(); return !q || `${n.tab} ${n.title} ${n.text} ${n.items.map((i) => i[0]).join(' ')}`.toLowerCase().includes(q); };
  /** The stack in its order; cards it has not seen yet (the agent, another device) stand first. */
  const stack = () => {
    const known = new Set(order), here = new Set(list.map((n) => n.id));
    order = [...list.filter((n) => !known.has(n.id)).map((n) => n.id), ...order.filter((id) => here.has(id))];
    return order.map(byId).filter(fits);
  };
  const front = () => (wide ? null : stack()[0]);
  const none = () => `<div class="nd-none">${list.length ? `<p class="muted">Нічого не знайшов</p>` : `<b>Стос порожній</b><p class="muted">Запиши першу думку, і вона стане карткою.</p>${btn('Нова картка', 'plus', 'data-n="new"', 'main')}`}</div>`;

  /* ---------- the stack ---------- */
  const paper = (n) => `<div class="nd-acts"><button type="button" class="round" data-n="photo" aria-label="Додати фото" title="Додати фото">${icon('image-plus', 19)}</button><button type="button" class="round" data-n="del" aria-label="Видалити картку" title="Видалити картку">${icon('trash-2', 19)}</button></div>
    <textarea class="title" rows="1" maxlength="200" aria-label="Назва" placeholder="Назва">${esc(n.title)}</textarea>
    <textarea class="text" rows="1" aria-label="Текст" placeholder="Пиши тут">${esc(n.text)}</textarea>
    <div class="nd-in"><div><ul>${n.items.map(([t, done], i) => `<li class="${done ? 'done' : ''}"><button type="button" role="checkbox" aria-checked="${!!done}" data-ck="${i}" aria-label="${esc(t)}">${icon('check', 16, 3)}</button><textarea rows="1" data-it="${i}" aria-label="Пункт">${esc(t)}</textarea><button type="button" class="x" data-rm="${i}" aria-label="Прибрати пункт">${icon('x', 15)}</button></li>`).join('')}</ul>
      <label class="nd-add">${icon('plus', 17)}<input class="add" placeholder="Додати пункт" aria-label="Новий пункт" enterkeyhint="done"></label></div>
      ${n.photo ? `<figure><img src="${n.photo}" alt="Фото"><button type="button" class="x" data-n="nophoto" aria-label="Прибрати фото">${icon('x', 15)}</button></figure>` : ''}</div>
    <button type="button" class="btn nd-go" data-n="agent">${icon('sparkles', 19)}Напиши сценарій за цим</button>`;
  /** What the tab says: its folder, or the title when that folder is already on a card in front of it. */
  function label(n, i, show) { return i && show.slice(0, i).some((x) => x.tab === n.tab) && n.title ? n.title : n.tab; }
  const grow = () => $$('.nd-paper textarea', body).forEach((t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; });

  /** `from`: where the cards were a moment ago, from places(). */
  function deck(from) {
    const all = stack(), show = all.slice(0, BEHIND + 1), back = show.length - 1, more = all.length - show.length;
    if (!show.length) { body.innerHTML = none(); return; }
    body.innerHTML = `<div class="nd" style="--b:${back}">${show.map((n, i) => (i
      ? `<button type="button" class="nd-card" data-id="${n.id}" style="--i:${i}" aria-label="Дістати картку: ${esc(n.title || n.tab)}"><span class="nd-tab" data-own>${esc(label(n, i, show))}</span></button>`
      : `<article class="nd-card nd-paper" data-id="${n.id}" style="--i:0"><button type="button" class="nd-tab" data-n="tab" title="Змінити напис на корінці"><span data-own>${esc(n.tab)}</span></button>${paper(n)}</article>`)).reverse().join('')}</div>
      ${all.length > 1 ? `<div class="nd-turn"><button type="button" class="round" data-turn="-1" aria-label="Попередня картка">${icon('chevron-left', 20)}</button><span>${more ? `ще ${more} у стосі` : `${all.length} у стосі`}</span><button type="button" class="round" data-turn="1" aria-label="Наступна картка">${icon('chevron-right', 20)}</button></div>` : ''}`;
    grow();
    if (from && !calm()) (from.open ? leaf : settle)(from);
  }
  /** From the wall into the stack: every card flies to its place. */
  function settle(from) {
    $$('.nd-card', body).forEach((c) => {
      const a = from.get(c.dataset.id), b = c.getBoundingClientRect();
      c.animate(a ? [{ transform: `translate(${a.left + a.width / 2 - b.left - b.width / 2}px,${a.top - b.top}px) scale(${a.width / b.width})` }, { transform: 'none' }] : [{ opacity: 0, transform: 'translateY(-34px)' }, { opacity: 1, transform: 'none' }], { duration: 480, easing: JELLY() });
    });
  }
  /** One card gives way to another. Nothing changes its layer or look at once: the strip of the chosen card that was seen
      grows down into the whole card, while the one that was open fades under it and the rest move over by a place. */
  function leaf(from) {
    const nd = $('.nd', body), box = nd.getBoundingClientRect(), o = { duration: 440, easing: 'cubic-bezier(.3,.7,.15,1)' };
    const gone = (node, r, z, ms) => { // what a card looked like, melting away in its old place
      node.classList.add('nd-gone'); node.inert = true; node.removeAttribute('data-id');
      node.style.cssText += `;position:absolute;inset:auto;margin:0;min-height:0;left:${r.left - box.left}px;top:${r.top - box.top}px;width:${r.width}px;height:${r.height}px;z-index:${z}`;
      nd.append(node); [...node.children].forEach((x) => x.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, fill: 'forwards' })); // the words go first, so two texts never mix
      node.animate([{ opacity: 1 }, { opacity: 1, offset: .6 }, { opacity: 0 }], { duration: ms, fill: 'forwards' }).finished.then(() => node.remove(), () => node.remove());
    };
    nd.classList.add('still'); // the card that comes under a resting mouse does not jump up
    $$('.nd-card', nd).forEach((c) => {
      const id = c.dataset.id, a = from.get(id), b = c.getBoundingClientRect(), paper = c.matches('.nd-paper');
      if (!a) { c.animate([{ opacity: 0, transform: `translateY(${paper ? 40 : -24}px)` }, { opacity: 1, transform: 'none' }], o); return; }
      const k = a.width / b.width, tab = $('.nd-tab', c), t = tab.getBoundingClientRect(), was = from.tabs.get(id);
      const start = `translate(${a.left + a.width / 2 - b.left - b.width / 2}px,${a.top - b.top}px) scale(${k})`;
      if (paper && id !== from.open) {
        const seen = Math.max(40, from.seen.get(id) / k);
        c.animate([{ transform: start, clipPath: `inset(-60px -60px ${Math.max(0, b.height - seen)}px -60px)` }, { transform: 'none', clipPath: 'inset(-60px -60px -120px -60px)' }], o);
        c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 110 });
        [...c.children].forEach((x) => x !== tab && x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 90, fill: 'backwards' }));
      } else c.animate([{ transform: start }, { transform: 'none' }], o);
      if (was != null) tab.animate([{ transform: `translateX(${(was - a.left) / k - (t.left - b.left)}px)` }, { transform: 'none' }], o);
    });
    const top = $('.nd-paper', nd).dataset.id;
    if (from.open !== top) gone(from.paper, from.get(from.open), 8, 320);
    const nav = $('.nd-turn', body), dy = nav && from.nav != null ? from.nav - nav.getBoundingClientRect().top : 0;
    if (dy) nav.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], o);
    addEventListener('pointermove', () => setTimeout(() => nd.classList.remove('still'), 440), { once: true });
  }
  /** Where everything is now, also in the middle of a movement. */
  const places = () => {
    const cards = $$('.nd-card:not(.nd-gone),.nt', body), m = new Map(cards.map((c) => [c.dataset.id, c.getBoundingClientRect()]));
    const paper = $('.nd-paper:not(.nd-gone)', body); if (!paper) return m;
    m.paper = paper; m.open = paper.dataset.id; m.nav = $('.nd-turn', body)?.getBoundingClientRect().top;
    m.tabs = new Map(cards.map((c) => [c.dataset.id, $('.nd-tab', c).getBoundingClientRect().left]));
    m.seen = new Map(cards.map((c, i) => [c.dataset.id, cards[i + 1] ? m.get(cards[i + 1].dataset.id).top - m.get(c.dataset.id).top : 1e4])); // from the back to the front
    return m;
  };
  /** A card nobody wrote on does not stay in the stack. */
  const sweep = (keep) => { const n = list.length; list = list.filter((x) => x.id === keep || !empty(x)); if (list.length !== n) save(); };
  function bring(id) { const was = places(); typed = 0; sweep(id); stack(); order = [id, ...order.filter((x) => x !== id)]; deck(was); }
  function turn(d) {
    const ids = stack().map((n) => n.id); if (ids.length < 2) return;
    if (d < 0) return bring(ids.at(-1));
    const was = places(); typed = 0; order = [...order.filter((x) => x !== ids[0]), ids[0]]; sweep(); deck(was);
  }

  /* ---------- the wall ---------- */
  const face = (n) => `<span class="nt-tag">${esc(n.tab)}</span>${n.photo ? `<img src="${n.photo}" alt="">` : ''}${n.title ? `<h3>${esc(n.title)}</h3>` : ''}${n.text ? `<p>${esc(n.text.slice(0, 220))}</p>` : ''}${n.items.length ? `<ul>${n.items.slice(0, 4).map(([t, d], i) => `<li class="${d ? 'done' : ''}"><button type="button" role="checkbox" aria-checked="${!!d}" data-ck="${i}" aria-label="${esc(t)}">${icon('check', 12, 3)}</button><span>${esc(t)}</span></li>`).join('')}</ul>${n.items.length > 4 ? `<small>ще ${n.items.length - 4}</small>` : ''}` : ''}${empty(n) ? '<p>Порожня картка</p>' : ''}`;
  function wall(from) {
    const names = [...new Set(list.map((n) => n.tab))];
    if (folder && !names.includes(folder)) folder = '';
    const show = list.filter((n) => fits(n) && (!folder || n.tab === folder));
    body.innerHTML = `${names.length > 1 ? `<div class="nt-folders" role="tablist">${['', ...names].map((f) => `<button type="button" role="tab" aria-selected="${f === folder}" data-folder="${esc(f)}" style="--t:${f ? tint(f) : 'var(--p)'}">${f ? esc(f) : 'Усі'}</button>`).join('')}</div>` : ''}
      ${show.length ? `<div class="nt-wall">${show.map((n) => `<article class="nt" data-own tabindex="0" data-id="${n.id}" style="--t:${tint(n.tab)}">${face(n)}</article>`).join('')}</div>` : none()}`;
    if (calm() || !from) return;
    $$('.nt', body).forEach((c, i) => {
      const a = from.get(c.dataset.id), b = c.getBoundingClientRect();
      if (!a) c.animate([{ opacity: 0, transform: 'translateY(18px) scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 560, delay: Math.min(i, 12) * 40, easing: JELLY(), fill: 'backwards' });
      else if (Math.abs(a.left - b.left) > 1 || Math.abs(a.top - b.top) > 1) c.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px)` }, { transform: 'none' }], { duration: 480, easing: JELLY() });
    });
  }

  const draw = (from) => {
    $('[data-n=view]', main).innerHTML = wide ? `${icon('layers', 19)}Стос` : `${icon('layout-grid', 19)}Усі картки`;
    if (wide) wall(from); else deck(from);
  };
  const view = (w) => { wide = w; store.set('notes-view', w ? 'wall' : 'stack'); };
  function add() {
    const n = { id: uid(), tab: (wide && folder) || 'Нове', title: '', text: '', items: [] };
    sweep(); list.unshift(n); find.value = ''; save(); log.add('notebook-text', 'Нова картка в нотатках');
    const was = places(); view(false); order = [n.id, ...order]; draw(was); $('.title', body)?.focus({ preventScroll: true });
  }

  /* ---------- writing on the front card ---------- */
  const photo = document.createElement('input'); photo.type = 'file'; photo.accept = 'image/*';
  photo.onchange = async () => { const n = byId(photo.of); if (!photo.files[0] || !n) return; try { n.photo = await shrinkImage(photo.files[0], 640); save(); if (main.contains(body)) draw(); } catch { toast('Це фото не відкрилося'); } photo.value = ''; };
  const again = (focus) => { draw(); if (focus) $(focus, body)?.focus(); };
  body.oninput = (e) => {
    const n = front(), t = e.target; if (!n) return;
    typed = Date.now();
    if (t.matches('textarea')) { const line = t.matches('.text') ? t.value : t.value.replace(/\n+/g, ' '); if (line !== t.value) t.value = line; t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; }
    if (t.matches('.title')) n.title = t.value;
    else if (t.matches('.text')) n.text = t.value;
    else if (t.dataset.it) n.items[t.dataset.it][0] = t.value;
    else return;
    save();
  };
  body.onkeydown = (e) => {
    const t = e.target, n = front();
    if (e.key !== 'Enter' || e.isComposing) return;
    if (t.matches('.nt')) return bring_(t.dataset.id);
    if (!n) return;
    if (t.matches('.add') && t.value.trim()) { n.items.push([t.value.trim(), false]); save(); again('.add'); }
    else if (t.matches('.title')) { e.preventDefault(); $('.text', body).focus(); }
    else if (t.dataset.it) { e.preventDefault(); $('.add', body).focus(); }
  };
  body.onfocusout = (e) => { // an item typed and left without Enter is still an item
    const n = front(); if (!n || !e.target.matches('.add') || !e.target.value.trim()) return;
    const v = e.target.value.trim(); e.target.value = ''; n.items.push([v, false]); save();
    setTimeout(() => { if (main.contains(body) && front() === n && !body.contains(document.activeElement)) draw(); });
  };
  body.addEventListener('wheel', (e) => { // over the cards behind, the wheel leafs through the stack
    if (wide || !e.target.closest('.nd') || e.target.closest('.nd-paper') || Math.abs(e.deltaY) < 4) return;
    e.preventDefault(); if (Date.now() - turned < 320) return; turned = Date.now(); turn(Math.sign(e.deltaY));
  }, { passive: false });
  const bring_ = (id) => { const was = places(); find.value = ''; view(false); stack(); order = [id, ...order.filter((x) => x !== id)]; draw(was); };

  find.oninput = () => draw();
  main.onclick = async (e) => {
    const t = e.target.closest('button,.nt'); if (!t) return;
    const d = t.dataset, k = d.n, n = front();
    if (k === 'records') return openRecords();
    if (k === 'view') { const was = places(); view(!wide); sweep(); return draw(was); }
    if (k === 'new') return add();
    if (d.folder !== undefined) { const was = places(); folder = d.folder; return draw(was); }
    if (d.turn) return turn(+d.turn);
    if (d.ck !== undefined) {
      const of = n || byId(t.closest('.nt')?.dataset.id), it = of?.items[d.ck]; if (!it) return;
      it[1] = !it[1]; save(); t.setAttribute('aria-checked', it[1]); t.closest('li').classList.toggle('done', it[1]); return;
    }
    if (t.matches('.nt')) return bring_(d.id);
    if (t.matches('button.nd-card')) return bring(d.id);
    if (!n) return;
    if (d.rm !== undefined) { const it = n.items.splice(d.rm, 1)[0]; save(); draw(); toast('Пункт прибрано', { label: 'Повернути', run: () => { n.items.splice(d.rm, 0, it); save(); if (main.contains(body)) draw(); } }); }
    else if (k === 'photo') { photo.of = n.id; photo.click(); }
    else if (k === 'nophoto') { const p = n.photo; delete n.photo; save(); draw(); toast('Фото прибрано', { label: 'Повернути', run: () => { n.photo = p; save(); if (main.contains(body)) draw(); } }); }
    else if (k === 'tab') { const v = await ask('Напис на корінці', n.tab); if (v) { n.tab = v.slice(0, 24); save(); draw(); } }
    else if (k === 'agent') { if (empty(n)) return toast('Спершу запиши щось на картці'); sendToChat(`Напиши сценарій за нотаткою «${n.title}». ${n.text} ${n.items.map((i) => i[0]).join('; ')}`.trim()); }
    else if (k === 'del') {
      const i = list.indexOf(n), was = places(); list.splice(i, 1); save(); draw(was);
      if (!empty(n)) toast('Картку видалено', { label: 'Повернути', run: () => { list = notes.all(); list.splice(i, 0, n); save(); order = [n.id, ...order]; if (main.contains(body)) { const w = places(); view(false); draw(w); } } });
    }
  };
  const offNotes = on('notes', () => {
    const n = front(), was = JSON.stringify(list); list = notes.all();
    if (n && JSON.stringify(list) === was) return; // nothing new: a card on its way is not cut short
    if (!n) return draw();
    // while the person is writing, their open card wins over what came from another device; a card that is only open shows the new text
    const i = list.findIndex((x) => x.id === n.id), busy = body.contains(document.activeElement) && document.activeElement.matches('input,textarea') && Date.now() - typed < 4000;
    if (!busy) return draw();
    if (i < 0) list.unshift(n); else list[i] = n;
    stack(); order = [n.id, ...order.filter((x) => x !== n.id)];
  });
  const size = new ResizeObserver(() => { if (!wide) grow(); }); size.observe(main);
  draw();
  return () => { offNotes(); size.disconnect(); sweep(); main.onclick = null; };
}
