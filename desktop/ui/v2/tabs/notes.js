// Notes as a card drawer: folder tabs stick out behind the open card.
import { $, icon, esc, store, uid, toast, shrinkImage, on } from '../core/lib.js';
import { head, btn, ask } from '../core/page.js';
import { sendToChat } from './chat.js';
import { log } from '../core/log.js';
import { host } from '../core/host.js';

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

export function mount(main) {
  let list = notes.all(), at = list[0]?.id;
  main.innerHTML = `<div class="page notes">${head('Нотатки', 'Натисни на корінець, і картка вийде зі стосу.', `<input class="field seek" type="search" placeholder="Знайти в нотатках" aria-label="Пошук у нотатках">${btn('Нова картка', 'plus', 'data-n="new"', true)}`)}<div class="drawer-box"><div class="spines"></div><article class="card"></article></div></div>`;
  const spines = $('.spines', main), card = $('.card', main), find = $('.seek', main);
  const cur = () => list.find((n) => n.id === at);
  const save = () => notes.save(list);
  function drawSpines() {
    const q = find.value.toLowerCase().trim();
    const hit = list.filter((n) => !q || `${n.tab} ${n.title} ${n.text} ${n.items.map((i) => i[0]).join(' ')}`.toLowerCase().includes(q));
    spines.innerHTML = hit.filter((n) => n.id !== at).map((n, i) => `<button type="button" data-id="${n.id}" style="--i:${i % 5}">${esc(n.tab)}<small>${esc(n.title)}</small></button>`).join('') || (q ? '<p class="muted">Нічого не знайшов</p>' : '');
  }
  function drawCard(anim) {
    const n = cur();
    card.hidden = !n;
    if (!n) return;
    card.innerHTML = `<div class="top"><button type="button" class="tabname" data-n="tab">${esc(n.tab)}</button><span class="grow"></span><button type="button" class="round" data-n="photo" aria-label="Додати фото">${icon('image-plus', 19)}</button><button type="button" class="round" data-n="del" aria-label="Видалити картку">${icon('trash-2', 19)}</button></div>
      <input class="title" aria-label="Назва" value="${esc(n.title)}" placeholder="Назва">
      <div class="body"><div><textarea class="text" aria-label="Текст" placeholder="Пиши тут">${esc(n.text)}</textarea>
      <ul>${n.items.map(([t, d], i) => `<li class="${d ? 'done' : ''}"><button type="button" role="checkbox" aria-checked="${d}" data-ck="${i}" aria-label="${esc(t)}">${icon('check', 14, 3)}</button><input data-it="${i}" value="${esc(t)}" aria-label="Пункт"><button type="button" class="x" data-rm="${i}" aria-label="Прибрати пункт">${icon('x', 14)}</button></li>`).join('')}</ul>
      <input class="add" placeholder="＋ Додати пункт" aria-label="Новий пункт" enterkeyhint="done"></div>${n.photo ? `<figure><img src="${n.photo}" alt="Фото"><button type="button" class="x" data-n="nophoto" aria-label="Прибрати фото">${icon('x', 14)}</button></figure>` : ''}</div>
      <button type="button" class="btn agent" data-n="agent">${icon('sparkles', 17)}Напиши сценарій за цим</button>`;
    if (anim) card.animate([{ transform: 'translateY(-34px) rotate(-1.2deg)', opacity: .4 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
    const ta = $('.text', card); ta.style.height = `${Math.max(70, ta.scrollHeight)}px`;
  }
  const draw = (anim) => { drawSpines(); drawCard(anim); };
  const offNotes = on('notes', () => { list = notes.all(); const typing = !!cur() && card.contains(document.activeElement); if (!cur()) at = list[0]?.id; if (typing) drawSpines(); else draw(); });
  spines.onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) { at = b.dataset.id; draw(true); } };
  find.oninput = drawSpines;
  find.onkeydown = (e) => { if (e.key === 'Enter') $('[data-id]', spines)?.click(); };
  card.oninput = (e) => {
    const n = cur();
    if (e.target.matches('.title')) n.title = e.target.value;
    else if (e.target.matches('.text')) { n.text = e.target.value; e.target.style.height = 'auto'; e.target.style.height = `${Math.max(70, e.target.scrollHeight)}px`; }
    else if (e.target.dataset.it) n.items[e.target.dataset.it][0] = e.target.value;
    else return;
    save();
  };
  card.onkeydown = (e) => {
    if (e.key === 'Enter' && e.target.matches('.add') && e.target.value.trim()) { cur().items.push([e.target.value.trim(), false]); save(); drawCard(); $('.add', card).focus(); }
  };
  const photo = document.createElement('input'); photo.type = 'file'; photo.accept = 'image/*';
  photo.onchange = async () => { if (!photo.files[0]) return; try { cur().photo = await shrinkImage(photo.files[0], 640); save(); drawCard(); } catch { toast('Це фото не відкрилося'); } photo.value = ''; };
  main.onclick = async (e) => {
    const n = cur(), t = e.target.closest('button'); if (!t) return;
    if (!n && t.dataset.n !== 'new') return;
    if (t.dataset.ck !== undefined) { n.items[t.dataset.ck][1] = !n.items[t.dataset.ck][1]; save(); drawCard(); }
    else if (t.dataset.rm !== undefined) { n.items.splice(t.dataset.rm, 1); save(); drawCard(); }
    else if (t.dataset.n === 'new') { const c = { id: uid(), tab: 'Нове', title: '', text: '', items: [] }; list.unshift(c); at = c.id; find.value = ''; save(); log.add('notebook-text', 'Нова картка в нотатках'); draw(true); $('.title', card).focus(); }
    else if (t.dataset.n === 'tab') { const v = await ask('Корінець картки', n.tab); if (v) { n.tab = v.slice(0, 24); save(); draw(); } }
    else if (t.dataset.n === 'photo') photo.click();
    else if (t.dataset.n === 'nophoto') { delete n.photo; save(); drawCard(); }
    else if (t.dataset.n === 'agent') sendToChat(`Напиши сценарій за нотаткою «${n.title}». ${n.text} ${n.items.map((i) => i[0]).join('; ')}`.trim());
    else if (t.dataset.n === 'del') {
      const i = list.indexOf(n); list.splice(i, 1); at = list[Math.min(i, list.length - 1)]?.id; save(); draw(true);
      toast('Картку видалено', { label: 'Повернути', run: () => { list.splice(i, 0, n); at = n.id; save(); if (main.contains(card)) draw(true); } });
    }
  };
  draw();
  return () => { offNotes(); main.onclick = null; };
}
