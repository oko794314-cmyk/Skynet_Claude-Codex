// «Слух»: subtitles over any program, a recording with a summary, dictation, and a video turned into a short text.
import { $, $$, icon, esc, on, toast, sheet, uid, dayKey } from '../core/lib.js';
import { head, btn, ask } from '../core/page.js';
import { host, api, post } from '../core/host.js';
import { ears, ENGINES, clock, recorded } from '../core/ears.js';
import { tasks } from '../core/tasks.js';
import { notes } from './notes.js';

const JOBS = [
  ['captions', 'Субтитри', 'captions', 'Поверх будь-якої програми', 'Увімкнути', 'Ctrl Alt C'],
  ['record', 'Запис', 'radio', 'Созвон або лекція, потім підсумок', 'Записати', 'Ctrl Alt R'],
  ['dictate', 'Диктування', 'mic', 'Друкує голосом, де стоїть курсор', 'Диктувати', 'Ctrl Alt D'],
];
const LANGS = [['', 'Без перекладу'], ['uk', 'Українською'], ['en', 'Англійською'], ['pl', 'Польською'], ['de', 'Німецькою']];
const KIND = { call: 'phone', file: 'film', link: 'link' };
const DEMO = () => [
  { id: 'd1', kind: 'call', title: 'Созвон про сайт', at: Date.now() - 5 * 36e5, seconds: 1870, state: 'ready', summary: { short: 'Домовились показати першу версію сайту в п’ятницю. Дизайн подобається, треба спростити головну.', points: ['Головна сторінка завелика, лишити один заклик', 'Ціни показати одразу, без кнопки', 'Мобільна версія важливіша за комп’ютерну'], tasks: [{ who: 'Я', what: 'Надіслати макет головної', when: 'середа' }, { who: 'Олег', what: 'Зібрати тексти', when: 'четвер' }], questions: ['Хто платить за домен?'] }, lines: [{ at: 0, who: 'them', text: 'Привіт! Подивився макет, загалом подобається.' }, { at: 6, who: 'me', text: 'Супер. Що б ти змінив на головній?' }, { at: 11, who: 'them', text: 'Вона завелика. Лишив би один заклик.' }] },
  { id: 'd2', kind: 'link', title: 'Як вчаться нейромережі', at: Date.now() - 27 * 36e5, seconds: 1120, state: 'ready', summary: { short: 'Мережа вгадує, міряє похибку й потроху виправляє ваги.', points: ['Похибка показує, куди рухатись', 'Малий крок надійніший за великий'], tasks: [], questions: [] }, lines: [{ at: 0, who: '', text: 'Today we will look at how neural networks learn.' }] },
];
const WHO = { me: 'Я', them: 'Вони' };
let demo = null;

const text = (s) => [s.short, s.points.length ? `Головне:\n${s.points.map((p) => `• ${p}`).join('\n')}` : '', s.tasks.length ? `Домовились:\n${s.tasks.map((t) => `• ${t.who ? `${t.who}: ` : ''}${t.what}${t.when ? ` (${t.when})` : ''}`).join('\n')}` : '', s.questions.length ? `Без відповіді:\n${s.questions.map((q) => `• ${q}`).join('\n')}` : ''].filter(Boolean).join('\n\n');

function pickEngine() {
  sheet('Де розпізнавати мову', (b, close) => {
    b.innerHTML = Object.entries(ENGINES).map(([id, e]) => {
      const miss = ears.engines.find((x) => x.id === id)?.missing;
      return `<button type="button" class="ea-eng" data-e="${id}" aria-pressed="${ears.set.engine === id}">${icon(e.icon, 22)}<span><b>${e.name}${e.tag ? `<em>${e.tag}</em>` : ''}</b><small>${e.note}</small><small>${miss ? `<i>${esc(miss)}</i>` : e.where}</small></span></button>`;
    }).join('') + '<p class="muted">Звук на диск не пишеться, лишаються тільки слова. Підсумок і переклад робить модель, обрана в чаті.</p>';
    b.onclick = (ev) => { const x = ev.target.closest('[data-e]'); if (x) { ears.choose({ engine: x.dataset.e }); close(); } };
  });
}

function look() {
  sheet('Вигляд субтитрів', (b) => {
    const seg = (k, list) => `<div class="seg">${list.map(([v, n]) => `<button type="button" data-k="${k}" data-v="${v}" aria-pressed="${ears.set[k] === v}">${n}</button>`).join('')}</div>`;
    const draw = () => { b.innerHTML = `<div class="row"><span>Де</span>${seg('place', [['bottom', 'Знизу'], ['top', 'Згори']])}</div><div class="row"><span>Розмір</span>${seg('size', [['small', 'Малі'], ['normal', 'Звичайні'], ['big', 'Великі']])}</div>`; };
    draw();
    b.onclick = async (e) => { const x = e.target.closest('[data-k]'); if (x) { await ears.choose({ [x.dataset.k]: x.dataset.v }); draw(); } };
  });
}

async function openRecord(id, changed) {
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

export const earsTab = { mount(main) {
  demo ||= DEMO();
  let records = [], alive = true;
  main.innerHTML = `<div class="page ears">${head('Слух', 'Чує, що грає на комп’ютері й що кажеш ти.', '<button type="button" class="chip" data-a="engine"></button>')}
    <div class="ea-jobs"></div><p class="ea-err" role="alert" hidden></p>
    <section class="box ea-live" hidden aria-live="off"></section>
    <form class="ea-drop"><span class="big">${icon('film', 26)}</span><div><b>Кинь сюди відео чи запис</b><small>або встав посилання, і буде короткий підсумок</small></div><input class="field" name="u" placeholder="https://…" aria-label="Посилання на відео" autocomplete="off">${btn('Файл', 'upload', 'data-a="file"')}<input type="file" accept="audio/*,video/*,.mkv" hidden></form>
    <h2 class="ea-h">Записи</h2><div class="ea-list"></div></div>`;
  const jobs = $('.ea-jobs', main), live = $('.ea-live', main), drop = $('.ea-drop', main), file = $('input[type=file]', main), listEl = $('.ea-list', main);

  function draw() {
    const e = ENGINES[ears.set.engine];
    $('[data-a=engine]', main).innerHTML = `${icon(e?.icon || 'cpu', 17)}<span>${e ? e.name : 'Обери розпізнавання'}</span>`;
    jobs.innerHTML = JOBS.map(([id, name, ic, note, go, keys]) => {
      const yes = ears.on.includes(id);
      const more = id === 'captions' ? `<select class="field" data-s="translate" aria-label="Переклад субтитрів">${LANGS.map(([v, n]) => `<option value="${v}" ${ears.set.translate === v ? 'selected' : ''}>${n}</option>`).join('')}</select><button type="button" class="round" data-a="look" aria-label="Вигляд субтитрів" title="Вигляд субтитрів">${icon('settings-2', 18)}</button>`
        : id === 'record' ? `<label class="ea-mic"><span>Мій голос теж</span><input type="checkbox" class="tog" data-s="mic" ${ears.set.mic ? 'checked' : ''} ${ears.record ? 'disabled' : ''}></label>` : '<span class="muted">Текст лягає сам, фраза за фразою</span>';
      return `<article class="box ea-job ${yes ? 'on' : ''}"><header><i>${icon(ic, 22)}</i><kbd>${keys.split(' ').join('+')}</kbd></header><h3>${name}</h3><p>${note}</p><div class="opt">${more}</div>
        <button type="button" class="btn ${yes ? '' : 'main'}" data-j="${id}">${yes ? `${icon('square', 16)}<span>Стоп</span>${id === 'record' ? '<time></time>' : ''}` : go}</button></article>`;
    }).join('');
    const er = $('.ea-err', main); er.hidden = !ears.error; er.textContent = ears.error;
    tick(); drawLive(); drawJob();
  }
  const tick = () => { const t = $('.ea-job time', main); if (t) t.textContent = clock(recorded()); };
  function drawLive() {
    live.hidden = !ears.on.length; if (live.hidden) return;
    const down = live.scrollHeight - live.scrollTop - live.clientHeight < 40;
    live.innerHTML = ears.lines.slice(-30).map((l) => `<p class="${l.final ? '' : 'guess'}">${ears.on.includes('record') || l.who === 'me' ? `<b>${WHO[l.who]}</b>` : ''}<span>${esc(l.tr || l.text)}${l.tr ? `<small>${esc(l.text)}</small>` : ''}</span></p>`).join('') || '<p class="muted">Слухаю. Щойно хтось заговорить, слова з’являться тут.</p>';
    if (down) live.scrollTop = live.scrollHeight;
  }
  function drawJob() {
    const j = ears.job; drop.classList.toggle('busy', !!j);
    drop.style.setProperty('--part', `${Math.round((j?.part || 0) * 100)}%`);
    $('div b', drop).textContent = j ? `Слухаю «${j.title.length > 44 ? `${j.title.slice(0, 42)}…` : j.title}»` : 'Кинь сюди відео чи запис';
    $('div small', drop).textContent = j ? (j.part ? `${Math.round(j.part * 100)}%` : 'готую звук') : 'або встав посилання, і буде короткий підсумок';
    $('[data-a=file] , [data-a=stop]', drop).outerHTML = j ? btn('Зупинити', 'x', 'data-a="stop"') : btn('Файл', 'upload', 'data-a="file"');
  }
  const day = (at) => { const d = new Date(at), k = dayKey(d); return `${k === dayKey() ? 'сьогодні' : k === dayKey(new Date(Date.now() - 864e5)) ? 'вчора' : d.toLocaleDateString('uk', { day: 'numeric', month: 'long' })}, ${d.toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })}`; };
  async function load() {
    try { records = host.real ? await api('/ears/records') : demo; } catch (e) { toast(e.message); }
    if (!alive) return;
    listEl.innerHTML = records.map((r, i) => `<button type="button" class="ea-row" data-r="${esc(r.id)}" style="--i:${Math.min(i, 8)}"><i>${icon(KIND[r.kind] || 'mic', 20)}</i><span><b>${esc(r.title)}</b><small>${esc(r.summary?.short || r.error || (r.state === 'thinking' ? 'Роблю підсумок…' : 'Без підсумку'))}</small></span><time>${day(r.at)}<br>${clock(r.seconds)}</time></button>`).join('')
      || '<p class="muted">Тут лежатимуть твої созвони, лекції й відео з підсумками.</p>';
  }
  async function give(f) {
    if (!host.real) { toast('У браузері це приклад. Файли розбирає додаток'); return; }
    if (!ears.set.engine) { pickEngine(); return; }
    try { await post(`/ears/file?name=${encodeURIComponent(f.name)}`, f, 'application/octet-stream'); } catch (e) { toast(e.message); }
  }
  async function link(u) {
    if (!host.real) { toast('У браузері це приклад. Посилання розбирає додаток'); return; }
    try { await api('/ears/link', 'POST', { source: u }); drop.u.value = ''; } catch (e) { toast(e.message); }
  }

  drop.onsubmit = (e) => { e.preventDefault(); const u = drop.u.value.trim(); if (u) link(u); };
  drop.u.onpaste = () => setTimeout(() => { if (/^https?:\/\/\S+$/.test(drop.u.value.trim())) drop.requestSubmit(); });
  file.onchange = () => { if (file.files[0]) give(file.files[0]); file.value = ''; };
  main.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  main.ondragleave = (e) => { if (!main.contains(e.relatedTarget)) drop.classList.remove('over'); };
  main.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0], u = e.dataTransfer.getData('text/uri-list'); if (f) give(f); else if (u) link(u.split('\n')[0]); };
  main.onchange = (e) => { const k = e.target.dataset.s; if (k) ears.choose({ [k]: k === 'mic' ? e.target.checked : e.target.value }); };
  main.onclick = async (e) => {
    const x = e.target.closest('button'); if (!x) return;
    const { a, j, r } = x.dataset;
    if (j) { if (!ears.set.engine) { pickEngine(); return; } x.disabled = true; await (ears.on.includes(j) ? ears.off(j) : ears.start(j)); x.disabled = false; }
    else if (r) openRecord(r, load);
    else if (a === 'engine') pickEngine();
    else if (a === 'look') look();
    else if (a === 'file') file.click();
    else if (a === 'stop') api('/ears/file/cancel', 'POST').catch((er) => toast(er.message));
  };
  const offs = [on('ears', draw), on('ears-line', drawLive), on('ears-job', drawJob), on('ears-record', load)], t = setInterval(tick, 500);
  draw(); load();
  return () => { alive = false; clearInterval(t); offs.forEach((f) => f()); main.onclick = main.onchange = main.ondragover = main.ondragleave = main.ondrop = null; };
} };
