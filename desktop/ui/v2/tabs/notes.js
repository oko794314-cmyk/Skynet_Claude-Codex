// Notes: write a thought at once, see every card on one wall, open one and it grows into the editor.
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

export function mount(main) {
  let list = notes.all(), folder = '', editing = null;
  main.innerHTML = `<div class="page notes">${head('Нотатки', '', `<input class="field seek" type="search" placeholder="Знайти" aria-label="Пошук у нотатках">${host.phone ? '' : btn('Записи', 'film', 'data-n="records"')}`)}
    <form class="capture" autocomplete="off"><input name="t" placeholder="Запиши думку й натисни Enter" aria-label="Нова нотатка" maxlength="200"><button type="button" class="round" data-n="blank" aria-label="Порожня картка" title="Порожня картка">${icon('maximize-2', 18)}</button><button class="go" aria-label="Зберегти">${icon('plus', 20, 2.4)}</button></form>
    <div class="nt-folders" role="tablist"></div><div class="nt-wall"></div></div>`;
  const wall = $('.nt-wall', main), find = $('.seek', main), folders = $('.nt-folders', main), capture = $('.capture', main);
  const save = () => notes.save(list);
  const byId = (id) => list.find((n) => n.id === id);
  const hits = () => { const q = find.value.toLowerCase().trim(); return list.filter((n) => (!folder || n.tab === folder) && (!q || `${n.tab} ${n.title} ${n.text} ${n.items.map((i) => i[0]).join(' ')}`.toLowerCase().includes(q))); };

  const face = (n) => `<span class="nt-tag">${esc(n.tab)}</span>${n.photo ? `<img src="${n.photo}" alt="">` : ''}${n.title ? `<h3>${esc(n.title)}</h3>` : ''}${n.text ? `<p>${esc(n.text.slice(0, 220))}</p>` : ''}${n.items.length ? `<ul>${n.items.slice(0, 4).map(([t, d], i) => `<li class="${d ? 'done' : ''}"><button type="button" role="checkbox" aria-checked="${d}" data-ck="${i}" aria-label="${esc(t)}">${icon('check', 12, 3)}</button><span>${esc(t)}</span></li>`).join('')}</ul>${n.items.length > 4 ? `<small>ще ${n.items.length - 4}</small>` : ''}` : ''}${!n.title && !n.text && !n.items.length && !n.photo ? '<p>Порожня картка</p>' : ''}`;

  /** Cards glide from where they were to where they are now; new ones pop in. */
  function draw() {
    const names = [...new Set(list.map((n) => n.tab))];
    if (folder && !names.includes(folder)) folder = '';
    folders.innerHTML = names.length > 1 ? ['', ...names].map((f) => `<button type="button" role="tab" aria-selected="${f === folder}" data-folder="${esc(f)}" style="--t:${f ? tint(f) : 'var(--p)'}">${f ? esc(f) : 'Усі'}</button>`).join('') : '';
    const was = new Map($$('.nt', wall).map((c) => [c.dataset.id, c.getBoundingClientRect()]));
    const show = hits();
    wall.innerHTML = show.map((n) => `<article class="nt" tabindex="0" data-id="${n.id}" style="--t:${tint(n.tab)}">${face(n)}</article>`).join('') || `<p class="muted none">${list.length ? 'Нічого не знайшов' : 'Тут поки порожньо. Запиши першу думку вгорі.'}</p>`;
    if (calm()) return;
    $$('.nt', wall).forEach((c, i) => {
      const a = was.get(c.dataset.id), b = c.getBoundingClientRect();
      if (!a) c.animate([{ opacity: 0, transform: 'translateY(18px) scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 560, delay: Math.min(i, 12) * 40, easing: JELLY(), fill: 'backwards' });
      else if (Math.abs(a.left - b.left) > 1 || Math.abs(a.top - b.top) > 1) c.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px)` }, { transform: 'none' }], { duration: 480, easing: JELLY() });
    });
  }

  /* ---------- the editor grows out of its card and goes back into it ---------- */
  function open(id, focus) {
    const n = byId(id); if (!n || editing) return;
    const from = $(`.nt[data-id="${id}"]`, wall);
    const d = editing = document.createElement('dialog');
    d.className = 'sheet nt-edit';
    d.style.setProperty('--t', tint(n.tab));
    document.body.append(d);
    const paint = () => {
      d.innerHTML = `<div class="top"><button type="button" class="nt-tag" data-n="tab">${esc(n.tab)}</button><span class="grow"></span><button type="button" class="round" data-n="photo" aria-label="Додати фото" title="Фото">${icon('image-plus', 19)}</button><button type="button" class="round" data-n="del" aria-label="Видалити" title="Видалити">${icon('trash-2', 19)}</button><button type="button" class="round" data-n="close" aria-label="Закрити">${icon('x', 19)}</button></div>
        ${n.photo ? `<figure><img src="${n.photo}" alt="Фото"><button type="button" class="x" data-n="nophoto" aria-label="Прибрати фото">${icon('x', 14)}</button></figure>` : ''}
        <input class="title" aria-label="Назва" value="${esc(n.title)}" placeholder="Назва">
        <textarea class="text" aria-label="Текст" placeholder="Пиши тут">${esc(n.text)}</textarea>
        <ul>${n.items.map(([t, done], i) => `<li class="${done ? 'done' : ''}"><button type="button" role="checkbox" aria-checked="${done}" data-ck="${i}" aria-label="${esc(t)}">${icon('check', 14, 3)}</button><input data-it="${i}" value="${esc(t)}" aria-label="Пункт"><button type="button" class="x" data-rm="${i}" aria-label="Прибрати пункт">${icon('x', 14)}</button></li>`).join('')}</ul>
        <input class="add" placeholder="＋ Додати пункт" aria-label="Новий пункт" enterkeyhint="done">
        ${btn('Напиши сценарій за цим', 'sparkles', 'data-n="agent"')}`;
      grow();
    };
    const grow = () => { const t = $('.text', d); if (!t) return; t.style.height = 'auto'; t.style.height = `${Math.min(320, Math.max(76, t.scrollHeight))}px`; };
    const offset = () => {
      const a = $(`.nt[data-id="${n.id}"]`, wall)?.getBoundingClientRect(), b = d.getBoundingClientRect();
      return a ? `translate(${a.left + a.width / 2 - b.left - b.width / 2}px,${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${a.width / b.width},${a.height / b.height})` : 'scale(.9)';
    };
    const close = () => {
      if (editing !== d) return;
      editing = null;
      if (!n.title && !n.text && !n.items.length && !n.photo) { list = list.filter((x) => x !== n); save(); }
      draw();
      const end = () => d.remove();
      if (calm()) return end();
      d.classList.add('out');
      d.animate([{ transform: 'none', opacity: 1 }, { transform: offset(), opacity: 0 }], { duration: 260, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' }).onfinish = end;
    };
    d.note = n; d.paint = paint;
    paint(); d.showModal();
    if (!calm() && from) d.animate([{ transform: offset(), opacity: .3 }, { transform: 'none', opacity: 1 }], { duration: 520, easing: JELLY() });
    (focus ? $(focus, d) : null)?.focus();
    d.oncancel = (e) => { e.preventDefault(); close(); };
    d.oninput = (e) => {
      d.typed = Date.now();
      if (e.target.matches('.title')) n.title = e.target.value;
      else if (e.target.matches('.text')) { n.text = e.target.value; grow(); }
      else if (e.target.dataset.it) n.items[e.target.dataset.it][0] = e.target.value;
      else return;
      save();
    };
    d.onkeydown = (e) => {
      if (e.key === 'Enter' && e.target.matches('.add') && e.target.value.trim()) { n.items.push([e.target.value.trim(), false]); save(); paint(); $('.add', d).focus(); }
      else if (e.key === 'Enter' && e.target.matches('.title')) $('.text', d).focus();
    };
    d.onclick = async (e) => {
      if (e.target === d) { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close(); return; }
      const t = e.target.closest('button'); if (!t) return;
      const k = t.dataset.n;
      if (t.dataset.ck !== undefined) { n.items[t.dataset.ck][1] = !n.items[t.dataset.ck][1]; save(); paint(); }
      else if (t.dataset.rm !== undefined) { n.items.splice(t.dataset.rm, 1); save(); paint(); }
      else if (k === 'close') close();
      else if (k === 'photo') photo.click();
      else if (k === 'nophoto') { delete n.photo; save(); paint(); }
      else if (k === 'tab') { const v = await ask('Тека', n.tab); if (v) { n.tab = v.slice(0, 24); d.style.setProperty('--t', tint(n.tab)); save(); paint(); } }
      else if (k === 'agent') { close(); sendToChat(`Напиши сценарій за нотаткою «${n.title}». ${n.text} ${n.items.map((i) => i[0]).join('; ')}`.trim()); }
      else if (k === 'del') {
        const i = list.indexOf(n); list.splice(i, 1); save();
        editing = null; d.remove(); draw();
        toast('Картку видалено', { label: 'Повернути', run: () => { list.splice(i, 0, n); save(); if (main.contains(wall)) draw(); } });
      }
    };
    photo.onchange = async () => { if (!photo.files[0]) return; try { n.photo = await shrinkImage(photo.files[0], 640); save(); paint(); } catch { toast('Це фото не відкрилося'); } photo.value = ''; };
  }
  const photo = document.createElement('input'); photo.type = 'file'; photo.accept = 'image/*';

  function add(title) {
    const n = { id: uid(), tab: folder || 'Нове', title, text: '', items: [] };
    list.unshift(n); find.value = ''; save(); log.add('notebook-text', 'Нова картка в нотатках'); draw();
    return n;
  }
  capture.onsubmit = (e) => { e.preventDefault(); const v = capture.t.value.trim(); if (!v) return capture.t.focus(); capture.reset(); add(v); };
  find.oninput = draw;
  main.onclick = (e) => {
    if (e.target.closest('[data-n=records]')) { openRecords(); return; }
    if (e.target.closest('[data-n=blank]')) { const v = capture.t.value.trim(); capture.reset(); open(add(v).id, v ? '.text' : '.title'); return; }
    const f = e.target.closest('[data-folder]');
    if (f) { folder = f.dataset.folder; draw(); return; }
    const card = e.target.closest('.nt'); if (!card) return;
    const ck = e.target.closest('[data-ck]');
    if (ck) { const n = byId(card.dataset.id), it = n.items[ck.dataset.ck]; it[1] = !it[1]; save(); ck.setAttribute('aria-checked', it[1]); ck.closest('li').classList.toggle('done', it[1]); return; }
    open(card.dataset.id);
  };
  wall.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('.nt')) open(e.target.dataset.id, '.title'); };
  const offNotes = on('notes', () => {
    list = notes.all();
    const n = editing?.note;
    if (!n) return draw();
    // while the person is writing, their open card wins over what came from another device; a card that is only open shows the new text
    const i = list.findIndex((x) => x.id === n.id), came = list[i];
    if (i < 0) { list.unshift(n); return; }
    list[i] = n;
    if (Date.now() - (editing.typed || 0) < 4000 || JSON.stringify(came) === JSON.stringify(n)) return;
    delete n.photo; Object.assign(n, came); editing.paint();
  });
  draw();
  return () => { offNotes(); editing?.remove(); editing = null; main.onclick = null; };
}
