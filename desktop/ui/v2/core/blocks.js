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
// plain groups instead of the core's catalogue names
const GROUPS = { pc: 'Комп’ютер', day: 'Нагадування й нотатки', web: 'Інтернет', files: 'Файли й документи', logic: 'Порядок і умови', memory: 'Пам’ять', sky: 'Сам Скайнет', pro: 'Для досвідчених' };
const BY = { windows: 'pc', system: 'pc', media: 'pc', app: 'pc', apps: 'pc', builtin: 'pro', desktop: 'pc', tasks: 'day', web: 'web', info: 'web', browser: 'web', files: 'files', video: 'files', flow: 'logic', time: 'pro', memory: 'memory', plugins: 'sky', settings: 'sky', protocols: 'sky', plans: 'sky', workshop: 'pro', vars: 'pro', text: 'pro', data: 'pro', net: 'web' };
const GROUP_ICON = { pc: 'monitor', day: 'bell', web: 'globe', files: 'folder', memory: 'brain', sky: 'sparkles', pro: 'wrench', logic: 'split' };
const ADVANCED = new Set(['switch', 'foreach', 'while', 'break', 'continue', 'try', 'parallel', 'merge', 'set_var', 'http_request', 'log', 'tool:run_command']);
/** The blocks most people need, in the order they are offered. */
export const POPULAR = ['tool:open_app', 'act:app', 'tool:open_url', 'act:url', 'tool:set_volume', 'act:volume', 'tool:media_control', 'act:music', 'tool:close_program', 'tool:add_reminder', 'act:timer', 'tool:note_append', 'tool:weather', 'act:warmth', 'act:speak', 'act:scene', 'wait', 'confirm', 'notify', 'if', 'loop'];

export const HINTS = {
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
export { GROUPS };
