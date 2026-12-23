// The settings you move with your hands: folders (may / may not), what the agent does by itself, and the keys.
import { $, $$, icon, esc, toast, store, calm, on } from '../core/lib.js';
import { choose } from '../core/page.js';
import { host, api } from '../core/host.js';

/* ---------- dragging a thing into a zone (a short tap stays a tap) ---------- */
function drag(root, { drop, tap }) {
  root.onpointerdown = (e) => {
    const item = e.target.closest('[data-item]');
    if (!item || e.button > 0) return;
    const x0 = e.clientX, y0 = e.clientY, r = item.getBoundingClientRect();
    let ghost = null, zone = null;
    const move = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!ghost) {
        if (Math.hypot(dx, dy) < 7) return;
        ghost = item.cloneNode(true); ghost.classList.add('ghost');
        const z = +getComputedStyle(document.documentElement).zoom || 1;
        Object.assign(ghost.style, { left: `${r.left / z}px`, top: `${r.top / z}px`, width: `${r.width / z}px` });
        document.body.append(ghost); item.classList.add('lifted');
      }
      ghost.style.translate = `${dx}px ${dy}px`; ghost.style.rotate = `${Math.max(-8, Math.min(8, dx / 30))}deg`;
      const next = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-zone]');
      if (next !== zone) { zone?.classList.remove('over'); zone = next; zone?.classList.add('over'); }
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel);
      if (!ghost) return;
      ghost.remove(); item.classList.remove('lifted'); zone?.classList.remove('over');
      root.dataset.dragged = 1; setTimeout(() => delete root.dataset.dragged, 60);
      if (zone && root.contains(zone)) drop(item.dataset.item, zone.dataset.zone);
    };
    const cancel = () => { zone = null; up(); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel);
  };
  root.onclick = (e) => {
    const item = e.target.closest('[data-item]');
    if (item && !root.dataset.dragged) { e.stopPropagation(); tap(item.dataset.item); }
  };
}
const land = (el) => !calm() && el?.animate([{ scale: .6, opacity: 0 }, { scale: 1.08 }, { scale: 1, opacity: 1 }], { duration: 480, easing: 'cubic-bezier(.2,.8,.2,1)' });

/* ---------- folders ---------- */
const NAMES = { Desktop: 'Робочий стіл', Documents: 'Документи', Downloads: 'Завантаження', Pictures: 'Фото', Music: 'Музика', Videos: 'Відео' };
const short = (p) => { const n = p.split(/[\\/]/).filter(Boolean).pop() || p; return NAMES[n] || n; };
const FOLDER = '<svg viewBox="0 0 132 104" aria-hidden="true"><path class="back" d="M0 16A14 14 0 0 1 14 2H46L62 18H118A14 14 0 0 1 132 32V88A14 14 0 0 1 118 102H14A14 14 0 0 1 0 88Z"/><path class="front" d="M0 40A12 12 0 0 1 12 28H120A12 12 0 0 1 132 40V88A14 14 0 0 1 118 102H14A14 14 0 0 1 0 88Z"/></svg>';
const sample = { mode: 'all', allowed: [], blocked: ['C:\\Users\\ти\\Особисте'], terminal: false, common: ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos'].map((n) => `C:\\Users\\ти\\${n}`) };

export async function folderBoard(box, { pickFolder, changed }) {
  let a;
  const load = async () => { a = host.real ? await api('/agent/access') : sample; };
  async function save(next) {
    if (host.real) a = await api('/agent/access', 'PUT', { mode: next.mode, allowed: next.allowed, blocked: next.blocked, terminal: next.terminal });
    else Object.assign(sample, next);
    await load(); draw(); changed?.();
  }
  const may = (p) => !a.blocked.includes(p) && (a.mode === 'all' || a.allowed.includes(p));
  const all = () => [...new Set([...(a.common || []), ...a.allowed, ...a.blocked])];
  const card = (p) => `<button type="button" class="fold ${may(p) ? 'yes' : 'no'}" data-item="${esc(p)}" title="${esc(p)}">${FOLDER}<b>${esc(short(p))}</b><small>${may(p) ? 'відкрита' : a.blocked.includes(p) ? 'закрита тобою' : 'не дозволена'}</small></button>`;
  function draw() {
    const list = all();
    box.innerHTML = `<div class="board two">
      <div class="zone yes" data-zone="yes"><h4>${icon('lock-open', 18)}Можна</h4><div class="folds">${list.filter(may).map(card).join('')}<button type="button" class="fold add" data-add="yes">${icon('plus', 30)}<b>Тека</b></button></div></div>
      <div class="zone no" data-zone="no"><h4>${icon('lock', 18)}Не можна</h4><div class="folds">${list.filter((p) => !may(p)).map(card).join('')}<button type="button" class="fold add" data-add="no">${icon('plus', 30)}<b>Тека</b></button></div></div></div>
      <p class="muted">${icon('shield', 15)} Перетягни теку або торкнись її. Ключі акаунта Скайнета агент не відкриє ніколи.${host.real ? '' : ' Це приклад, справжні теки буде видно в додатку.'}</p>`;
    $$('[data-add]', box).forEach((b) => { b.onclick = () => (host.real ? pickFolder((path) => put(path, b.dataset.add)) : toast('Теку можна вибрати в додатку на ноутбуці')); });
  }
  async function put(p, side) {
    const next = { ...a, allowed: a.allowed.filter((x) => x !== p), blocked: a.blocked.filter((x) => x !== p) };
    if (side === 'no') next.blocked.push(p);
    else if (a.mode === 'only' || !(a.common || []).includes(p)) next.allowed.push(p);
    try { await save(next); land($(`[data-item="${CSS.escape(p)}"]`, box)); toast(side === 'no' ? `${short(p)}: більше не заходжу` : `${short(p)}: тепер можу`); } catch (e) { toast(e.message); }
  }
  drag(box, { drop: (p, side) => { if (may(p) !== (side === 'yes')) put(p, side); }, tap: (p) => put(p, may(p) ? 'no' : 'yes') });
  await load(); draw();
}

/* ---------- what the agent does by itself, what it asks about, what it never does ---------- */
const TOOL = {
  read_file: 'Читати файли', write_file: 'Писати у файли', run_command: 'Команди в терміналі', remember: 'Запам’ятовувати', forget: 'Забувати', list_reminders: 'Дивитись нагадування', cancel_reminder: 'Скасовувати нагадування',
  find_files: 'Шукати документи', set_volume: 'Міняти гучність', open_url: 'Відкривати посилання', weather: 'Погода', currency_rate: 'Курс валют', web_search: 'Пошук в інтернеті', fetch_page: 'Читати сайти', browser_open: 'Відкривати сайт у своєму браузері',
  browser_click: 'Натискати на сайтах', browser_type: 'Вводити текст на сайтах', app_control: 'Керувати Скайнетом', app_settings: 'Міняти налаштування', app_mode: 'Вмикати режими', day_plan: 'План дня', briefing: 'Брифінг', set_reminder: 'Ставити нагадування', note: 'Нотатки',
  capabilities: 'Розповідати, що вміє', google: 'Відкривати Google', save_protocol: 'Створювати сценарії', list_protocols: 'Дивитись сценарії', memory_search: 'Шукати в пам’яті', memory_read: 'Читати пам’ять', memory_write: 'Писати в пам’ять', memory_list: 'Список пам’яті',
  browser_read: 'Читати свій браузер', browser_key: 'Клавіші в браузері', video_seek: 'Перемотувати відео', video_fullscreen: 'Відео на весь екран', exit_fullscreen: 'Вийти з повного екрана', list_folder: 'Дивитись теки', open_path: 'Відкривати файли', file_info: 'Дані про файл',
  make_folder: 'Створювати теки', copy_path: 'Копіювати файли', move_path: 'Переміщати файли', delete_path: 'Видаляти файли', zip_files: 'Пакувати в архів', unzip_file: 'Розпаковувати', disk_space: 'Місце на дисках', largest_files: 'Шукати великі файли', download_file: 'Завантажувати з інтернету',
  wait_for_user: 'Чекати на тебе', find_places: 'Місця на картах', find_leads: 'Шукати клієнтів', play_film: 'Вмикати фільми', play_soundcloud: 'Музика SoundCloud', play_youtube: 'Відео YouTube', open_app: 'Відкривати програми', close_app: 'Закривати програми', media_key: 'Пауза й далі',
  list_windows: 'Бачити вікна', window: 'Рухати вікна', type_text: 'Друкувати у вікна', press_keys: 'Натискати клавіші', message_draft: 'Чернетки повідомлень', message_send: 'Надсилати повідомлення', message_batch: 'Розсилка повідомлень', check_messages: 'Читати месенджери', music: 'Музика фоном',
  make_presentation: 'Презентації', make_spreadsheet: 'Таблиці', make_document: 'Документи', edit_spreadsheet: 'Змінювати таблиці', plan: 'Складати план задачі', ui_elements: 'Бачити кнопки вікна', screenshot: 'Знімок екрана', click_element: 'Клікати по кнопках', show_on_screen: 'Показувати на екрані',
  recall_place: 'Пригадати, де бачив', click_sequence: 'Кілька кліків підряд', click: 'Клікати мишкою', hover: 'Наводити мишку', drag: 'Перетягувати мишкою', scroll: 'Прокручувати', type_here: 'Друкувати в поле', wait: 'Чекати', system_info: 'Стан ПК', processes: 'Що навантажує ПК',
  kill_process: 'Завершувати завислі', power: 'Сон і вимкнення', network_info: 'Інтернет', clipboard: 'Буфер обміну', notify: 'Сповіщення', calculate: 'Рахувати', set_brightness: 'Яскравість', audio_devices: 'Пристрої звуку', lock_pc: 'Блокувати ПК', open_settings: 'Налаштування Windows', save_screenshot: 'Зберігати знімки', watch_video: 'Дивитись відео', listen: 'Слухати комп’ютер', summarize_media: 'Підсумки відео й записів', recall_recording: 'Шукати в записах', more_tools: 'Додаткові набори',
};
const COLS = [['allow', 'Робить сам', 'check'], ['ask_user', 'Спершу питає', 'shield'], ['deny', 'Не можна', 'lock']];
let demoTools = null;
const demo = () => (demoTools ||= Object.keys(TOOL).map((name) => ({ name, chat: true, rule: /delete|send|batch|power/.test(name) ? 'ask_user' : /write|move|copy|click|type|press|kill|download/.test(name) ? 'ask_user' : 'allow', always_confirm: /delete|send|batch|power/.test(name), description: '' })));

export async function toolBoard(box) {
  let tools = [], q = '';
  const load = async () => {
    if (!host.real) { tools = demo(); return; }
    const all = (await api('/agent/tools')).tools, chat = all.filter((t) => t.chat);
    tools = chat.length ? chat : all;
  };
  const name = (t) => TOOL[t.name] || t.name.replace(/_/g, ' ');
  const chip = (t) => `<button type="button" class="tool ${t.always_confirm ? 'keep' : ''}" data-item="${esc(t.name)}" title="${esc(t.description || name(t))}">${esc(name(t))}${t.always_confirm ? icon('shield', 13) : ''}</button>`;
  function draw() {
    const shown = tools.filter((t) => !q || `${name(t)} ${t.name} ${t.description}`.toLowerCase().includes(q)).sort((a, b) => name(a).localeCompare(name(b), 'uk'));
    for (const [k] of COLS) {
      const mine = shown.filter((t) => t.rule === k);
      $(`[data-zone="${k}"] .tools`, box).innerHTML = mine.map(chip).join('') || '<p class="muted">Порожньо</p>';
      $(`[data-zone="${k}"] h4 small`, box).textContent = mine.length;
    }
  }
  async function put(n, rule) {
    const t = tools.find((x) => x.name === n);
    if (!t || (t.rule === rule && rule)) return;
    if (t.always_confirm && rule === 'allow') return toast('Видалення, надсилання й вимкнення питаються завжди');
    try {
      if (host.real) { await api(`/agent/tools/${encodeURIComponent(n)}/rule`, 'PUT', { decision: rule }); await load(); }
      else t.rule = rule || 'ask_user';
      draw(); land($(`[data-item="${CSS.escape(n)}"]`, box));
    } catch (e) { toast(e.message); }
  }
  await load();
  box.innerHTML = `<input class="field" type="search" placeholder="Знайти дію" aria-label="Знайти дію"><div class="board three">${COLS.map(([k, n, i]) => `<div class="zone ${k}" data-zone="${k}"><h4>${icon(i, 17)}${n}<small></small></h4><div class="tools"></div></div>`).join('')}</div>
    <p class="muted">Перетягни дію в іншу колонку або торкнись її.${host.real ? '' : ' Це приклад, у додатку зміни діють одразу.'}</p>`;
  $('input', box).oninput = (e) => { e.stopPropagation(); q = e.target.value.toLowerCase().trim(); draw(); };
  drag(box, { drop: put, tap: (n) => { const t = tools.find((x) => x.name === n); choose(name(t), [...COLS.map(([k, l, i]) => ({ id: k, name: l, icon: i, note: t.rule === k ? 'зараз' : '' })), { id: 'reset', name: 'Як було спочатку', icon: 'rotate-ccw' }], (k) => put(n, k === 'reset' ? null : k)); } });
  draw();
}

/* ---------- keys: hold Ctrl, Alt or Win and the keyboard says what it does ---------- */
const ROWS = [['Esc', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='], ['Tab', 'Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', '[', ']'], ['Caps', 'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', ';', "'", 'Enter'], ['Shift', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', ',', '.', '/']];
const SETS = {
  SkyNet: { Ctrl: { K: 'Пошук усюди', B: 'Бокова панель', 1: 'Головна', 2: 'Другий розділ', 3: 'Третій розділ', 4: 'Четвертий', 5: 'П’ятий', ',': 'Налаштування', Enter: 'Надіслати в чаті' }, 'Ctrl+Alt': { S: 'Зупинити агента' } },
  Windows: { Win: { D: 'Робочий стіл', E: 'Провідник', L: 'Заблокувати', I: 'Параметри', V: 'Історія буфера', S: 'Пошук', R: 'Виконати', X: 'Швидке меню', Tab: 'Усі вікна', '.': 'Емодзі' }, Alt: { Tab: 'Інше вікно', Esc: 'Наступне вікно', Enter: 'Властивості' }, Ctrl: { C: 'Копіювати', V: 'Вставити', X: 'Вирізати', Z: 'Скасувати', Y: 'Повернути', A: 'Виділити все', S: 'Зберегти', F: 'Знайти', P: 'Друк' } },
  Браузер: { Ctrl: { T: 'Нова вкладка', W: 'Закрити вкладку', R: 'Оновити', L: 'Адреса', D: 'У закладки', F: 'Знайти', H: 'Історія', J: 'Завантаження', N: 'Нове вікно', Tab: 'Наступна вкладка', 1: 'Перша вкладка', 9: 'Остання', '-': 'Менше', '=': 'Більше', 0: 'Звичний розмір' }, Alt: { D: 'Адреса' } },
};

export function keyBoard(box, { flows = [] } = {}) {
  let set = 'SkyNet', mod = 'Ctrl';
  const mine = {}; // scenarios the person gave keys to
  for (const s of flows) for (const k of s.nodes?.flatMap((n) => (n.type === 'start' ? n.hotkeys || [] : [])) || s.hotkeys || []) {
    const parts = String(k).split('+').map((x) => x.trim()), key = parts.pop(), m = parts.join('+').replace(/\b\w/g, (c) => c.toUpperCase()) || 'Ctrl';
    (mine[m] ||= {})[key.length === 1 ? key.toUpperCase() : key] = s.name;
  }
  const sets = { ...SETS, ...(Object.keys(mine).length ? { Сценарії: mine } : {}) };
  // what the person gave to keys above (quick-set.js), the same every other set
  const off = on('binds', (list) => {
    if (!box.isConnected) return off();
    const sky = sets.SkyNet = { ...SETS.SkyNet, 'Ctrl+Alt': { ...SETS.SkyNet['Ctrl+Alt'] } };
    for (const b of list) {
      if (b.on.startsWith('mouse:')) continue;
      const parts = b.on.split('+').map((x) => x[0].toUpperCase() + x.slice(1)), key = parts.pop(), m = parts.join('+');
      if (m) (sky[m] = { ...sky[m] })[key] = b.name;
    }
    draw();
  });
  function draw() {
    const mods = Object.keys(sets[set]);
    if (!mods.includes(mod)) mod = mods[0];
    const map = sets[set][mod];
    box.innerHTML = `<div class="kb-top"><div class="seg" data-k="set">${Object.keys(sets).map((n) => `<button type="button" data-set="${esc(n)}" aria-pressed="${n === set}">${esc(n)}</button>`).join('')}</div><div class="seg" data-k="mod">${mods.map((m) => `<button type="button" data-mod="${esc(m)}" aria-pressed="${m === mod}">${esc(m)}</button>`).join('')}</div></div>
      <div class="kb" aria-label="Клавіатура">${ROWS.map((r) => `<div>${r.map((k) => (map[k] ? `<button type="button" class="key on" data-key="${esc(k)}"><b>${esc(k)}</b><small>${esc(map[k])}</small></button>` : `<span class="key" data-key="${esc(k)}"><b>${esc(k)}</b></span>`)).join('')}</div>`).join('')}</div>
      <p class="kb-say" aria-live="polite">Затисни ${esc(mod)} на клавіатурі або торкнись підсвіченої клавіші</p>`;
  }
  box.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.set) { set = b.dataset.set; draw(); }
    else if (b.dataset.mod) { mod = b.dataset.mod; draw(); }
    else if (b.dataset.key) $('.kb-say', box).textContent = `${mod} + ${b.dataset.key}: ${sets[set][mod][b.dataset.key]}`;
  };
  const MOD = { Control: 'Ctrl', Alt: 'Alt', Meta: 'Win' };
  const press = (e) => {
    if (!box.isConnected) return removeEventListener('keydown', press);
    if (MOD[e.key] && MOD[e.key] !== mod && sets[set][MOD[e.key]]) { mod = MOD[e.key]; draw(); return; }
    const k = e.code.replace(/^(Key|Digit)/, '');
    $(`.key[data-key="${CSS.escape(k)}"]`, box)?.animate([{ translate: '0 0', filter: 'brightness(2)' }, { translate: '0 3px', filter: 'brightness(1.8)' }, { translate: '0 0', filter: 'none' }], { duration: 300 });
  };
  addEventListener('keydown', press);
  draw();
}
