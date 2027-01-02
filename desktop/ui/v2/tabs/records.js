// Recordings and videos turned into a short text. Listening itself is switched by keys (core/ears.js).
import { $, $$, icon, esc, on, toast, sheet, uid, dayKey } from '../core/lib.js';
import { head, btn, ask } from '../core/page.js';
import { host, api, post } from '../core/host.js';
import { ears, clock } from '../core/ears.js';
import { tasks } from '../core/tasks.js';
import { notes } from './notes.js';

const KIND = { call: 'phone', file: 'film', link: 'link' };
const DEMO = () => [
  { id: 'd1', kind: 'call', title: 'Созвон про сайт', at: Date.now() - 5 * 36e5, seconds: 1870, state: 'ready', summary: { short: 'Домовились показати першу версію сайту в п’ятницю. Дизайн подобається, треба спростити головну.', points: ['Головна сторінка завелика, лишити один заклик', 'Ціни показати одразу, без кнопки', 'Мобільна версія важливіша за комп’ютерну'], tasks: [{ who: 'Я', what: 'Надіслати макет головної', when: 'середа' }, { who: 'Олег', what: 'Зібрати тексти', when: 'четвер' }], questions: ['Хто платить за домен?'] }, lines: [{ at: 0, who: 'them', text: 'Привіт! Подивився макет, загалом подобається.' }, { at: 6, who: 'me', text: 'Супер. Що б ти змінив на головній?' }, { at: 11, who: 'them', text: 'Вона завелика. Лишив би один заклик.' }] },
  { id: 'd2', kind: 'link', title: 'Як вчаться нейромережі', at: Date.now() - 27 * 36e5, seconds: 1120, state: 'ready', summary: { short: 'Мережа вгадує, міряє похибку й потроху виправляє ваги.', points: ['Похибка показує, куди рухатись', 'Малий крок надійніший за великий'], tasks: [], questions: [] }, lines: [{ at: 0, who: '', text: 'Today we will look at how neural networks learn.' }] },
];
const WHO = { me: 'Я', them: 'Вони' };
let demo = null;

const text = (s) => [s.short, s.points.length ? `Головне:\n${s.points.map((p) => `• ${p}`).join('\n')}` : '', s.tasks.length ? `Домовились:\n${s.tasks.map((t) => `• ${t.who ? `${t.who}: ` : ''}${t.what}${t.when ? ` (${t.when})` : ''}`).join('\n')}` : '', s.questions.length ? `Без відповіді:\n${s.questions.map((q) => `• ${q}`).join('\n')}` : ''].filter(Boolean).join('\n\n');

export async function openRecord(id, changed = () => {}) {
  let r;
  try { r = host.real ? await api(`/ears/records/${id}`) : demo.find((x) => x.id === id); } catch (e) { toast(e.message); return; }
  sheet(r.title, (b, close) => {
    const s = r.summary, d = b.closest('dialog'); d.classList.add('ea-rec');
    const list = (name, items) => (items.length ? `<h3>${name}</h3><ul>${items.join('')}</ul>` : '');
    b.innerHTML = `${s ? `<p class="lead">${esc(s.short)}</p>${list('Головне', s.points.map((p) => `<li>${esc(p)}</li>`))}
        ${list('Домовились', s.tasks.map((t, i) => `<li class="do"><span>${t.who ? `<b>${esc(t.who)}:</b> ` : ''}${esc(t.what)}${t.when ? ` <small>${esc(t.when)}</small>` : ''}</span><button type="button" class="chip" data-t="${i}">${icon('plus', 15)}У план</button></li>`))}
        ${list('Без відповіді', s.questions.map((q) => `<li>${esc(q)}</li>`))}` : `<p class="muted">${esc(r.error || (r.state === 'thinking' ? 'Роблю підсумок…' : 'Підсумку ще немає.'))}</p>`}
      <div class="chips-row">${s ? btn('Копіювати', 'copy', 'data-a="copy"', true) + btn('У нотатки', 'notebook-text', 'data-a="note"') : btn('Зробити підсумок', 'sparkles', 'data-a="again"', true)}${btn('Назва', 'pencil', 'data-a="name"')}${btn('Видалити', 'trash-2', 'data-a="del"')}</div>
      <details ${s ? '' : 'open'}><summary>Увесь текст</summary><div class="ea-text">${r.lines.map((l) => `<p><time>${clock(l.at)}</time><span>${l.who ? `<b>${esc(WHO[l.who] || l.who)}</b> ` : ''}${esc(l.text)}</span></p>`).join('')}</div></details>`;
    b.onclick = async (e) => {
      const x = e.target.closest('button'); if (!x) return;
      const { a, t } = x.dataset;
      try {
        if (t) { const k = s.tasks[t]; await tasks.add(k.what + (k.when ? ` (${k.when})` : ''), '', dayKey()); x.innerHTML = `${icon('check', 15)}Є`; x.disabled = true; }
        else if (a === 'copy') { await navigator.clipboard.writeText(`${r.title}\n\n${text(s)}`); toast('Скопійовано'); }
        else if (a === 'note') { notes.save([{ id: uid(), tab: 'Записи', title: r.title, text: text({ ...s, tasks: [] }), items: s.tasks.map((k) => [`${k.who ? `${k.who}: ` : ''}${k.what}`, false]) }, ...notes.all()]); toast('Лежить у Нотатках, папка «Записи»'); }
        else if (a === 'again') { await api(`/ears/records/${id}/summary`, 'POST'); close(); changed(); }
        else if (a === 'name') { close(); const n = await ask('Назва запису', r.title); if (n) { if (host.real) await api(`/ears/records/${id}`, 'PATCH', { title: n.slice(0, 120) }); else r.title = n; changed(); } }
        else if (a === 'del') {
          if (x.dataset.sure) { if (host.real) await api(`/ears/records/${id}`, 'DELETE'); else demo = demo.filter((y) => y.id !== id); close(); changed(); }
          else { x.dataset.sure = 1; x.lastChild.textContent = 'Точно видалити?'; }
        }
      } catch (err) { toast(err.message); }
    };
  });
}

/** Calls, lectures and videos with their summaries. A sheet, not a tab: opened from the search, Notes, the island and Settings. */
export function openRecords() {
  demo ||= DEMO();
  sheet('Записи', (b) => {
    const box = b.closest('dialog'); box.classList.add('ea-all');
    b.innerHTML = `<form class="ea-drop"><div><b></b><small></small></div><input class="field" name="u" placeholder="https://…" aria-label="Посилання на відео" autocomplete="off"><span class="do"></span><input type="file" accept="audio/*,video/*,.mkv" hidden></form><p class="ea-err" role="alert" hidden></p><div class="ea-list"></div>`;
    const drop = $('.ea-drop', b), file = $('input[type=file]', b), listEl = $('.ea-list', b);
    let alive = true;
    function drawJob() {
      const j = ears.job; drop.classList.toggle('busy', !!j);
      drop.style.setProperty('--part', `${Math.round((j?.part || 0) * 100)}%`);
      $('div b', drop).textContent = j ? `Слухаю «${j.title.length > 44 ? `${j.title.slice(0, 42)}…` : j.title}»` : 'Кинь сюди відео чи запис';
      $('div small', drop).textContent = j ? (j.part ? `${Math.round(j.part * 100)}%` : 'готую звук') : 'або встав посилання, і буде короткий підсумок';
      $('.do', drop).innerHTML = j ? btn('Зупинити', 'x', 'data-a="stop"') : btn('Файл', 'upload', 'data-a="file"');
      const er = $('.ea-err', b); er.hidden = !ears.error; er.textContent = ears.error;
    }
    const day = (at) => { const d = new Date(at), k = dayKey(d); return `${k === dayKey() ? 'сьогодні' : k === dayKey(new Date(Date.now() - 864e5)) ? 'вчора' : d.toLocaleDateString('uk', { day: 'numeric', month: 'long' })}, ${d.toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })}`; };
    async function load() {
      let records = [];
      try { records = host.real ? await api('/ears/records') : demo; } catch (e) { toast(e.message); }
      if (!alive) return;
      listEl.innerHTML = records.map((r, i) => `<button type="button" class="ea-row" data-r="${esc(r.id)}" style="--i:${Math.min(i, 8)}"><i>${icon(KIND[r.kind] || 'mic', 20)}</i><span><b>${esc(r.title)}</b><small>${esc(r.summary?.short || r.error || (r.state === 'thinking' ? 'Роблю підсумок…' : 'Без підсумку'))}</small></span><time>${day(r.at)}<br>${clock(r.seconds)}</time></button>`).join('')
        || '<p class="muted">Записів ще немає. Ctrl+Alt+R записує созвон або лекцію.</p>';
    }
    drop.onsubmit = (e) => { e.preventDefault(); const u = drop.u.value.trim(); if (u) giveLink(u).then((ok) => { if (ok) drop.u.value = ''; }); };
    drop.u.onpaste = () => setTimeout(() => { if (/^https?:\/\/\S+$/.test(drop.u.value.trim())) drop.requestSubmit(); });
    file.onchange = () => { if (file.files[0]) giveFile(file.files[0]); file.value = ''; };
    box.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
    box.ondragleave = (e) => { if (!box.contains(e.relatedTarget)) drop.classList.remove('over'); };
    box.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0], u = e.dataTransfer.getData('text/uri-list'); if (f) giveFile(f); else if (u) giveLink(u.split('\n')[0]); };
    b.onclick = (e) => {
      const { a, r } = e.target.closest('button')?.dataset || {};
      if (r) openRecord(r, load);
      else if (a === 'file') file.click();
      else if (a === 'stop') api('/ears/file/cancel', 'POST').catch((er) => toast(er.message));
    };
    const offs = [on('ears', drawJob), on('ears-job', drawJob), on('ears-record', load)];
    box.addEventListener('close', () => { alive = false; offs.forEach((f) => f()); });
    drawJob(); load();
  });
}
on('open-record', (id) => openRecord(id));
export async function giveFile(f) {
  if (!host.real) { toast('У браузері це приклад. Файли розбирає додаток'); return; }
  try { await post(`/ears/file?name=${encodeURIComponent(f.name)}`, f, 'application/octet-stream'); } catch (e) { toast(e.message); }
}
async function giveLink(u) {
  if (!host.real) { toast('У браузері це приклад. Посилання розбирає додаток'); return false; }
  try { await api('/ears/link', 'POST', { source: u }); return true; } catch (e) { toast(e.message); return false; }
}
