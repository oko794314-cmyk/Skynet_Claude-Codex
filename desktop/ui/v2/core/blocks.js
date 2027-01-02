// Plain names for the blocks of a scenario. The core speaks in tool names («read_file»);
// here each one says what it does the way a person would.
const T = (line) => line.split(';').map((x) => x.split(':'));
const TOOLS = Object.fromEntries(T(
  'open_app:Відкрити програму;find_app:Знайти програму;close_program:Закрити програму;list_programs:Які програми запущені;list_windows:Які вікна відкриті;focus_window:Перемкнутись на вікно;window_action:Згорнути чи розгорнути вікно;open_url:Відкрити сайт;'
  + 'set_volume:Гучність;media_control:Музика: пауза, далі;system_status:Стан комп’ютера;clipboard_read:Взяти з буфера;clipboard_write:Покласти в буфер;biggest_folders:Що займає місце;clean_temp_files:Почистити тимчасові файли;run_command:Команда в терміналі;'
  + 'add_reminder:Нагадати;list_reminders:Мої нагадування;cancel_reminder:Скасувати нагадування;event_add:Записати подію;events_list:Мої події;event_respond:Відповісти на подію;'
  + 'note_write:Нова нотатка;note_append:Дописати в нотатку;note_read:Прочитати нотатку;notes_list:Мої нотатки;'
  + 'web_search:Пошукати в інтернеті;ask_perplexity:Спитати Perplexity;fetch_page:Прочитати сторінку;weather:Погода;currency_rate:Курс валют;'
  + 'open_file:Відкрити документ;find_files:Знайти документ;read_file:Прочитати файл;write_file:Записати файл;list_dir:Що в теці;search_files:Шукати файли;office_read:Прочитати Word чи Excel;word_create:Створити документ Word;excel_write:Записати в Excel;powerpoint_create:Створити презентацію;'
  + 'find_video:Знайти відео;find_scene:Знайти сцену за словами;find_scene_visually:Знайти сцену за картинкою;transcribe_video:Відео в текст;play_video_at:Увімкнути відео з моменту;'
  + 'remember:Запам’ятати про мене;recall:Згадати;forget:Забути факт;my_sites:Мої улюблені сайти;site_save:Запам’ятати сайт;site_forget:Прибрати сайт;memory_view:Що пам’ятає Скайнет;clear_context:Почати чистий чат;delete_history:Видалити історію;delete_all_facts:Стерти всю пам’ять;delete_action_log:Стерти журнал дій;'
  + 'browser_open:Відкрити в браузері Скайнета;browser_look:Роздивитись сторінку;browser_click:Натиснути на сторінці;browser_type:Ввести текст на сторінці;browser_select:Вибрати зі списку;browser_scroll:Прокрутити сторінку;browser_back:Назад;browser_screenshot:Знімок сторінки;browser_form_summary:Перевірити форму;browser_video:Керувати відео на сторінці;browser_wait_for_user:Почекати, поки я сам;'
  + 'screenshot:Знімок екрана;click:Клацнути мишкою;type_text:Надрукувати текст;press_keys:Натиснути клавіші;scroll:Прокрутити;'
  + 'settings_list:Налаштування Скайнета;where_is_setting:Де це налаштувати;list_voices:Які є голоси;settings_set:Змінити налаштування;'
  + 'plugins_list:Мої плагіни;plugin_install:Встановити плагін;plugin_create:Створити плагін;mcp_search:Знайти MCP-сервер;mcp_add:Під’єднати MCP-сервер;app_skill:Інструкція плагіна;'
  + 'shutdown_routine:Вимикати ПК, якщо не відповім;cancel_shutdown:Скасувати вимкнення;queue_claude_task:Завдання для Claude Code;list_jobs:Черга завдань;job_result:Результат завдання;cancel_job:Скасувати завдання;protocols_list:Мої протоколи;protocol_create:Створити протокол;'
  + 'workshop_draft:Чернетка інструмента;workshop_test:Перевірити інструмент;workshop_activate:Увімкнути інструмент;workshop_disable:Вимкнути інструмент;workshop_rollback:Повернути попередній;workshop_list:Мої інструменти'));
const FIELDS = Object.fromEntries(T(
  'query:Що шукати;url:Адреса сайту;path:Файл або тека;text:Текст;title:Назва;content:Що записати;name:Назва;value:Значення;percent:Гучність, %;volume:Гучність;action:Що зробити;when:Коли;time:Час;repeat:Повторювати;place:Місто;days:Скільки днів;command:Команда;question:Запитання;message:Повідомлення;folder:Тека;fact:Факт;kind:Вид;site:Сайт;app:Програма;force:Закрити силою;task:Завдання;note:Нотатка;limit:Скільки показати;codes:Валюти;id:Номер;ref:Номер на сторінці;keys:Клавіші;sheet:Аркуш;cells:Клітинки;slides:Слайди;append:Дописати в кінець;recursive:З усіма підтеками;filter:Відбір;pattern:Маска;direction:Куди;option:Пункт'));
const ICON = Object.fromEntries(T('open_app:app-window;find_app:search;close_program:x;list_programs:app-window;list_windows:app-window;focus_window:app-window;window_action:maximize;open_url:globe;set_volume:volume-2;media_control:music;system_status:cpu;clipboard_read:clipboard;clipboard_write:clipboard;biggest_folders:database;clean_temp_files:trash-2;run_command:terminal;'
  + 'add_reminder:bell;list_reminders:bell;cancel_reminder:bell-off;event_add:calendar;events_list:calendar;note_write:notebook-text;note_append:notebook-text;note_read:notebook-text;notes_list:notebook-text;web_search:search;ask_perplexity:search;fetch_page:globe;weather:cloud-sun;currency_rate:database;'
  + 'open_file:folder;find_files:search;read_file:folder;write_file:pencil;list_dir:folder;search_files:search;office_read:folder;word_create:type;excel_write:database;powerpoint_create:image;find_video:film;find_scene:film;find_scene_visually:film;transcribe_video:captions;play_video_at:play;'
  + 'remember:brain;recall:brain;forget:brain;my_sites:globe;memory_view:brain;clear_context:rotate-ccw;browser_open:globe;browser_click:mouse;browser_type:keyboard;browser_video:film;screenshot:image;click:mouse;type_text:keyboard;press_keys:keyboard;settings_list:settings;settings_set:settings;plugin_install:plug;mcp_add:plug;shutdown_routine:power;cancel_shutdown:power'));
const BY = { windows: 'pc', system: 'pc', media: 'pc', app: 'pc', apps: 'pc', builtin: 'pro', desktop: 'pc', tasks: 'day', web: 'web', info: 'web', browser: 'web', files: 'files', video: 'files', flow: 'logic', time: 'pro', memory: 'memory', plugins: 'sky', settings: 'sky', protocols: 'sky', plans: 'sky', workshop: 'pro', vars: 'pro', text: 'pro', data: 'pro', net: 'web' };
const GROUP_ICON = { pc: 'monitor', day: 'bell', web: 'globe', files: 'folder', memory: 'brain', sky: 'sparkles', pro: 'wrench', logic: 'split' };
const ADVANCED = new Set(['switch', 'foreach', 'while', 'break', 'continue', 'try', 'parallel', 'merge', 'set_var', 'http_request', 'log', 'tool:run_command']);

const HINTS = {
  'tool:open_app': 'Запускає будь-яку програму з комп’ютера', 'act:app': 'Запускає програму з Головної', 'tool:open_url': 'Відкриває посилання у браузері', 'act:url': 'Відкриває посилання у браузері', 'tool:set_volume': 'Ставить гучність від 0 до 100', 'act:volume': 'Ставить гучність від 0 до 100',
  'tool:media_control': 'Зупиняє чи перемикає музику', 'act:music': 'Вмикає, зупиняє, перемикає', 'tool:close_program': 'Закриває програму за назвою', 'tool:add_reminder': 'Нагадає у вказаний час', 'act:timer': 'Рахує хвилини й дзвонить', 'tool:note_append': 'Додає рядок у твою нотатку', 'tool:weather': 'Скаже погоду в місті',
  'act:warmth': 'Менше синього на екрані', 'act:speak': 'Скайнет скаже це вголос', 'act:scene': 'Міняє фон Скайнета', wait: 'Чекає кілька секунд перед наступним кроком', confirm: 'Зупиниться і спитає тебе', notify: 'Покаже повідомлення', if: 'Далі йде «Так» або «Ні»', loop: 'Робить те саме кілька разів', result: 'Що показати наприкінці', start: 'Звідси все починається', hotkey: 'Запуск своїми клавішами', comment: 'Підпис для себе, нічого не робить',
};

export function plain(c) {
  const tool = c.type.startsWith('tool:') && c.type.slice(5);
  const label = (tool && TOOLS[tool]) || (c.type === 'hotkey' ? 'Запуск клавішами' : c.label);
  const cat = String(c.category || 'sky').replace('tool:', '');
  const group = ADVANCED.has(c.type) ? 'pro' : BY[cat] || 'sky';
  return { ...c, label, group, raw: c.label, icon: (tool && (ICON[tool] || GROUP_ICON[group])) || c.icon };
}
export const field = (key, label) => (label && label !== key && /[а-яіїєґ]/i.test(label) && label.length < 40 ? label : FIELDS[key] || label || key);

/* ---------- the blocks a person picks from ---------- */
// One line of this table is one block. `types`: how it is stored, the first one this core knows is used (the others are
// the same action under an older name, so a block never stands in the list twice). `set`: values that make this very
// block out of a tool that can do several things. Everything the core has besides is for the agent and stays hidden.
const ring = (key, label, def, min, max, unit, step = 1) => ({ key, label, kind: 'ring', default: def, min, max, unit, step });
const text = (key, label, def = '', hint = '', kind = 'text') => ({ key, label, kind, default: def, hint });
const area = (key, label, def = '', hint = '') => text(key, label, def, hint, 'textarea');
const pick = (key, label, def, options) => ({ key, label, kind: 'pick', default: def, options });
const flag = (key, label, def = false) => ({ key, label, kind: 'bool', default: def });
const app = (key, label = 'Яка програма', def = '') => text(key, label, def, 'Напр. Discord', 'app');
const OPS = [['==', 'дорівнює'], ['!=', 'не дорівнює'], ['>', 'більше'], ['<', 'менше'], ['містить', 'містить'], ['порожньо', 'порожнє'], ['не порожньо', 'не порожнє']];
const LANGS = ['українська', 'англійська', 'польська', 'німецька', 'без перекладу'];
export const DAYS = [['понеділок', 'пн'], ['вівторок', 'вт'], ['середа', 'ср'], ['четвер', 'чт'], ['пʼятниця', 'пт'], ['субота', 'сб'], ['неділя', 'нд']];

const B = (id, group, types, label, icon, hint, params = [], more = {}) => ({ id, group, types: [types].flat(), label, icon, hint, params, art: 'spark', words: '', ...more });
export const BLOCKS = [
  // programs and windows
  B('app', 'apps', ['tool:open_app', 'act:app'], 'Відкрити програму', 'app-window', 'Запускає програму або гру', [app('query')], { art: 'window', alias: { 'act:app': { query: 'value' } }, words: 'запустити гра steam', top: 1 }),
  B('close', 'apps', 'tool:close_program', 'Закрити програму', 'x', 'Закриває її, наче ти натиснув хрестик', [app('name')], { art: 'close', words: 'вийти вимкнути', top: 1 }),
  B('focus', 'apps', 'tool:window', 'Перейти до вікна', 'app-window', 'Виносить відкрите вікно наперед', [app('name')], { set: { action: 'focus' }, art: 'front', words: 'перемкнути' }),
  B('maxwin', 'apps', 'tool:window', 'Розгорнути вікно', 'maximize', 'На весь екран', [app('name')], { set: { action: 'maximize' }, art: 'grow', words: 'збільшити' }),
  B('minwin', 'apps', 'tool:window', 'Згорнути вікно', 'minimize', 'Ховає вікно на панель задач', [app('name')], { set: { action: 'minimize' }, art: 'shrink', words: 'сховати' }),
  B('desktop', 'apps', 'tool:window', 'Прибрати всі вікна', 'monitor', 'Згортає все й показує робочий стіл', [text('name', 'Які лишити (через кому)', '', 'Можна нічого не писати')], { set: { action: 'minimize_all' }, art: 'shrink', words: 'згорнути стіл показати' }),
  B('backwin', 'apps', 'tool:window', 'Повернути всі вікна', 'layers', 'Розгортає те, що було згорнуто', [], { set: { action: 'restore_all' }, art: 'grow' }),
  B('waitwin', 'apps', 'tool:wait', 'Чекати на вікно', 'hourglass', 'Іде далі, щойно програма відкрилась', [app('window'), ring('seconds', 'Чекати не довше', 20, 1, 60, 'с')], { art: 'wait', words: 'дочекатись завантаження' }),
  B('kill', 'apps', 'tool:kill_process', 'Закрити завислу', 'triangle-alert', 'Завершує програму силою', [app('name')], { art: 'close', asks: true, words: 'зависла примусово' }),
  // sound and music
  B('volume', 'sound', ['tool:set_volume', 'act:volume'], 'Гучність', 'volume-2', 'Крути кільце навколо блока', [ring('percent', 'Гучність', 35, 0, 100, '%')], { art: 'volume', alias: { 'act:volume': { percent: 'value' } }, words: 'звук тихіше гучніше', top: 1 }),
  B('mute', 'sound', 'tool:media_key', 'Вимкнути звук', 'volume-x', 'Ще раз цей блок поверне звук', [], { set: { action: 'mute' }, art: 'mute', words: 'тиша без звуку' }),
  B('step', 'sound', 'tool:media_control', 'Трохи гучніше чи тихіше', 'volume-1', 'Міняє гучність на кілька кроків', [pick('action', 'Куди', 'volume_up', [['volume_up', 'Гучніше'], ['volume_down', 'Тихіше']]), ring('steps', 'Кроків', 5, 1, 20, '')], { art: 'volume' }),
  B('play', 'sound', ['tool:music', 'act:music'], 'Увімкнути музику', 'music', 'Твій виконавець чи пісня, або просто далі', [text('query', 'Що грати', '', 'Порожньо: продовжити')], { set: { action: 'play' }, old: { 'act:music': { value: 'play' } }, art: 'music', words: 'пісня трек soundcloud', top: 1 }),
  B('pause', 'sound', ['tool:music', 'act:music'], 'Музика на паузу', 'pause', 'Зупиняє музику', [], { set: { action: 'pause' }, old: { 'act:music': { value: 'pause' } }, art: 'pause', words: 'стоп' }),
  B('next', 'sound', ['tool:music', 'act:music'], 'Наступна пісня', 'skip-forward', 'Перемикає вперед', [], { set: { action: 'next' }, old: { 'act:music': { value: 'next' } }, art: 'music' }),
  B('prev', 'sound', 'tool:music', 'Попередня пісня', 'skip-back', 'Перемикає назад', [], { set: { action: 'prev' }, art: 'music' }),
  B('youtube', 'sound', 'tool:play_youtube', 'Відео на YouTube', 'play', 'Знаходить і вмикає на весь екран', [text('query', 'Що увімкнути', '', 'Напр. лофі для навчання')], { art: 'video', words: 'ютуб ролик' }),
  B('film', 'sound', 'tool:play_film', 'Фільм чи серіал', 'film', 'Вмикає на твоєму кіносайті', [text('title', 'Назва', '', 'Напр. Інтерстеллар')], { art: 'video', words: 'кіно серія' }),
  B('subs', 'sound', 'tool:listen', 'Субтитри', 'captions', 'Титри поверх будь-якої програми', [pick('action', 'Що зробити', 'on', [['on', 'Увімкнути'], ['off', 'Вимкнути']]), pick('translate', 'Переклад', 'без перекладу', LANGS)], { set: { what: 'субтитри' }, art: 'type', words: 'переклад титри' }),
  B('record', 'sound', 'tool:listen', 'Запис розмови', 'mic', 'Записує дзвінок чи лекцію словами', [pick('action', 'Що зробити', 'on', [['on', 'Почати'], ['off', 'Закінчити']])], { set: { what: 'запис' }, art: 'music', words: 'лекція созвон дзвінок' }),
  // the screen and the computer
  B('bright', 'pc', 'tool:set_brightness', 'Яскравість', 'sun', 'Крути кільце навколо блока', [ring('percent', 'Яскравість', 60, 0, 100, '%')], { art: 'bright', words: 'екран темніше світліше', top: 1 }),
  B('warmth', 'pc', 'act:warmth', 'Тепло екрана', 'sun-dim', 'Менше синього світла, легше очам', [ring('value', 'Тепло', 40, 0, 100, '%')], { art: 'warm', words: 'нічне світло очі' }),
  B('shot', 'pc', 'tool:save_screenshot', 'Скрін екрана', 'camera', 'Зберігає в Картинки, тека Skynet', [], { art: 'shot', words: 'знімок фото' }),
  B('copy', 'pc', 'tool:clipboard', 'Скопіювати текст', 'copy', 'Кладе текст туди, звідки працює Ctrl+V', [area('text', 'Текст', '{{last}}')], { set: { action: 'set' }, art: 'type', words: 'буфер' }),
  B('pasted', 'pc', 'tool:clipboard', 'Взяти скопійоване', 'clipboard', 'Бере те, що ти скопіював, для наступного блока', [], { set: { action: 'get' }, art: 'type', words: 'буфер вставити' }),
  B('lock', 'pc', 'tool:lock_pc', 'Заблокувати ПК', 'lock', 'Показує екран входу', [], { art: 'off' }),
  B('sleep', 'pc', 'tool:power', 'Приспати ПК', 'moon', 'Комп’ютер засинає', [], { set: { action: 'sleep' }, art: 'off', asks: true, words: 'сон' }),
  B('off', 'pc', 'tool:power', 'Вимкнути ПК', 'power', 'Вимикає комп’ютер', [ring('delay', 'Через скільки', 60, 0, 600, 'с', 10)], { set: { action: 'shutdown' }, art: 'off', asks: true }),
  B('restart', 'pc', 'tool:power', 'Перезапустити ПК', 'rotate-ccw', 'Вимикає і вмикає знову', [ring('delay', 'Через скільки', 60, 0, 600, 'с', 10)], { set: { action: 'restart' }, art: 'off', asks: true }),
  B('state', 'pc', 'tool:system_status', 'Стан комп’ютера', 'cpu', 'Батарея, пам’ять і місце на дисках', [], { art: 'result', words: 'заряд батарея диск' }),
  B('net', 'pc', 'tool:network_info', 'Перевірити інтернет', 'wifi', 'Чи є зв’язок і який він швидкий', [], { art: 'result', words: 'вайфай мережа' }),
  B('temp', 'pc', 'tool:clean_temp_files', 'Почистити зайве', 'trash-2', 'Видаляє старі тимчасові файли', [], { art: 'clean', asks: true, words: 'місце сміття' }),
  B('winset', 'pc', 'tool:open_settings', 'Налаштування Windows', 'settings', 'Відкриває потрібну сторінку', [pick('page', 'Яку сторінку', 'звук', ['bluetooth', 'wifi', 'звук', 'дисплей', 'оновлення', 'миша', 'програми', 'автозапуск'])], { art: 'window' }),
  // the internet
  B('site', 'web', ['tool:open_url', 'act:url'], 'Відкрити сайт', 'globe', 'Відкриває сторінку в браузері', [text('url', 'Адреса', '', 'youtube.com', 'url')], { art: 'page', alias: { 'act:url': { url: 'value' } }, words: 'посилання браузер', top: 1 }),
  B('google', 'web', 'tool:google', 'Пошук у Google', 'search', 'Відкриває результати в браузері', [text('query', 'Що шукати')], { art: 'search', words: 'знайти загуглити' }),
  B('find', 'web', 'tool:web_search', 'Дізнатися з інтернету', 'sparkles', 'Коротка відповідь для наступного блока', [text('query', 'Що дізнатися', '', 'Напр. новини про CS2')], { art: 'search', words: 'новини пошук ціна' }),
  B('weather', 'web', 'tool:weather', 'Погода', 'cloud-sun', 'Прогноз для наступного блока', [text('place', 'Місто', '', 'Порожньо: Київ')], { art: 'weather', words: 'дощ температура', top: 1 }),
  B('rate', 'web', 'tool:currency_rate', 'Курс валют', 'database', 'Курс НБУ на сьогодні', [text('codes', 'Які валюти', 'USD, EUR')], { art: 'result', words: 'долар євро гривня' }),
  B('page', 'web', 'tool:fetch_page', 'Прочитати сторінку', 'book-open', 'Бере текст сторінки для наступного блока', [text('url', 'Адреса', '', 'https://', 'url')], { art: 'page' }),
  B('places', 'web', 'tool:find_places', 'Знайти місце поруч', 'crosshair', 'Кафе, магазини, салони на карті', [text('query', 'Що шукати', '', 'Напр. кав’ярня'), text('city', 'Місто')], { art: 'search', words: 'карта кафе' }),
  B('download', 'web', 'tool:download_file', 'Завантажити файл', 'download', 'Кладе в Завантаження', [text('url', 'Посилання на файл', '', 'https://', 'url')], { art: 'file', words: 'скачати' }),
  // time
  B('wait', 'time', 'wait', 'Пауза', 'clock', 'Чекає перед наступним блоком', [ring('seconds', 'Скільки чекати', 5, 0, 120, 'с')], { art: 'wait', words: 'почекати затримка', top: 1 }),
  B('until', 'time', 'wait_until', 'Чекати до часу', 'clock', 'Іде далі рівно о вказаній годині', [text('time', 'О котрій', '09:00', '', 'time')], { art: 'wait', words: 'година' }),
  B('timer', 'time', 'act:timer', 'Таймер', 'timer', 'Рахує хвилини й дзвонить', [ring('value', 'Хвилин', 25, 1, 120, 'хв')], { art: 'wait', words: 'помодоро відлік', top: 1 }),
  B('remind', 'time', ['tool:set_reminder', 'tool:add_reminder'], 'Нагадати', 'bell', 'Нагадає, коли скажеш', [text('text', 'Про що'), text('when', 'Коли', 'через 10 хвилин', 'завтра о 9')], { art: 'bell', words: 'нагадування', top: 1 }),
  B('task', 'time', 'tool:day_plan', 'Справа в план дня', 'list-checks', 'З’явиться на Головній і в «Мій день»', [text('what', 'Що зробити'), text('time', 'О котрій', '', 'Можна без часу', 'time')], { set: { action: 'add' }, art: 'note', words: 'задача розклад' }),
  B('plan', 'time', 'act:plan', 'Показати план', 'list-checks', 'Що лишилось на сьогодні', [], { art: 'note' }),
  B('brief', 'time', 'tool:briefing', 'Зведення дня', 'sun', 'План, погода й заряд для наступного блока', [], { art: 'result', words: 'брифінг ранок' }),
  B('quiet', 'time', 'act:quiet', 'Не турбувати', 'bell-off', 'Скайнет мовчить стільки хвилин', [ring('value', 'Хвилин', 60, 0, 180, 'хв', 5)], { art: 'mute', words: 'тиша сповіщення' }),
  // notes and files
  B('note', 'files', 'tool:app_control', 'Записати в нотатку', 'notebook-text', 'Дописує у твою нотатку', [text('folder', 'Яка нотатка', 'Ідеї'), area('text', 'Що записати', '{{last}}')], { set: { action: 'note_write' }, art: 'note', words: 'записка' }),
  B('noteread', 'files', 'tool:app_control', 'Прочитати нотатку', 'book-open', 'Бере її текст для наступного блока', [text('folder', 'Яка нотатка', 'Ідеї')], { set: { action: 'note_read' }, art: 'result' }),
  B('open', 'files', 'tool:open_path', 'Відкрити файл чи теку', 'folder', 'Те саме, що двічі клацнути', [text('path', 'Де лежить', '', 'Напр. Завантаження')], { art: 'file', words: 'документ папка' }),
  B('folder', 'files', 'tool:make_folder', 'Створити теку', 'folder', 'Нова тека, де скажеш', [text('path', 'Де й як назвати', '', 'Документи/Проєкт')], { art: 'file', words: 'папка' }),
  B('copyfile', 'files', 'tool:copy_path', 'Скопіювати файл', 'copy', 'Файл лишається й на старому місці', [text('source', 'Що'), text('destination', 'Куди')], { art: 'file', words: 'резервна копія' }),
  B('movefile', 'files', 'tool:move_path', 'Перемістити файл', 'arrow-right', 'Переносить або перейменовує', [text('source', 'Що'), text('destination', 'Куди')], { art: 'file' }),
  B('word', 'files', 'tool:make_document', 'Документ Word', 'file-text', 'Створює і відкриває', [text('title', 'Назва'), area('text', 'Текст', '{{last}}')], { art: 'note', words: 'docx' }),
  B('writefile', 'files', 'tool:write_file', 'Записати у файл', 'pencil', 'Простий текстовий файл', [text('path', 'Який файл', 'нотатки.txt'), area('content', 'Що записати', '{{last}}'), flag('append', 'Дописати в кінець', true)], { art: 'note' }),
  // mouse and keyboard
  B('keys', 'hands', ['tool:press_keys', 'act:keys'], 'Натиснути клавіші', 'keyboard', 'Наприклад Ctrl+S або Alt+Tab', [text('keys', 'Які клавіші', 'ctrl+s', '', 'keys')], { art: 'keys', alias: { 'act:keys': { keys: 'value' } }, words: 'комбінація хоткей гарячі' }),
  B('type', 'hands', 'tool:type_text', 'Надрукувати текст', 'text', 'Друкує у вікні програми', [area('text', 'Текст', ''), app('window', 'У якій програмі', 'Блокнот'), flag('enter', 'Натиснути Enter у кінці')], { art: 'type', words: 'написати ввести' }),
  B('typed', 'hands', 'act:type', 'Надрукувати, де курсор', 'text', 'Друкує там, де стоїть курсор', [area('value', 'Текст', ''), text('app', 'У якій програмі', '', 'Порожньо: де я зараз', 'app')], { art: 'type', words: 'написати ввести набрати' }),
  B('press', 'hands', 'tool:click_element', 'Натиснути кнопку', 'mouse-pointer-click', 'Знаходить кнопку на екрані за написом', [text('name', 'Що на ній написано', '', 'Напр. OK')], { art: 'click', words: 'клацнути клік' }),
  B('scroll', 'hands', 'tool:scroll', 'Прокрутити', 'mouse', 'Мінус: униз, плюс: угору', [text('amount', 'На скільки', '-5', '', 'number')], { art: 'click', words: 'скрол' }),
  B('click', 'hands', 'act:click', 'Клацнути мишкою', 'mouse-pointer-click', 'Записано через «Покажи раз»', [], { art: 'click', recorded: true }),
  B('drag', 'hands', 'act:drag', 'Перетягнути мишкою', 'mouse-pointer-click', 'Записано через «Покажи раз»', [], { art: 'click', recorded: true }),
  // Skynet itself
  B('speak', 'sky', 'act:speak', 'Сказати вголос', 'message-square', 'Скайнет скаже це своїм голосом', [area('value', 'Що сказати', 'Все готово')], { art: 'speak', words: 'голос озвучити', top: 1 }),
  B('notify', 'sky', 'notify', 'Показати повідомлення', 'bell', 'З’явиться в острівці', [area('text', 'Текст', '{{last}}')], { art: 'bell', words: 'сповіщення' }),
  B('ask', 'sky', 'act:ask', 'Дати завдання Скайнету', 'bot', 'Напише в чат, і він візьметься', [area('value', 'Завдання', '', 'Напр. знайди мені кіно на вечір')], { art: 'speak', words: 'агент чат ші gemini' }),
  B('mode', 'sky', 'tool:app_mode', 'Увімкнути режим', 'sliders-horizontal', 'Робота, гра, ніч і твої власні', [text('name', 'Який режим', 'Робота', '', 'mode')], { set: { action: 'on' }, art: 'spark' }),
  B('modeoff', 'sky', 'tool:app_mode', 'Вимкнути режим', 'power', 'Повертає все, як було', [], { set: { action: 'off' }, art: 'off' }),
  B('scene', 'sky', 'act:scene', 'Змінити фон', 'image', 'Картинка за вікном Скайнета', [text('value', 'Фон', 'nich', '', 'scene')], { art: 'scene', words: 'тема шпалери' }),
  B('tab', 'sky', 'tool:app_control', 'Відкрити вкладку', 'layout', 'Показує потрібний розділ', [pick('value', 'Яку', 'Чат', ['Головна', 'Чат', 'Нотатки', 'Ранок', 'Музика'])], { set: { action: 'open_tab' }, art: 'window' }),
  B('remember', 'sky', 'tool:remember', 'Запам’ятати про мене', 'brain', 'Скайнет знатиме це завжди', [text('fact', 'Що саме', '', 'Напр. люблю чай')], { art: 'note', words: 'пам’ять' }),
  B('draft', 'sky', 'tool:message_draft', 'Підготувати повідомлення', 'send', 'Набирає в чаті, але не надсилає', [text('app', 'Де', 'telegram'), text('to', 'Кому'), area('text', 'Текст')], { art: 'speak', words: 'telegram discord написати' }),
  B('send', 'sky', 'tool:message_send', 'Надіслати повідомлення', 'send', 'Надсилає те, що підготував попередній блок', [text('app', 'Де', 'telegram'), text('to', 'Кому'), area('text', 'Текст')], { art: 'speak', asks: true, words: 'telegram discord' }),
  // order and conditions
  B('confirm', 'logic', 'confirm', 'Спитати мене', 'circle-help', 'Далі йде «Так» або «Ні»', [area('question', 'Запитання', 'Продовжити?')], { art: 'split', words: 'так ні підтвердити', top: 1 }),
  B('iftime', 'logic', 'if', 'Якщо зараз пізно чи рано', 'clock', 'Дивиться на годинник', [pick('op', 'Зараз', '>=', [['>=', 'Пізніше за'], ['<', 'Раніше за']]), text('right', 'Час', '22:00', '', 'time')], { set: { left: '{{now.time}}' }, art: 'split', words: 'умова година вечір' }),
  B('ifday', 'logic', 'if', 'Якщо такий день', 'calendar', 'Дивиться на день тижня', [text('right', 'Які дні', 'субота|неділя', '', 'days')], { set: { left: '{{now.weekday}}', op: 'regex' }, art: 'split', words: 'умова вихідні будні кожен щодня' }),
  B('if', 'logic', 'if', 'Умова', 'split', 'Порівнює й іде у «Так» або «Ні»', [text('left', 'Що порівняти', '{{last}}'), pick('op', 'Як', 'містить', OPS), text('right', 'З чим')], { art: 'split', words: 'якщо порівняти' }),
  B('loop', 'logic', 'loop', 'Повторити', 'repeat', 'Робить гілку «Щоразу» кілька разів', [ring('count', 'Скільки разів', 3, 1, 20, '')], { art: 'loop', words: 'цикл', top: 1 }),
  B('parallel', 'logic', 'parallel', 'Одразу кілька справ', 'git-branch', 'Гілки працюють одночасно', [ring('branches', 'Скільки гілок', 2, 2, 5, '')], { art: 'split', words: 'паралельно одночасно' }),
  B('try', 'logic', 'try', 'Якщо не вийде', 'shield', 'Коли блок у «Спробі» зламався, іде в «Помилку»', [], { art: 'split', words: 'помилка' }),
  B('switch', 'logic', 'switch', 'Вибір із кількох', 'git-branch', 'Окрема гілка для кожного варіанта', [text('value', 'Що дивимось', '{{last}}'), area('cases', 'Варіанти, кожен з нового рядка', 'так\nні')], { art: 'split', words: 'варіанти' }),
  B('sub', 'logic', 'run_scenario', 'Інший сценарій', 'workflow', 'Виконує його й повертається сюди', [text('name', 'Який', '', '', 'scenario')], { art: 'loop', words: 'вкласти' }),
  B('merge', 'logic', 'merge', 'Звести гілки докупи', 'merge', 'Кілька ліній сходяться в одну', [], { art: 'split' }),
  B('result', 'logic', 'result', 'Сказати в кінці', 'flag', 'Що показати, коли все зроблено', [area('text', 'Текст', 'Готово')], { art: 'bell', words: 'результат фініш' }),
  B('stop', 'logic', 'stop', 'Зупинити сценарій', 'square', 'Далі нічого не робить', [text('message', 'Що сказати', '', 'Можна порожньо')], { art: 'off', words: 'кінець' }),
  B('comment', 'logic', 'comment', 'Підпис на полі', 'sticky-note', 'Для себе, нічого не робить', [area('text', 'Текст')], { art: 'note', words: 'нотатка коментар' }),
  // for those who know
  B('command', 'pro', 'tool:run_command', 'Команда в терміналі', 'terminal', 'Щоразу питає дозволу', [area('command', 'Команда', '', 'ipconfig')], { art: 'type' }),
  ...Object.entries({ template: 'Скласти текст', set_var: 'Записати змінну', counter: 'Лічильник', math: 'Порахувати', random_number: 'Випадкове число', random_choice: 'Випадково зі списку', now: 'Дата й час', foreach: 'Для кожного зі списку', while: 'Повторювати, поки', break: 'Вийти з повтору', continue: 'Пропустити решту кола',
    replace_text: 'Замінити в тексті', split_text: 'Розбити текст', join_text: 'Склеїти список', text_case: 'Великі чи малі літери', regex_extract: 'Знайти за шаблоном', json_get: 'Взяти з JSON', list_get: 'Взяти зі списку', list_filter: 'Відфільтрувати список', list_sort: 'Сортувати список', list_length: 'Скільки в списку', http_request: 'HTTP-запит', log: 'Запис у журнал' })
    .map(([t, label]) => B(t, 'pro', t, label, '', '', null, { art: 'result' })),
];
export const GROUPS = { apps: ['Програми й вікна', 'app-window'], sound: ['Звук і відео', 'music'], pc: ['Екран і комп’ютер', 'monitor'], web: ['Інтернет', 'globe'], time: ['Час і нагадування', 'clock'], files: ['Нотатки й файли', 'folder'], hands: ['Миша й клавіші', 'keyboard'], sky: ['Скайнет', 'sparkles'], logic: ['Порядок і умови', 'split'], plug: ['Мої плагіни', 'puzzle'], pro: ['Для досвідчених', 'wrench'] };
const BUILTIN = new Set('app apps builtin desktop ears files general info input internal media memory messages office plans plugins protocols screen settings system tasks time video web windows workshop browser'.split(' '));
const NICONS = { key: 'keyboard', stop: 'square', skip: 'skip-forward', branch: 'git-branch', note: 'sticky-note', help: 'circle-help', var: 'variable', calc: 'calculator', dice: 'dice-5', tool: 'wrench' };

const from = (b, c) => ({ ...b, type: c.type, desc: c.desc || '', params: b.params || c.params || [], icon: b.icon || NICONS[c.icon] || c.icon, hint: b.hint || (c.desc || '').split(/(?<=\.)\s/)[0], ports: c.ports || ['out'], asks: b.asks || !!c.always_confirm });
const rename = (b, type) => b.alias?.[type] ? b.params.map((p) => ({ ...p, key: b.alias[type][p.key] || p.key })) : b.old?.[type] ? [] : b.params;
const START = { id: 'start', type: 'start', label: 'Старт', icon: 'play', group: 'logic', params: [], ports: ['out'], hint: 'Звідси все починається', art: 'spark', words: '' };

/** What the person may pick here: every action once. `raw` is the core's catalog, null in a browser without a core. */
export function palette(raw) {
  const by = raw && new Map(raw.map((c) => [c.type, c]));
  const out = BLOCKS.filter((b) => !b.recorded).map((b) => {
    if (!by) return from(b, { ...(CORE[b.types[0]] || {}), type: b.types[0] });
    const c = b.types.map((t) => by.get(t)).find(Boolean);
    return c && { ...from(b, c), params: rename(b, c.type) || c.params || [], set: b.old?.[c.type] || b.set };
  }).filter((b) => b && (by || b.params));
  const known = (raw || []).filter((c) => c.type.startsWith('tool:') && !BUILTIN.has(String(c.category || '').replace('tool:', '')) && !BLOCKS.some((b) => b.types.includes(c.type)));
  return [...out, ...known.map((c) => ({ ...from({ ...plain(c), params: null, art: 'spark', words: '' }, c), id: c.type, group: 'plug', params: schemaParams(c) }))];
}
const PORTS = { if: ['true', 'false'], confirm: ['yes', 'no'], loop: ['body', 'done'], foreach: ['body', 'done'], while: ['body', 'done'], try: ['try', 'catch', 'done'], break: [], continue: [], stop: [] };
const CORE = Object.fromEntries(Object.entries(PORTS).map(([type, ports]) => [type, { type, ports }]));
const schemaParams = (c) => Object.entries(c.schema?.properties || {}).map(([k, v]) => ({ key: k, label: field(k, v.description), default: '', kind: v.type === 'boolean' ? 'bool' : v.enum ? 'select' : v.type === 'integer' || v.type === 'number' ? 'number' : 'text', options: v.enum }));

/** The block a saved node is, also one stored under an older name or made by the agent. */
export function blockOf(n, raw) {
  if (n.type === 'start') return START;
  const c = raw?.find((x) => x.type === n.type) || { type: n.type, label: n.type.replace(/^(tool|act):/, ''), ports: PORTS[n.type] || ['out'], icon: 'tool' };
  const fits = (set) => Object.entries(set || {}).every(([k, v]) => n.params?.[k] === v);
  const b = BLOCKS.find((x) => x.types.includes(n.type) && fits(x.old?.[n.type] || (n.type === x.types[0] ? x.set : null)));
  if (b) return { ...from(b, c), params: rename(b, n.type) || c.params || [], set: b.old?.[n.type] || b.set };
  const p = plain(c);
  return { ...from({ id: c.type, ...p, params: null, art: 'spark', words: '' }, c), params: c.params?.length ? c.params : schemaParams(c), hint: HINTS[c.type] || (c.desc || '').split(/(?<=\.)\s/)[0].slice(0, 140) };
}
/** Ways out of a node; two blocks have as many as the person asks for. */
export function portsOf(n, b) {
  if (n.type === 'switch') return [...String(n.params.cases ?? '').split('\n').filter((x) => x.trim()).slice(0, 8).map((_, i) => `case:${i}`), 'default'];
  if (n.type === 'parallel') return [...Array.from({ length: Math.max(1, Math.min(8, Math.round(+n.params.branches || 2))) }, (_, i) => `b${i + 1}`), 'done'];
  return b.ports;
}
const NAMES = { true: 'Так', false: 'Ні', yes: 'Так', no: 'Ні', body: 'Щоразу', done: 'Потім', try: 'Спроба', catch: 'Помилка', default: 'Інакше' };
export const portName = (n, p) => p.startsWith('case:') ? String(n.params.cases).split('\n').filter((x) => x.trim())[+p.slice(5)]?.trim().slice(0, 14) || '' : /^b\d$/.test(p) ? p.slice(1) : NAMES[p] || '';
