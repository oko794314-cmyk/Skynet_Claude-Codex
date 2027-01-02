// The pages of the open island. Each mounts into an element and may return a function that ends it.
import { $, $$, S, ago, api, choose, clamp, count, esc, fire, icon, isReal, mmss, note, on, oops, pad, put, raw, run, size, stream, tell } from './core.js';
import { open, stepAside } from './isle.js';
import { player } from './music.js';

const press = (what) => run(api('/quick/press', 'POST', { do: `do:${what}` }), () => fire('close'));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const sw = (on_, attrs) => `<button type="button" class="tgl" role="switch" aria-checked="${!!on_}" ${attrs}><i></i></button>`;

/* ---------- quick actions ---------- */
async function shot(mode) {
  const back = await stepAside(); // so that the island itself is not in the picture
  try {
    if (mode === 'screen') { const r = await api('/isle/shot/screen', 'POST'); back(); note({ mood: 'glad', thumb: r.thumb, title: 'Знімок екрана готовий', sub: `У буфері й у теці · ${r.w}×${r.h}`, tone: '#9fd6a6', ms: 7000, actions: [{ icon: 'tray', name: 'На полицю', run: () => run(api('/isle/shelf/take', 'POST', { path: r.path }), () => open('shelf')) }, { icon: 'folder', name: 'Показати в теці', main: true, run: () => run(api('/isle/show', 'POST', { path: r.path })) }] }); return; }
    await api(`/isle/shot/open/${mode}`, 'POST');
    const off = on('back', () => { off(); back(); }); setTimeout(() => { off(); back(); }, 60000);
  } catch (e) { back(); oops(e); }
}
export const TILES = {
  area: ['Область', 'area', () => shot('area')], screen: ['Весь екран', 'monitor', () => shot('screen')], read: ['Текст з екрана', 'scan', () => press('words')], pick: ['Піпетка', 'pipette', () => shot('color')],
  plain: ['Чистий текст', 'eraser', () => run(api('/isle/plain', 'POST'), (r) => note({ mood: 'glad', title: 'Оформлення прибрано', sub: r.text, ms: 2600 }))],
  rec: ['Запис екрана', 'film', () => { S.recAsk = !S.recAsk; fire('home'); }], zone: ['Спитати про місце', 'sparkles', () => press('zone')], dictate: ['Диктувати', 'mic', () => press('dictate')],
  captions: ['Субтитри', 'captions', () => press('captions')], talk: ['Запис розмови', 'radio', () => press('record')], cmd: ['Команда', 'terminal', () => press('ask')], menu: ['Швидке меню', 'zap', () => press('ring')],
};
const BLOCKS = { player: ['Музика', 'music'], clips: ['Недавно скопійоване', 'clipboard'], tasks: ['Справи на сьогодні', 'list-checks'], volume: ['Гучність', 'volume-2'], apps: ['Програми', 'app-window'] };

let editing = false;
function home(box) {
  let ends = [];
  const set = () => S.look.home;
  const has = (b) => set().blocks.includes(b);
  function draw() {
    ends.forEach((f) => f()); ends = [];
    const tiles = set().tiles.filter((t) => TILES[t]), music = has('player') && !!S.media, side = tiles.length;
    const left = `${music ? '<div class="box" data-b="player"></div>' : has('clips') ? '<div class="box rows" data-b="clips"></div>' : ''}${has('tasks') ? '<div class="box rows" data-b="tasks"></div>' : ''}${has('volume') ? '<div class="box vol" data-b="volume"></div>' : ''}`;
    box.className = 'tab home'; box.dataset.solo = left ? '' : '1';
    box.innerHTML = `${editing ? editor() : ''}${S.recAsk ? recBar() : ''}<div class="cols ${left && side ? '' : 'one'}">${left ? `<div class="col">${left}</div>` : ''}${side ? `<div class="tiles" data-c="${left ? 2 : Math.min(4, side)}">${tiles.map((t, i) => `<button type="button" class="tile" data-tile="${t}" style="--i:${i}">${icon(TILES[t][1], 17)}<span>${TILES[t][0]}</span></button>`).join('')}</div>` : ''}</div>
      ${has('apps') ? '<div class="box dock" data-b="apps"></div>' : ''}<button type="button" class="tune ${editing ? 'on' : ''}" data-h="edit" title="Зібрати Головну під себе" aria-label="Зібрати Головну під себе">${icon(editing ? 'check' : 'pencil', 14)}</button>`;
    const at = (n) => $(`[data-b=${n}]`, box);
    if (music) ends.push(player(at('player'), 'big'));
    if (at('clips')) ends.push(recent(at('clips')));
    if (at('tasks')) ends.push(todo(at('tasks'), 3));
    if (at('volume')) ends.push(volume(at('volume')));
    if (at('apps')) ends.push(dock(at('apps')));
  }
  const editor = () => `<div class="box edit"><b>Що на Головній</b><div class="chips">${Object.entries(BLOCKS).map(([k, [n, i]]) => `<button type="button" class="chip" data-eb="${k}" aria-pressed="${has(k)}">${icon(i, 14)}${n}</button>`).join('')}</div><div class="chips">${Object.entries(TILES).map(([k, [n, i]]) => `<button type="button" class="chip" data-et="${k}" aria-pressed="${set().tiles.includes(k)}">${icon(i, 14)}${n}</button>`).join('')}</div></div>`;
  const recBar = () => `<div class="box recbar"><span class="tx"><b>Що писати зі звуком</b><small>Файл MP4 ляже у Відео, тека Skynet</small></span>${[['none', 'Без звуку'], ['pc', 'Звук комп’ютера'], ['both', 'І мікрофон']].map(([k, n]) => `<button type="button" class="word ${k === 'pc' ? 'main' : ''}" data-rec="${k}">${n}</button>`).join('')}</div>`;
  box.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.h === 'edit') { editing = !editing; draw(); }
    else if (b.dataset.eb || b.dataset.et) {
      const k = b.dataset.eb || b.dataset.et, f = b.dataset.eb ? 'blocks' : 'tiles', all = Object.keys(b.dataset.eb ? BLOCKS : TILES), now = new Set(set()[f]);
      if (now.has(k)) now.delete(k); else now.add(k);
      choose('home', { ...set(), [f]: all.filter((x) => now.has(x)) }); draw();
    } else if (b.dataset.tile) TILES[b.dataset.tile][2]();
    else if (b.dataset.rec) { S.recAsk = false; run(api('/isle/rec/start', 'POST', { sound: b.dataset.rec }), (r) => { fire('rec', r); fire('close'); }); }
  };
  let playing = !!S.media; draw();
  const offs = [on('media', () => { if (!!S.media !== playing) { playing = !!S.media; draw(); } }), on('home', draw)];
  return () => { ends.forEach((f) => f()); offs.forEach((f) => f()); S.recAsk = false; };
}
const clipRow = (c) => `<span class="pic ${c.kind}" ${c.thumb ? `style="background-image:url('${c.thumb}')"` : ''}>${c.thumb ? '' : icon(c.kind === 'files' ? 'file' : /^https?:/.test(c.name) ? 'link' : 'letters', 15)}</span><span class="tx"><b>${esc(c.name)}</b><small>${esc([c.app, ago(c.at)].filter(Boolean).join(' · '))}</small></span>`;
const take = (id) => run(api(`/isle/clip/${id}/copy`, 'POST'), () => note({ mood: 'glad', title: 'Скопійовано', sub: 'Встав, де треба: Ctrl+V', ms: 2200 }));
function recent(box) {
  const load = async () => { try { const l = (await api('/quick/clips')).sort((a, b) => b.at - a.at).slice(0, 3); box.innerHTML = `<h4>Недавно скопійоване</h4>${l.map((c) => `<button type="button" class="line" data-c="${c.id}">${clipRow(c)}</button>`).join('') || '<p class="none">Скопіюй щось, і воно з’явиться тут</p>'}`; } catch (e) { box.innerHTML = `<p class="none">${esc(e.message)}</p>`; } };
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) take(+b.dataset.c); }); load();
  return () => {};
}
function volume(box) {
  let who = 'all', wait;
  const own = () => S.media?.app;
  box.innerHTML = `<button type="button" class="round flat" data-v="who"></button><input type="range" min="0" max="100" aria-label="Гучність"><small class="num"></small>`;
  const r = $('input', box), b = $('button', box);
  const show = (v) => { r.value = v; r.style.setProperty('--v', `${v}%`); $('small', box).textContent = v; };
  const face = () => { b.innerHTML = icon(who === 'all' ? 'volume-2' : 'music', 16); b.title = who === 'all' ? (own() ? 'Гучність усього. Натисни, щоб міняти лише плеєр' : 'Гучність усього') : 'Лише плеєр. Натисни, щоб міняти все'; b.setAttribute('aria-label', b.title); };
  const load = async () => { face(); try { show(Math.round((await api(who === 'all' ? '/system/volume' : `/isle/player?app=${encodeURIComponent(own())}`)).level * 100)); } catch (e) { if (who !== 'all') { who = 'all'; oops(e); load(); } else show(0); } };
  r.oninput = () => { show(+r.value); clearTimeout(wait); wait = setTimeout(() => run(who === 'all' ? api('/system/volume', 'PUT', { level: r.value / 100 }) : api('/isle/player', 'PUT', { app: own(), level: r.value / 100 })), 60); };
  b.onclick = (e) => { e.stopPropagation(); if (!own()) return; who = who === 'all' ? 'player' : 'all'; load(); };
  load(); return () => clearTimeout(wait);
}
const pics = new Map();
function dock(box) {
  const draw = () => {
    box.innerHTML = S.apps.slice(0, 10).map((a) => `<button type="button" class="app" data-app="${esc(a.id)}" title="${esc(a.n)}" aria-label="${esc(a.n)}">${icon(a.i || 'app-window', 20)}</button>`).join('') || '<p class="none">Додай програми на Головній у Скайнеті</p>';
    S.apps.slice(0, 10).forEach(async (a) => { // the program's own picture, when Windows has it
      if (!isReal()) return;
      if (!pics.has(a.n)) pics.set(a.n, raw(`/system/app-icon?name=${encodeURIComponent(a.core || a.n)}`).then(async (r) => (r.ok ? URL.createObjectURL(await r.blob()) : '')).catch(() => ''));
      const src = await pics.get(a.n), b = $(`[data-app="${CSS.escape(a.id)}"]`, box); if (src && b) b.innerHTML = `<img src="${src}" alt="">`;
    });
  };
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-app]'); if (b) { tell({ type: 'isle-app', id: b.dataset.app }); b.classList.add('jump'); setTimeout(() => fire('close'), 420); } });
  draw(); return on('apps', draw);
}

/* ---------- copies ---------- */
function clips(box) {
  box.innerHTML = `<div class="bar"><label class="find">${icon('search', 15)}<input placeholder="Знайти серед скопійованого" aria-label="Знайти"></label><button type="button" class="round" data-k="all" title="Стерти все, крім закріпленого" aria-label="Стерти все, крім закріпленого">${icon('trash-2', 16)}</button></div><div class="scroll"></div><p class="foot">Клік копіює знову. Паролі й картки сюди не потрапляють.</p>`;
  const list = $('.scroll', box), f = $('input', box); let wait;
  const load = async () => { try { const l = await api(`/quick/clips?find=${encodeURIComponent(f.value)}`); list.innerHTML = l.map((c) => `<div class="line" role="button" tabindex="0" data-c="${c.id}">${clipRow(c)}<button type="button" class="round flat ${c.pin ? 'on' : ''}" data-k="pin" aria-label="Закріпити" title="Закріпити">${icon('pinit', 14)}</button><button type="button" class="round flat" data-k="del" aria-label="Стерти" title="Стерти">${icon('x', 14)}</button></div>`).join('') || `<p class="none">${f.value ? 'Такого немає' : 'Поки порожньо'}</p>`; } catch (e) { list.innerHTML = `<p class="none">${esc(e.message)}</p>`; } };
  f.oninput = () => { clearTimeout(wait); wait = setTimeout(load, 140); };
  box.onclick = (e) => {
    const k = e.target.closest('[data-k]')?.dataset.k, c = e.target.closest('[data-c]');
    if (k === 'all') run(api('/quick/clips', 'DELETE'), load);
    else if (k === 'pin') run(api(`/quick/clips/${c.dataset.c}`, 'PATCH', { pin: !e.target.closest('button').classList.contains('on') }), load);
    else if (k === 'del') run(api(`/quick/clips/${c.dataset.c}`, 'DELETE'), load);
    else if (c) take(+c.dataset.c);
  };
  box.onkeydown = (e) => { if (e.key === 'Enter' && e.target.dataset?.c) take(+e.target.dataset.c); };
  load(); const t = setInterval(() => { if (!f.value && !list.matches(':hover')) load(); }, 2500);
  return () => { clearInterval(t); clearTimeout(wait); };
}

/* ---------- the shelf ---------- */
const TINT = { pdf: '#e8695b', doc: '#5b8de8', docx: '#5b8de8', xls: '#55a878', xlsx: '#55a878', ppt: '#e88b4f', pptx: '#e88b4f', zip: '#d9b25a', rar: '#d9b25a', mp4: '#9b7be0', mp3: '#e07ba8' };
function shelf(box) {
  let files = []; const links = new Map(), urls = new Map();
  const link = async (f) => { if (!links.has(f.id)) links.set(f.id, raw(`/isle/shelf/${encodeURIComponent(f.id)}`).then((r) => r.blob()).then((b) => { const u = URL.createObjectURL(b); urls.set(f.id, u); return u; })); return links.get(f.id); };
  const draw = () => {
    box.innerHTML = `<div class="bar"><b class="grow">${files.length ? `На полиці: ${files.length}` : 'Полиця'}</b>${files.length ? `<button type="button" class="word main" data-s="copy">${icon('copy', 15)}Скопіювати всі</button><button type="button" class="word" data-s="clear">Очистити</button>` : ''}</div>
      <div class="shelf ${files.length ? '' : 'empty'}">${files.map((f) => { const x = f.name.split('.').pop().toLowerCase(); return `<div class="file" draggable="true" data-f="${esc(f.id)}" title="${esc(f.name)}"><span class="ico" style="--t:${TINT[x] || '#8f96a3'};${f.thumb ? `background-image:url('${f.thumb}')` : ''}">${f.thumb ? '' : esc(x.slice(0, 4))}</span><b>${esc(f.name)}</b><small>${size(f.size)}</small><button type="button" class="x" aria-label="Прибрати">${icon('x', 12, 2.4)}</button></div>`; }).join('') || `${icon('tray', 30, 1.4)}<p>Перетягни сюди файли. Потім забери їх у будь-яку програму.</p>`}</div>`;
    if (isReal()) files.forEach((f) => link(f).catch(() => {})); // ready before a drag begins
  };
  const load = () => run(api('/isle/shelf'), (l) => { files = l || []; draw(); });
  box.onclick = (e) => {
    const b = e.target.closest('button'), f = e.target.closest('[data-f]'); if (!b) return;
    if (b.classList.contains('x')) run(api(`/isle/shelf/${encodeURIComponent(f.dataset.f)}`, 'DELETE'), load);
    else if (b.dataset.s === 'clear') run(api('/isle/shelf/all', 'DELETE'), load);
    else run(api('/isle/shelf/copy', 'POST'), () => note({ mood: 'glad', title: 'Файли в буфері', sub: 'Встав їх у теку чи в чат: Ctrl+V', ms: 2600 }));
  };
  box.ondragstart = (e) => { const f = files.find((x) => x.id === e.target.dataset?.f); if (!f) return; window.__own = true; e.dataTransfer.effectAllowed = 'copy'; const url = urls.get(f.id); if (url) e.dataTransfer.setData('DownloadURL', `application/octet-stream:${f.name}:${url}`); };
  box.ondragend = () => { window.__own = false; };
  const offs = [on('files', async (list) => { for (const f of list) { try { await put(`/isle/shelf?name=${encodeURIComponent(f.name || 'Знімок.png')}`, f); } catch (e) { oops(e); } } load(); }), on('shelf', load)];
  load(); return () => { offs.forEach((f) => f()); links.forEach((p) => p.then((u) => URL.revokeObjectURL(u)).catch(() => {})); };
}

/* ---------- text ---------- */
const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,./`QWERTYUIOP{}ASDFGHJKL:\"ZXCVBNM<>?~", UA = 'йцукенгшщзхїфівапролджєячсмитьбю.\'ЙЦУКЕНГШЩЗХЇФІВАПРОЛДЖЄЯЧСМИТЬБЮ,ʼ';
const LAT = { а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia', "'": '', '’': '' };
const START = { є: 'ye', ї: 'yi', й: 'y', ю: 'yu', я: 'ya' };
/** Ukrainian letters the way a passport writes them. */
export const latin = (t) => t.replace(/зг/g, 'zgh').replace(/Зг/g, 'Zgh').replace(/[а-яіїєґ'’]+/gi, (w) => [...w].map((c, i) => { const l = c.toLowerCase(), r = (i === 0 && START[l]) || LAT[l]; if (r === undefined) return c; return c !== l ? (w.length > 1 && w === w.toUpperCase() ? r.toUpperCase() : r.charAt(0).toUpperCase() + r.slice(1)) : r; }).join(''));
export const layout = (t) => { const ua = (t.match(/[а-яіїєґ]/gi) || []).length > (t.match(/[a-z]/gi) || []).length, [a, b] = ua ? [UA, EN] : [EN, UA]; return [...t].map((c) => { const i = a.indexOf(c); return i < 0 ? c : b[i]; }).join(''); };
const utf = (t) => btoa(String.fromCharCode(...new TextEncoder().encode(t)));
const TEXT = [['Розкладка', layout], ['ВЕЛИКІ', (t) => t.toLocaleUpperCase('uk')], ['малі', (t) => t.toLocaleLowerCase('uk')], ['Кожне Слово', (t) => t.toLocaleLowerCase('uk').replace(/(^|[\s«"(\-–])(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase('uk'))], ['Речення', (t) => t.toLocaleLowerCase('uk').replace(/(^\s*|[.!?…]\s+|\n\s*)(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase('uk'))],
  ['Латиницею', latin], ['Без переносів', (t) => t.replace(/\s*\n\s*/g, ' ').trim()], ['Без зайвих пробілів', (t) => t.replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()], ['Рядки за абеткою', (t) => t.split('\n').sort((a, b) => a.localeCompare(b, 'uk')).join('\n')], ['Без повторів', (t) => [...new Set(t.split('\n'))].join('\n')],
  ['JSON гарно', (t) => JSON.stringify(JSON.parse(t), null, 2)], ['JSON в рядок', (t) => JSON.stringify(JSON.parse(t))], ['У Base64', utf], ['З Base64', (t) => new TextDecoder().decode(Uint8Array.from(atob(t.trim()), (c) => c.charCodeAt(0)))]];
const SMART = [['fix', 'Виправити помилки'], ['shorter', 'Коротше'], ['polite', 'Ввічливіше'], ['translate', 'Перекласти'], ['reply', 'Відповісти']];
function text(box) {
  let page = S.textPage || 'tools', past = [];
  box.innerHTML = `<div class="cols text"><div class="box write"><textarea placeholder="Встав текст сюди" aria-label="Текст" spellcheck="false">${esc(S.draft || '')}</textarea><div class="bar low"><small class="grow cnt"></small><button type="button" class="round flat" data-t="undo" aria-label="Повернути" title="Повернути">${icon('undo-2', 15)}</button><button type="button" class="round flat" data-t="paste" aria-label="Взяти останнє скопійоване" title="Взяти останнє скопійоване">${icon('clipboard', 15)}</button><button type="button" class="round flat" data-t="copy" aria-label="Копіювати" title="Копіювати">${icon('copy', 15)}</button></div></div><div class="col"><div class="seg"><button type="button" data-g="tools">Швидкі</button><button type="button" data-g="smart">${icon('sparkles', 13)}Зі Скайнетом</button></div><div class="grid scroll"></div></div></div>`;
  const a = $('textarea', box), grid = $('.grid', box);
  const words = () => { S.draft = a.value; const w = a.value.trim(); $('.cnt', box).textContent = w ? `Слів ${w.split(/\s+/).length} · знаків ${a.value.length}` : ''; };
  const set = (v) => { past.push(a.value); a.value = v; words(); a.classList.remove('new'); void a.offsetWidth; a.classList.add('new'); };
  const draw = () => { $$('[data-g]', box).forEach((b) => b.setAttribute('aria-selected', b.dataset.g === page)); grid.innerHTML = page === 'tools' ? TEXT.map(([n], i) => `<button type="button" class="word" data-i="${i}">${n}</button>`).join('') : SMART.map(([k, n]) => `<button type="button" class="word wide" data-ai="${k}">${n}</button>`).join('') + '<p class="foot">Текст піде до моделі, яку ти обрав у чаті</p>'; };
  a.oninput = words;
  box.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.g) { page = S.textPage = d.g; draw(); }
    else if (d.i) { if (!a.value) return a.focus(); try { set(TEXT[+d.i][1](a.value)); } catch { oops(new Error(/JSON/.test(TEXT[+d.i][0]) ? 'Це не JSON' : 'Цей текст так не перетворити')); } }
    else if (d.ai) { if (!a.value.trim()) return a.focus(); b.classList.add('shine'); try { set((await api('/isle/text', 'POST', { text: a.value, do: d.ai })).text); } catch (x) { oops(x); } b.classList.remove('shine'); }
    else if (d.t === 'undo') { if (past.length) { a.value = past.pop(); words(); } }
    else if (d.t === 'paste') run(api('/isle/clip/last'), (r) => r?.text && set(r.text));
    else if (d.t === 'copy') run(isReal() ? api('/quick/copy', 'POST', { text: a.value }) : navigator.clipboard.writeText(a.value), () => note({ mood: 'glad', title: 'Скопійовано', ms: 1800 }));
  };
  words(); draw();
}

/* ---------- chat ---------- */
let talk = [], live = null;
function chat(box) {
  box.innerHTML = `<div class="talk scroll"></div><form class="ask"><textarea rows="1" placeholder="Напиши Скайнету" aria-label="Повідомлення">${esc(S.unsent || '')}</textarea><button class="round main" aria-label="Надіслати"></button></form>`;
  const list = $('.talk', box), f = $('form', box), a = $('textarea', box), b = $('button.main', f);
  const draw = () => {
    box.classList.toggle('blank', !talk.length);
    list.innerHTML = talk.map((m, i) => `<div class="msg ${m.role}">${m.role === 'assistant' && !m.text ? `<span class="shine">${esc(m.status || 'Думаю')}</span>` : rich(m.text)}${m.error ? `<em>${esc(m.error)}</em>` : ''}${m.options && i === talk.length - 1 ? `<div class="chips">${m.options.map((o) => `<button type="button" class="chip" data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div>` : ''}</div>`).join('') || `<div class="hello"><b>Чим допомогти?</b><div class="chips">${['Що в мене сьогодні?', 'Знайди файл', 'Увімкни музику'].map((o) => `<button type="button" class="chip" data-o="${o}">${o}</button>`).join('')}</div></div>`;
    if (talk.length) list.insertAdjacentHTML('beforeend', `<div class="bar end"><button type="button" class="word" data-w="full">${icon('maximize-2', 14)}У вікні</button><button type="button" class="word" data-w="new">Новий</button></div>`);
    list.scrollTop = 1e6; b.innerHTML = icon(live ? 'stopf' : 'arrow-up', 17, 2.2); b.setAttribute('aria-label', live ? 'Зупинити' : 'Надіслати');
  };
  const send = async (words_) => {
    const t = words_.trim(); if (!t || live) return;
    talk.push({ role: 'user', text: t }); const m = { role: 'assistant', text: '' }; talk.push(m); live = { abort: new AbortController() }; draw();
    try {
      if (!isReal()) throw new Error('У браузері моделі немає. У додатку відповідь з’явиться тут.');
      if (!S.model) throw new Error('Спершу обери модель: Скайнет, Налаштування, Моделі');
      const past = talk.slice(0, -1).filter((x) => x.text).map((x) => ({ role: x.role, content: x.text }));
      const r = await api('/runs', 'POST', { model: S.model, messages: [...(S.persona ? [{ role: 'system', content: S.persona }] : []), ...past] }); live.id = r.id;
      await stream(`/runs/${r.id}/events`, live.abort.signal, (k, d) => {
        if (k === 'message.delta') m.text += d.text; else if (k === 'message.completed') m.text = d.text;
        else if (k === 'agent.status' || k === 'tool.started') m.status = d.label; else if (k === 'choice') m.options = d.options.slice(0, 6).map(String); else if (k === 'error') m.error = d.message; else return;
        if (!live.draw) live.draw = requestAnimationFrame(() => { if (live) live.draw = 0; fire('talk'); });
      });
      if (!m.text && !m.error) m.text = 'Готово';
    } catch (e) { if (e.name !== 'AbortError') m.error = e.message; else m.text ||= 'Зупинено'; }
    live = null; fire('talk');
  };
  f.onsubmit = (e) => { e.preventDefault(); if (live) { if (live.id) run(api(`/runs/${live.id}/cancel`, 'POST')); live.abort.abort(); return; } const t = a.value; a.value = S.unsent = ''; grow(); send(t); };
  const grow = () => { a.style.height = 'auto'; a.style.height = `${Math.min(110, a.scrollHeight)}px`; };
  a.oninput = () => { S.unsent = a.value; grow(); }; a.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } };
  list.onclick = (e) => { const o = e.target.closest('[data-o]'), w = e.target.closest('[data-w]')?.dataset.w; if (o) send(o.dataset.o); else if (w === 'new') { if (!live) { talk = []; draw(); } } else if (w) { tell({ type: 'isle-chat', messages: talk.filter((x) => x.text).map(({ role, text: t }) => ({ role, text: t })) }); talk = []; fire('close'); } };
  draw(); setTimeout(() => a.focus({ preventScroll: true }), 260);
  return on('talk', draw);
}
/** The few marks that answers use; everything else stays plain text. */
const rich = (t) => esc(t).replace(/```\w*\n?([\s\S]*?)(```|$)/g, '<pre>$1</pre>').replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/^\s*[-*] /gm, '• ').replace(/^#+ (.*)$/gm, '<b>$1</b>');

/* ---------- the day: tasks, a timer, a note ---------- */
function todo(box, most = 99) {
  const draw = () => {
    const l = S.tasks.filter((t) => t.date === today()).sort((a, b) => a.done - b.done || (a.time || '99').localeCompare(b.time || '99'));
    box.innerHTML = `<h4>Сьогодні${l.length ? ` · ${l.filter((t) => t.done).length} з ${l.length}` : ''}</h4>${l.slice(0, most).map((t) => `<div class="line task ${t.done ? 'done' : ''}"><button type="button" class="tick" role="checkbox" aria-checked="${!!t.done}" aria-label="${esc(t.title)}" data-id="${esc(t.id)}">${icon('check', 13, 3)}</button><span class="tx"><b>${esc(t.title)}</b></span>${t.time ? `<small class="num">${esc(t.time)}</small>` : ''}${most > 9 ? `<button type="button" class="round flat" data-del="${esc(t.id)}" aria-label="Стерти">${icon('x', 13)}</button>` : ''}</div>`).join('') || '<p class="none">Вільний день</p>'}`;
  };
  box.addEventListener('click', (e) => { const c = e.target.closest('[data-id]'), d = e.target.closest('[data-del]'); if (c) { const t = S.tasks.find((x) => x.id === c.dataset.id); t.done = !t.done; draw(); tell({ type: 'skynet-task-action', id: t.id, action: 'toggle', done: t.done }); } else if (d) tell({ type: 'skynet-task-action', id: d.dataset.del, action: 'delete' }); });
  draw(); return on('tasks', draw);
}
function day(box) {
  box.innerHTML = `<div class="cols"><div class="col"><div class="box rows scroll" id="dList"></div><form class="bar" id="dAdd"><input placeholder="Нова справа" aria-label="Нова справа" maxlength="120"><input type="time" aria-label="Час"><button class="round main" aria-label="Додати">${icon('plus', 17, 2.2)}</button></form></div>
    <div class="col slim"><div class="box clock" id="dTimer"></div><form class="box jot"><textarea placeholder="Швидка нотатка" aria-label="Швидка нотатка">${esc(S.jot || '')}</textarea><button class="word">У нотатки</button></form></div></div>`;
  const off = [todo($('#dList', box)), on('act', () => timer())];
  $('#dAdd', box).onsubmit = (e) => { e.preventDefault(); const [t, h] = $$('input', e.target); if (!t.value.trim()) return t.focus(); run(api('/tasks', 'POST', { title: t.value.trim(), date: today(), time: h.value || null }), () => { tell({ type: 'skynet-tasks-changed' }); t.value = h.value = ''; }); };
  $('.jot textarea', box).oninput = (e) => { S.jot = e.target.value; };
  $('.jot', box).onsubmit = (e) => { e.preventDefault(); const t = $('textarea', e.target); if (!t.value.trim()) return t.focus(); tell({ type: 'isle-note', text: t.value.trim() }); t.value = S.jot = ''; note({ mood: 'glad', title: 'Збережено в Нотатки', ms: 2000 }); };
  let min = S.min || 5;
  const T = $('#dTimer', box);
  function timer() {
    const a = S.act?.kind === 'timer' ? S.act : null, k = a ? a.left / (a.total || 1) : 1, sig = a ? 'on' : 'off';
    if (T.dataset.s !== sig) { T.dataset.s = sig; T.innerHTML = `<span class="ring big"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="16"/><circle cx="18" cy="18" r="16" pathLength="100"/></svg><b class="num"></b></span><div class="col">${a ? '<button type="button" class="word main" data-a="pause"></button><button type="button" class="word" data-a="stop">Стоп</button>' : '<button type="button" class="word main" data-a="start">Старт</button>'}</div>${a ? '' : `<div class="chips tight">${[5, 10, 15, 25, 45].map((m) => `<button type="button" class="chip" data-m="${m}">${m}</button>`).join('')}</div>`}`; }
    $('.ring', T).style.setProperty('--k', k); $('.num', T).textContent = a ? a.time : `${min}:00`; if (a) $('[data-a=pause]', T).textContent = a.paused ? 'Далі' : 'Пауза'; $$('[data-m]', T).forEach((b) => b.setAttribute('aria-pressed', +b.dataset.m === min));
  }
  T.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.m) { min = S.min = +b.dataset.m; timer(); } else tell({ type: 'isle-timer', do: b.dataset.a, sec: min * 60 }); };
  timer(); return () => off.forEach((f) => f());
}

/* ---------- weather ---------- */
const SKY = { sun: ['#3b7fd4', '#8ec5f2', 'Ясно'], 'cloud-sun': ['#4a80bd', '#a9c9e3', 'Мінлива хмарність'], cloud: ['#5b6b82', '#9aa9bb', 'Хмарно'], 'cloud-fog': ['#6b7480', '#a8b0b8', 'Туман'], 'cloud-rain': ['#35506f', '#6f90ad', 'Дощ'], 'cloud-snow': ['#6d8db0', '#cfe0ee', 'Сніг'], 'cloud-lightning': ['#3a3358', '#74689c', 'Гроза'] };
const SIDES = ['північний', 'північно-східний', 'східний', 'південно-східний', 'південний', 'південно-західний', 'західний', 'північно-західний'];
function wx(box) {
  let page = 'hours';
  const draw = () => {
    const w = S.weather;
    if (!w || w.sample) { box.innerHTML = '<p class="none tallish">Прогноз ще не прийшов. Перевір інтернет.</p>'; return; }
    const s = SKY[w.icon] || SKY.cloud, m = (t) => { const [a, b] = t.split(':'); return +a * 60 + +b; }, now = new Date(), d = w.rise ? clamp((now.getHours() * 60 + now.getMinutes() - m(w.rise)) / (m(w.set) - m(w.rise)), 0, 1) : 0, an = Math.PI * (1 - d);
    const press_ = clamp(((w.press || 750) - 715) / 70, 0, 1), uv = w.uv ?? 0;
    const strip = (page === 'hours' ? w.hours || [] : w.days || []).slice(0, 8).map((h, i) => `<div style="--i:${i}"><small>${esc(h.h || h.d)}</small><i class="${h.i}">${icon(h.i, 19, 2)}</i><b>${h.t}°</b></div>`).join('');
    box.innerHTML = `<div class="wxg"><div class="sky" style="--a:${s[0]};--b:${s[1]}"><span>${icon('house', 13)}${esc(w.city || '')}</span><i class="${w.icon}">${icon(w.icon, 46, 1.6)}</i><b class="deg"><span data-n="${w.t}"></span>°</b><b>${s[2]}</b><small>${w.feels != null ? `Відчувається як ${w.feels}°` : ''}</small>${w.tip ? `<p>${esc(w.tip)}</p>` : ''}</div>
      <div class="box strip">${strip}<div class="seg col"><button type="button" data-g="hours" aria-selected="${page === 'hours'}">Години</button><button type="button" data-g="days" aria-selected="${page === 'days'}">Дні</button></div></div>
      <div class="box wt"><h4>Вітер</h4><div class="two"><svg class="comp" viewBox="0 0 44 44"><circle cx="22" cy="22" r="19"/><g style="--r:${(w.dir || 0) + 180}deg"><path d="M22 7l5 11h-10z"/><path d="M22 17v18"/></g></svg><span><b data-n="${w.wind}" data-d="0"></b> км/год<small>${SIDES[Math.round((w.dir || 0) / 45) % 8]}</small></span></div></div>
      <div class="box wt"><h4>Вологість</h4><b class="mid"><span data-n="${w.hum}"></span>%</b><u class="line_" style="--v:${w.hum}%"></u></div>
      <div class="box wt"><h4>Тиск</h4><div class="two"><svg class="gauge" viewBox="0 0 44 44"><path d="M9 35a18 18 0 1 1 26 0"/><path d="M9 35a18 18 0 1 1 26 0" pathLength="100" style="--k:${press_}"/></svg><span><b data-n="${w.press || 0}"></b><small>мм рт. ст.</small></span></div></div>
      <div class="box wt"><h4>Сонце</h4><svg class="sun" viewBox="0 0 100 40"><path d="M6 36A44 33 0 0 1 94 36"/><path class="lit" d="M6 36A44 33 0 0 1 94 36" pathLength="100" style="--k:${d}"/><circle cx="${50 + 44 * Math.cos(an)}" cy="${36 - 33 * Math.sin(an)}" r="3.600"/></svg><small class="ends"><span>${w.rise || ''}</span><span>${w.set || ''}</span></small></div>
      <div class="box wt"><h4>Опади</h4><b class="mid"><span data-n="${w.rain ?? 0}" data-d="${w.rain % 1 ? 1 : 0}"></span> мм</b><small>за сьогодні</small></div>
      <div class="box wt"><h4>УФ-індекс</h4><b class="mid"><span data-n="${uv}"></span></b><small>${uv < 3 ? 'низький' : uv < 6 ? 'помірний' : uv < 8 ? 'високий' : 'дуже високий'}</small><u class="uv" style="--v:${clamp(uv / 11, 0, 1) * 100}%"></u></div></div>`;
    count(box);
  };
  box.onclick = (e) => { const g = e.target.closest('[data-g]'); if (g) { page = g.dataset.g; draw(); } };
  draw(); return on('weather', draw);
}

/* ---------- the computer ---------- */
let pc = null;
function control(box) {
  let nets = null, picked = '', sure = '', unsure;
  const POWER = [['lock', 'Замкнути', 'lock'], ['sleep', 'Сон', 'moon'], ['restart', 'Перезапуск', 'restart'], ['off', 'Вимкнути', 'power']];
  const card_ = (k, name, i, sub, on_, more) => `<div class="big ${on_ ? 'on' : ''}" ><button type="button" class="hit" data-k="${k}" role="switch" aria-checked="${!!on_}" aria-label="${name}"><i>${icon(i, 19)}</i><b>${name}</b><small>${esc(sub)}</small></button>${more ? `<button type="button" class="round flat more" data-more="${more}" aria-label="${more === 'wifi' ? 'Мережі поруч' : 'Параметри'}">${icon('chevron-right', 15)}</button>` : ''}</div>`;
  const draw = () => {
    if (nets) {
      const typed = $('.nets input', box)?.value || '';
      box.innerHTML = `<div class="bar"><button type="button" class="round" data-k="back" aria-label="Назад">${icon('chevron-left', 17)}</button><b class="grow">Мережі Wi-Fi</b><button type="button" class="round" data-more="wifi" aria-label="Пошукати ще">${icon('refresh-cw', 15)}</button></div><div class="scroll nets">${nets.map((n) => `<div class="line ${picked === n.name ? 'pick' : ''}"><i class="sig" style="--s:${Math.ceil(n.signal / 34)}">${icon('wifi', 17)}</i><span class="tx"><b>${esc(n.name)}</b><small>${n.on ? 'Під’єднано' : n.lock ? 'З паролем' : 'Відкрита'}</small></span>${n.on ? icon('check', 16, 2.4) : `<button type="button" class="word main" data-net="${esc(n.name)}">Під’єднати</button>`}${picked === n.name ? `<form><input type="password" placeholder="Пароль" aria-label="Пароль від ${esc(n.name)}" autocomplete="off"><button class="word main">Увійти</button></form>` : ''}</div>`).join('') || '<p class="none">Шукаю мережі…</p>'}</div>`;
      const f = $('.nets input', box); if (f) { f.value = typed; f.focus(); } return;
    }
    const p = pc || { wifi: {}, bluetooth: {}, vpn: [] }, v = p.vpn?.[0];
    box.innerHTML = `<div class="four">${card_('wifi', 'Wi-Fi', 'wifi', p.wifi?.on ? p.wifi.name || 'Увімкнено' : pc ? 'Вимкнено' : '…', p.wifi?.on, 'wifi')}${card_('bluetooth', 'Bluetooth', 'bluetooth', p.bluetooth?.on ? p.bluetooth.name || 'Увімкнено' : pc ? 'Вимкнено' : '…', p.bluetooth?.on, 'bluetooth')}${card_('dark', 'Темна тема', 'contrast', p.dark ? 'Увімкнено' : 'Вимкнено', p.dark)}${card_('vpn', v?.name || 'VPN', 'shieldo', v ? (v.on ? 'Під’єднано' : 'Вимкнено') : 'Не налаштовано', v?.on, 'vpn')}</div>
      <div class="four">${POWER.map(([k, n, i]) => `<button type="button" class="tile up ${sure === k ? 'sure' : ''}" data-pw="${k}">${icon(i, 18)}<span>${sure === k ? 'Точно?' : n}</span></button>`).join('')}</div>`;
  };
  const load = () => api('/isle/pc').then((r) => { pc = r; draw(); }).catch(oops);
  const join = async (name, password) => { const b = $(`[data-net="${CSS.escape(name)}"]`, box); b?.classList.add('shine'); try { await api('/isle/wifi', 'POST', { name, password }); note({ mood: 'glad', title: 'Під’єднано', sub: name, ms: 2600 }); nets = null; picked = ''; pc = null; load(); } catch (e) { if (e.message === 'password') { picked = name; draw(); } else oops(e); } b?.classList.remove('shine'); };
  box.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.k === 'back') { nets = null; picked = ''; draw(); }
    else if (d.more === 'wifi') { nets ||= []; draw(); run(api('/isle/wifi'), (r) => { if (nets && r) { nets = r.list; draw(); } }); }
    else if (d.more) run(api(`/isle/settings/${d.more}`, 'POST'), () => fire('close'));
    else if (d.net !== undefined) { const n = nets.find((x) => x.name === d.net); if (n.lock && !isReal()) { picked = n.name; draw(); } else join(d.net, ''); }
    else if (d.pw) { if (d.pw !== 'lock' && sure !== d.pw) { sure = d.pw; draw(); clearTimeout(unsure); unsure = setTimeout(() => { sure = ''; draw(); }, 3500); return; } sure = ''; run(api(`/isle/power/${d.pw}`, 'POST')); fire('close'); }
    else if (d.k) { if (d.k === 'vpn' && !pc?.vpn?.length) return run(api('/isle/settings/vpn', 'POST'), () => fire('close')); const was = d.k === 'dark' ? pc?.dark : d.k === 'vpn' ? pc.vpn[0].on : pc?.[d.k]?.on; b.parentElement.classList.toggle('on', !was); b.parentElement.classList.add('wait'); run(api(`/isle/pc/${d.k}`, 'POST', { on: !was, name: d.k === 'vpn' ? pc.vpn[0].name : '' }), (r) => { pc = r; }).then(draw); }
  };
  box.onsubmit = (e) => { e.preventDefault(); const p = $('input', e.target).value; if (p) join(picked, p); };
  draw(); load(); return () => clearTimeout(unsure);
}

/* ---------- what has happened ---------- */
function events(box) {
  const IC = { message: 'message-square', done: 'check', alert: 'triangle-alert', reminder: 'bell' };
  const draw = () => { box.innerHTML = `<div class="scroll rows">${S.events.map((n) => `<div class="line"><span class="pic">${icon(IC[n.kind] || 'bell', 15)}</span><span class="tx"><b>${esc(n.title)}</b><small>${esc(n.text)}</small></span><small class="num">${ago(n.at)}</small></div>`).join('') || '<p class="none tallish">Нових подій немає</p>'}</div>`; };
  draw(); return on('events', draw);
}

export const TABS = {
  home: { name: 'Головна', icon: 'house', w: 660, mount: home }, clips: { name: 'Буфер', icon: 'clipboard', w: 620, mount: clips }, shelf: { name: 'Полиця', icon: 'tray', w: 620, mount: shelf }, text: { name: 'Текст', icon: 'letters', w: 660, mount: text },
  chat: { name: 'Чат', icon: 'message-square', w: 560, mount: chat }, day: { name: 'День', icon: 'list-checks', w: 640, mount: day }, weather: { name: 'Погода', icon: 'cloud-sun', w: 680, mount: wx }, control: { name: 'Керування', icon: 'sliders-horizontal', w: 640, mount: control }, events: { name: 'Події', icon: 'bell', w: 580, mount: events },
};
