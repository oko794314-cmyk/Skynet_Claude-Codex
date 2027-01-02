// «Налаштування». Every row does something at once: choices about the window live in core/prefs.js,
// everything about the agent goes straight to the Skynet core.
import { flush } from '../core/sync.js';
import { short, check, offer } from '../core/update.js';
import { folderBoard, toolBoard, keyBoard } from './boards.js';
import { drawClock } from './home-clock.js';
import { fresh } from './home.js';
import { flows } from './flows.js';
import { quickBoard, loadBinds } from './quick-set.js';
import { petBoard } from './pet-set.js';
import { isleView, isleStage } from './isle-set.js';
import { drawFace, heads } from '../core/faces.js';
import { click, CLICKS } from '../core/click.js';
import { $, $$, icon, esc, store, toast, on, emit, shrinkImage, sheet, calm } from '../core/lib.js';
import { slice } from '../../ring.js';
import { head, btn, ask, choose, glide as slide } from '../core/page.js';
import { SCENES, scene, setScene } from '../core/scene.js';
import { host, api } from '../core/host.js';
import { beep } from '../core/timer.js';
import { levels, evening } from '../core/sound.js';
import { say as speak, delay, VOICES, attend } from '../core/voice.js';
import { ears, ENGINES } from '../core/ears.js';
import { openRecords } from './records.js';
import { hasPin, setPin, removePin, lock } from '../core/lock.js';
import { pref, setPref, resetPrefs } from '../core/prefs.js';
import { sections, openTab } from '../core/shell.js';
import { weather, CITIES } from '../core/weather.js';
import { replaceAll } from '../core/sync.js';
import { openUrl } from '../core/actions.js';

export const PAGES = [['look', 'Вигляд', 'image'], ['panel', 'Бокова панель', 'panel-right'], ['isle', 'Острівець', 'sparkles'], ['quick', 'Швидкий доступ', 'zap'], ['pet', 'Пет', 'bot'], ['chat', 'Чат', 'message-square'], ['voice', 'Голос і звук', 'volume-2'],
  ['alerts', 'Сповіщення й час', 'bell'], ['agent', 'Агент', 'sparkles'], ['access', 'Дозволи й теки', 'folder'], ['keys', 'Клавіші', 'keyboard'], ['safety', 'Безпека', 'shield'], ['models', 'Моделі', 'cpu'], ['links', 'Зв’язки', 'plug'], ['data', 'Дані й про програму', 'database']]
  .filter(([k]) => !host.phone || !['panel', 'isle', 'quick', 'pet', 'access', 'keys', 'safety', 'links'].includes(k));
// rows about the computer itself; the phone app leaves them out
const PC_ROWS = new Set(host.phone ? ['Гучність ноутбука', 'Тепло екрана', 'Щовечора', 'Скайнет сам підказує', 'Скайнет вивчає мене', 'Enter надсилає', 'Ширина розмови', 'Фон рухається', 'Щільність бічної панелі', 'Попередній інтерфейс'] : []);
const pcOnly = (html) => (host.phone ? '' : html);
const ACCENTS = ['#f0b486', '#f2c79e', '#a9cf9a', '#8fe0c2', '#a9cbea', '#c3b1f2', '#f0a3b8', '#f2d36b'];
const RULE = [['allow', 'Дозволено'], ['ask_user', 'Питати'], ['deny', 'Заборонено'], ['', 'Як було спочатку']];
const NEED = '<p class="muted need">Це працює в додатку на ноутбуці. Тут, у браузері, ядра немає.</p>';

/* a row's picture, chosen by what the row is called */
const MARK = { 'Версія': 'download', 'Модель мови': 'cpu', 'Затримка на цьому комп’ютері': 'timer', 'Groq для розпізнавання': 'key-round', 'Субтитри': 'captions', 'Переклад субтитрів': 'globe', 'Де субтитри': 'panel-right', 'Розмір субтитрів': 'type', 'Запис': 'radio', 'Мій голос у записі': 'mic', 'Диктування': 'type', 'Розмова': 'headphones', 'Зона агента': 'maximize', 'Записи': 'film',
  'Сніг': 'cloud-snow', 'Вогники й прикраси': 'sparkles', 'Колір кнопок': 'palette', 'Затемнення фону': 'moon', 'Фон рухається': 'mouse', 'Фон за часом доби': 'sun', 'Зірки й сніг': 'sparkles', 'Сніг на екрані': 'cloud-snow', 'Скільки снігу': 'sliders-horizontal', 'Падає і над розгорнутими вікнами': 'monitor', 'Анімації': 'wand-sparkles', 'Розмір усього': 'type',
  'Щільність бічної панелі': 'panel-right', 'Інше фото': 'image', 'Панель стоїть': 'panel-right', 'Відкривати при запуску': 'house', 'Острівець поверх усіх програм': 'monitor', 'Показувати, коли нічого не відбувається': 'eye',
  'Живі форми': 'wand-sparkles', 'Персонаж': 'bot', 'Стежить за курсором': 'eye', 'Колір острівця': 'palette', 'Рідкий край': 'wand-sparkles', 'Лишати в іграх': 'gamepad-2', 'Ховати в іграх і фільмах': 'maximize', 'Підказки гучності й режимів': 'volume-2', 'Спершу маленький плеєр': 'music', 'Слова пісні': 'captions', 'Відкривати': 'house', 'Очі': 'eye', 'Розмір острівця': 'maximize-2', 'Годинник': 'timer', 'Секунди': 'hourglass', 'Погода': 'cloud-sun', 'Батарея': 'zap', 'Швидкі клавіші': 'keyboard', 'Пошук усюди': 'search',
  'Enter надсилає': 'corner-down-left', 'Розмір тексту в чаті': 'type', 'Ширина розмови': 'maximize', 'Час під повідомленнями': 'history', 'Читати відповіді вголос': 'volume-2', 'Звук, коли відповідь готова': 'bell', 'Модель для чату': 'cpu',
  'Голос Скайнета': 'mic', 'Перевірка голосу': 'play', 'Гучність ноутбука': 'volume-2', 'Тепло екрана': 'sun', 'Щовечора': 'moon', 'Звуки таймера й нагадувань': 'bell', 'Вітатися вранці': 'coffee',
  'Нагадування про справи': 'bell', 'Попередити заздалегідь': 'hourglass', 'Нагадувати про перерву': 'coffee', 'Тихі години з': 'bell-off', 'Тихі години до': 'bell', 'Час': 'timer', 'Skynet Defense': 'shield', 'Під’єднати телефон': 'qr-code', 'Код на вхід': 'key-round', 'Замикати після паузи': 'hourglass', 'Замкнути зараз': 'shield', 'Ховати, коли ти в іншому вікні': 'eye', 'Дозволи на дії': 'sliders-horizontal', 'Теки й термінал': 'folder', 'Як відкриваються вкладки': 'wand-sparkles', 'Місто для погоди': 'cloud-sun',
  'Скайнет сам підказує': 'sparkles', 'Скайнет вивчає мене': 'brain', 'Звук натискання': 'volume-2', 'Що він пам’ятає про тебе': 'brain', 'Зберегти копію': 'download', 'Повернути з копії': 'upload', 'Налаштування вікна як на початку': 'rotate-ccw', 'Стерти мої дані': 'trash-2',
  'Попередній інтерфейс': 'history', 'Ядро': 'cpu', 'Оновлення': 'refresh-cw', 'Дозвіл': 'shield', 'Доступ': 'folder', 'Термінал': 'terminal', 'Telegram': 'send', 'Ще одна тека': 'folder', 'Розпізнавання мови': 'mic', 'Перевірка розпізнавання': 'play' };
const mark = (title) => (MARK[title] ? `<i class="mk">${icon(MARK[title], 19)}</i>` : '');
const row = (title, hint, control, words = '') => PC_ROWS.has(title) ? '' : `<div class="set" data-words="${esc(words)}">${mark(title)}<span><b>${title}</b>${hint ? `<small>${hint}</small>` : ''}</span><div class="ctl">${control}</div></div>`;
const seg = (key, list) => `<div class="seg" role="group">${list.map(([v, n]) => `<button type="button" data-pref="${key}" data-v='${JSON.stringify(v)}' aria-pressed="${pref(key) === v}">${n}</button>`).join('')}</div>`;
const sw = (key) => `<label class="sw"><input type="checkbox" data-pref="${key}" ${pref(key) ? 'checked' : ''}><i></i></label>`;
const range = (attrs, value, min, max, step, unit) => `<input type="range" min="${min}" max="${max}" step="${step}" value="${value}" style="--v:${(value - min) / (max - min) * 100}%" ${attrs}><output>${value}${unit}</output>`;
const select = (attrs, value, list) => `<select class="field" ${attrs}>${list.map(([v, n]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
const slot = (name) => `<div data-slot="${name}">${host.real ? '<p class="muted">Питаю ядро…</p>' : NEED}</div>`;

const scenePic = () => (scene.name === 'photo' && scene.photo ? scene.photo : `scenes/${scene.name}.svg`);
function panelRows() {
  const hidden = pref('sideHidden'), order = pref('sideOrder'), all = sections();
  const at = (id) => { const i = order.indexOf(id); return i < 0 ? 99 : i; };
  const list = order.length ? [...all].sort((a, b) => at(a[0]) - at(b[0])) : all;
  return list.map(([id, name], i) => `<div class="set" data-words="розділ панель меню"><span><b>${name}</b></span><div class="ctl">
    <button type="button" class="round" data-move="${id}" data-by="-1" aria-label="${name}: вище" ${i ? '' : 'disabled'}>${icon('chevron-up', 17)}</button>
    <button type="button" class="round" data-move="${id}" data-by="1" aria-label="${name}: нижче" ${i < list.length - 1 ? '' : 'disabled'}>${icon('chevron-down', 17)}</button>
    <label class="sw"><input type="checkbox" data-show="${id}" ${hidden.includes(id) ? '' : 'checked'} ${id === 'home' ? 'disabled' : ''}><i></i></label></div></div>`).join('');
}

const VIEW = {
  look: () => `<div data-own>${row('Мова · Language', '', `<div class="seg">${[['uk', 'Українська'], ['en', 'English']].map(([k, n]) => `<button type="button" data-lang="${k}" aria-pressed="${store.get('lang', 'uk') === k}">${n}</button>`).join('')}</div>`, 'мова language english англійська')}</div><div class="live mini ${pref('sideRight') ? 'right' : ''}" aria-hidden="true" style="background-image:url('${scenePic()}');--z:${pref('textSize') / 100};--glass:${pref('glass')}%"><i class="dim" style="opacity:${(scene.dim || 0) / 100}"></i><div class="rail"><i></i><i></i><i></i><i></i><i></i></div><p class="me">Увімкни музику</p><p class="bot">Вмикаю твій плейлист</p><u></u></div>
    <div class="scenes strip" data-words="фон тема картинка фото">${Object.entries(SCENES).map(([k, s]) => `<button type="button" data-scene="${k}" aria-pressed="${scene.name === k}"><i style="background-image:url('scenes/${k}.svg')"></i><span>${s[0]}</span></button>`).join('')}<button type="button" data-scene="photo" aria-pressed="${scene.name === 'photo'}"><i ${scene.photo ? `style="background-image:url('${scene.photo}')"` : ''}>${scene.photo ? '' : icon('upload', 20)}</i><span>Своє фото</span></button></div>
    ${pcOnly(`<h3>Годинник на Головній</h3><div class="faces" data-words="годинник стрілки цифри словами горизонт">${[['digits', 'Цифри'], ['arrows', 'Стрілки'], ['words', 'Словами'], ['horizon', 'Горизонт']].map(([k, n]) => `<button type="button" data-clock="${k}" aria-pressed="${(store.get('home', null)?.face || 'digits') === k}"><span class="clock ${k}" data-mini="${k}" aria-hidden="true"></span><b>${n}</b></button>`).join('')}</div>`)}
    <h3>Колір і фон</h3>
    ${row('Фон за часом доби', 'Зранку гори, вдень море, увечері дюни, вночі ніч', sw('autoScene'), 'ранок день вечір ніч авто')}
    ${scene.photo ? row('Інше фото', '', btn('Вибрати', 'image', 'data-a="photo"'), 'фон фото') : ''}
    ${row('Колір кнопок', 'Або нехай іде за фоном', `<div class="swatches"><button type="button" class="auto" data-accent="" aria-pressed="${!pref('accent')}">за фоном</button>${ACCENTS.map((c) => `<button type="button" data-accent="${c}" style="background:${c}" aria-label="Колір ${c}" aria-pressed="${pref('accent') === c}"></button>`).join('')}<input type="color" data-accent-pick value="${pref('accent') || '#f0b486'}" aria-label="Свій колір"></div>`, 'колір акцент')}
    ${row('Затемнення фону', '', range('data-a="dim"', scene.dim || 0, 0, 70, 5, '%'), 'темніше яскравість фон')}
    ${pcOnly(`<h3>Новорічний сніг</h3>
    ${row('Сніг на екрані', 'Лягає на вікна й робочий стіл, курсором його можна розкидати. В іграх на весь екран зникає сам', seg('snow', [['off', 'Вимкнено'], ['winter', 'Взимку'], ['always', 'Завжди']]), 'сніжок новий рік зима')}
    ${row('Скільки снігу', '', seg('snowAmount', [['light', 'Трохи'], ['normal', 'Звично'], ['storm', 'Хуртовина']]), 'сніжок')}
    ${row('Падає і над розгорнутими вікнами', 'Вимкни, якщо заважає читати', sw('snowOver'), 'сніжок')}
    ${row('Гра зі снігом', 'Унизу екрана візьми сніг мишею: кидай сніжки, коти кулі, став одну на одну. Пет допоможе й кине у відповідь', sw('snowPlay'), 'сніжки сніговик ліпити катати')}`)}
    ${host.phone ? `<h3>Зимовий настрій</h3>
    ${row('Сніг', 'Лягає на картки, пальцем його можна струсити', seg('snow', [['off', 'Ні'], ['winter', 'Взимку'], ['always', 'Завжди']]), 'сніжок новий рік зима')}
    ${row('Скільки снігу', '', seg('snowAmount', [['light', 'Трохи'], ['normal', 'Звично'], ['storm', 'Хуртовина']]), 'сніжок')}
    ${row('Вогники й прикраси', 'На Головній, взимку', sw('toys'), 'гірлянда ялинка іграшки новий рік')}` : ''}
    <h3>Рух і розмір</h3>
    ${row('Фон рухається', 'Трохи пливе за мишкою', `<label class="sw"><input type="checkbox" data-a="bgmotion" ${scene.motion ? 'checked' : ''}><i></i></label>`, 'рух паралакс')}
    ${row('Зірки й сніг', '', sw('dots'), 'крапки сніг зірки')}
    ${row('Анімації', 'Менше анімацій, якщо пристрій пригальмовує', seg('motion', [['full', 'Всі'], ['less', 'Менше'], ['off', 'Без']]), 'анімація лаг швидкість')}
    ${row('Як відкриваються вкладки', '', seg('tabAnim', [['rise', 'Знизу'], ['slide', 'Збоку'], ['zoom', 'Наближення'], ['drop', 'Крапля']]), 'анімація перехід')}
    ${row('Розмір усього', '', seg('textSize', [[90, 'Дрібно'], [100, 'Звично'], [110, 'Більше'], [125, 'Великий']]), 'шрифт текст масштаб')}
    ${row('Щільність бічної панелі', 'Наскільки крізь неї видно фон', range('data-num="glass"', pref('glass'), 55, 100, 5, '%'), 'прозорість скло панель')}`,
  panel: () => `<h3>Бокова панель</h3>${row('Панель стоїть', '', seg('sideRight', [[false, 'Зліва'], [true, 'Справа']]), 'бокова сторона')}
    ${row('Відкривати при запуску', '', select('data-str="start"', pref('start'), [['last', 'Де закрив'], ...[['home', 'Головну'], ['chat', 'Чат'], ['notes', 'Нотатки'], ['flows', 'Сценарії'], ['morning', 'Ранок'], ['music', 'Музику']]]), 'старт перша вкладка')}
    <h3>Розділи в панелі</h3><p class="muted">Порядок і які показувати</p>${panelRows()}`,
  isle: () => isleView({ row, seg, sw }),
  chat: () => `${row('Enter надсилає', 'Інакше надсилає Ctrl+Enter, а Enter переносить рядок', sw('enterSends'), 'клавіша відправити')}
    ${row('Розмір тексту в чаті', '', range('data-num="chatSize"', pref('chatSize'), 13, 22, 1, ''), 'шрифт')}
    ${row('Ширина розмови', '', seg('chatWidth', [['normal', 'Звична'], ['wide', 'На все вікно']]), 'широкий')}
    ${row('Час під повідомленнями', '', sw('chatTimes'), 'година')}
    ${row('Читати відповіді вголос', '', sw('readAloud'), 'озвучка голос')}
    ${row('Звук, коли відповідь готова', 'Можна відійти і не стежити', sw('chatChime'), 'сигнал відповідь')}
    ${row('Модель для чату', '', slot('chatmodel'), 'модель')}`,
  voice: () => `${row('Голос Скайнета', host.phone ? 'Говорить голосом Android, його вибирають у налаштуваннях телефона' : 'Власний, говорить без інтернету', select('data-str="voice"', host.phone && pref('voice') !== 'off' ? 'male' : pref('voice'), host.phone ? [['male', 'Увімкнено'], ['off', 'Вимкнено']] : VOICES), 'озвучка')}
    ${pcOnly(slot('ownvoice'))}
    ${row('Вітатися вранці', 'Раз на день скаже, скільки справ на сьогодні', sw('greet'), 'привітання ранок')}
    ${row('Перевірка голосу', '', btn('Послухати', 'volume-2', 'data-a="say"'), 'тест')}
    ${row('Гучність ноутбука', '', range('data-level="volume"', levels.get('volume'), 0, 100, 1, '%'), 'звук')}
    ${row('Тепло екрана', 'Менше синього ввечері', range('data-level="warmth"', levels.get('warmth'), 0, 100, 1, '%'), 'нічне світло')}
    ${row('Щовечора', evening.get() ? `Гучність ${evening.get().volume ?? 'як є'}, тепло ${evening.get().warmth ?? 'як є'}` : 'Ввімкни, щоб поточні гучність і тепло вмикались самі', `<input class="field" type="time" data-a="eveningat" aria-label="О котрій" value="${evening.at}"><label class="sw"><input type="checkbox" data-a="evening" ${evening.get() ? 'checked' : ''}><i></i></label>`, 'вечір автоматично')}
    ${row('Звуки таймера й нагадувань', '', sw('beeps'), 'сигнал')}
    ${row('Послухати сповіщення', '', btn('Послухати', 'volume-2', 'data-a="bell"'), 'звук сигнал')}
    ${row('Будильник', 'Дзвонить гучно, і в тихі години теж', btn('Відкрити', 'alarm-clock', 'data-alarms'), 'прокинутись ранок дзвінок розбудити')}
    ${row('Звук натискання', 'Торкнись, щоб послухати', seg('clicks', CLICKS).replace('class="seg"', 'class="seg many" data-quiet-click'), 'клік кнопки звуки')}
    ${row('Гучність натискань', '', seg('clickVol', [[60, 'Тихо'], [100, 'Гучно'], [160, 'Дуже гучно']]), 'гучність кліків звуку')}
    ${host.phone ? slot('wake') : ''}
    ${pcOnly(`<h3>Кого Скайнет слухає</h3>${slot('me')}
    <h3>Як Скайнет тебе чує</h3>${slot('stt')}
    <h3>Режими на клавішах</h3>${slot('ears')}`)}`,
  alerts: () => `${row('Нагадування про справи', '', sw('reminders'), 'план задачі')}
    ${row('Попередити заздалегідь', 'Ще до часу справи', seg('remindBefore', [[0, 'Ні'], [5, '5 хв'], [10, '10 хв'], [30, '30 хв']]), 'нагадування раніше')}
    ${row('Нагадувати про перерву', 'Поки Скайнет відкритий', seg('breakEvery', [[0, 'Ні'], [25, '25 хв'], [45, '45 хв'], [60, '1 год']]), 'відпочинок помодоро очі')}
    <h3>Тиша і час</h3>
    ${row('Тихі години з', 'У цей час без звуку і без зайвих повідомлень', `<input class="field" type="time" data-str="quietFrom" value="${pref('quietFrom')}">`, 'не турбувати ніч')}
    ${row('Тихі години до', '', `<input class="field" type="time" data-str="quietTo" value="${pref('quietTo')}">`, 'не турбувати ніч')}
    ${row('Час', '', seg('hour12', [[false, '24 години'], [true, '12 годин']]), 'формат годинник')}
    ${row('Місто для погоди', '', select('data-a="city"', weather.choice, Object.keys(CITIES).map((c) => [c, c])), 'погода')}`,
  agent: () => `<h3>Як Скайнет з тобою говорить</h3><div class="set" data-words="характер поведінка тон"><textarea class="field" rows="4" data-a="persona" aria-label="Характер агента" placeholder="Коротко, по-дружньому, без зайвих пояснень">${esc(store.get('persona', ''))}</textarea></div>
    ${row('Скайнет сам підказує', 'Пише першим, коли є що порадити', `<label class="sw"><input type="checkbox" data-pref="proactive" ${pref('proactive') === false ? '' : 'checked'}><i></i></label>`, 'ініціатива поради')}
    ${row('Скайнет вивчає мене', 'Тихо записує, що ти любиш і коли що робиш. Усе видно в пам’яті', sw('learnMe'), 'звички вподобання секретар')}
    ${row('Що він пам’ятає про тебе', '', btn('Відкрити пам’ять', 'brain', 'data-go-tab="memory"'), 'факти пам’ять')}
    ${pcOnly(`<h3>Коли питати дозволу</h3>${slot('perm')}
    <h3>Що може, а що ні</h3><div data-board="tools" data-words="інструменти дії дозволи заборонити"></div>`)}`,
  access: () => `<h3>Куди йому можна заходити</h3><div data-board="folders" data-words="теки папки доступ заборонені дозволені"></div>${slot('access')}<h3>Де шукати документи</h3>${slot('folders')}`,
  quick: () => `<div data-board="quick" data-words="кнопки миші клавіші свої дії сценарії на кнопку приколи звук призначити бінд меню швидких дій зона субтитри диктування запис виділений текст переписати файли конвертер кільце миша бокова кнопка буфер історія копіювань рядок"></div>`,
  pet: () => '<div data-board="pet" data-words="маскот пет персонаж ім’я звати робочий стіл гуляє сидить бульбашка підказує розмір танець реакція рух"></div>',
  keys: () => `<h3>Уся клавіатура</h3><div data-board="keys" data-words="клавіатура комбінації хоткеї"></div>
    ${row('Швидкі клавіші', 'Ctrl+B панель, Ctrl+1…9 розділи, Ctrl+кома налаштування', sw('hotkeys'), 'клавіатура комбінації')}
    ${row('Пошук усюди', 'Працює завжди', '<kbd>Ctrl K</kbd>', 'клавіатура пошук')}`,
  safety: () => `<h3>Замок на вікні</h3>
    ${row('Код на вхід', hasPin() ? 'Скайнет питає код при запуску і після паузи. Ctrl+L замикає одразу' : 'Щоб ніхто сторонній не відкрив чати й нотатки. Файли він не шифрує', hasPin() ? btn('Прибрати', 'x', 'data-a="pinoff"') : btn('Поставити', 'key-round', 'data-a="pinon"', true), 'пароль пін код замок блокування')}
    ${hasPin() ? row('Замикати після паузи', 'Якщо мишку й клавіші не чіпають', seg('lockAfter', [[0, 'Ні'], [1, '1 хв'], [5, '5 хв'], [15, '15 хв'], [60, '1 год']]), 'автоблокування') + row('Замкнути зараз', '', btn('Замкнути', 'shield', 'data-a="locknow"'), 'замок') : ''}
    ${row('Ховати, коли ти в іншому вікні', 'Усе всередині стає розмитим, поки не повернешся', sw('privacyBlur'), 'приватність розмиття екран чужі очі')}
    <h3>Що може агент</h3>
    ${row('Дозволи на дії', 'Коли питати і що заборонено', btn('Налаштувати', 'sliders-horizontal', 'data-page-go="agent"'), 'дозвіл інструменти')}
    ${row('Теки й термінал', 'Куди йому можна заходити', btn('Налаштувати', 'folder', 'data-page-go="access"'), 'доступ папки')}
    <h3>Акаунт і телефон</h3>
    ${row('Skynet Defense', 'Вхід на новому пристрої підтверджує телефон', btn('Відкрити', 'shield', 'data-go-tab="account"'), 'телефон захист вхід')}
    ${row('Під’єднати телефон', 'QR-код на перепустці в акаунті', btn('Показати', 'qr-code', 'data-go-tab="account"'), 'телефон qr')}`,
  models: () => `<h3>Хто думає за Скайнета</h3>${slot('providers')}`,
  links: () => `<h3>Месенджери</h3>${slot('telegram')}<p class="muted" data-words="discord github пошта">Discord, GitHub і пошта в ядрі ще не підключаються, тому кнопок для них тут немає.</p>`,
  data: () => `${row('Зберегти копію', 'Файл з нотатками, чатами, віджетами й налаштуваннями', btn('Зберегти файл', 'download', 'data-a="export"'), 'резервна копія експорт')}
    ${row('Повернути з копії', 'Замінить те, що є зараз', btn('Вибрати файл', 'upload', 'data-a="import"'), 'імпорт відновити')}
    ${row('Налаштування вікна як на початку', 'Дані лишаться', btn('Скинути', 'rotate-ccw', 'data-a="reset"'), 'скинути')}
    ${row('Стерти мої дані', 'Чати, нотатки, віджети й налаштування. Без повернення', btn('Стерти', 'trash-2', 'data-a="wipe"'), 'видалити')}
    ${host.real ? row('Попередній інтерфейс', 'Щоб повернутися сюди, перезапусти Скайнета', btn('Відкрити', 'history', 'data-a="classic"'), 'старий класичний') : ''}
    <h3>Про програму</h3>${slot('about')}`,
};

/* The first screen: every section shows itself with a small moving picture. */
const HINT = { look: 'фон, колір, розмір', panel: 'сторона, розділи', isle: 'персонаж, колір, рух', quick: 'кнопки, сценарії, своє', pet: 'ім’я, рухи, реакції', chat: 'Enter, текст, ширина', voice: 'як звучить і чує', alerts: 'нагадування, тиша',
  agent: 'характер і дозвіл', access: 'теки й термінал', keys: 'що натиснути', safety: 'замок і дозволи', models: 'хто думає', links: 'Telegram', data: 'копія і про програму' };
const ART = {
  look: () => '', panel: () => '<i></i><i></i>', isle: () => `<b><i class="hd" data-head="${pref('isleFace')}">${drawFace(pref('isleFace'))}</i><u>${new Date().toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })}</u></b><i></i>`, quick: () => `<svg viewBox="0 0 260 260">${[0, 1, 2, 3, 4, 5].map((i) => `<path style="--i:${i}" d="${slice(130, i, 6, 52, 122, 14)}"/>`).join('')}</svg>`, pet: () => '<img src="mascot.webp" alt="">', chat: () => '<i></i><i></i><i></i>', voice: () => '<i></i>'.repeat(7), alerts: () => `${icon('bell', 40, 1.6)}<i></i>`,
  agent: () => '<i></i>', access: () => '<svg viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" rx="3"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  keys: () => '<i></i>'.repeat(8), safety: () => `${icon('shield', 42, 1.6)}<i></i>`,
  models: () => `${icon('cpu', 42, 1.6)}<i></i>`, links: () => `${icon('smartphone', 30, 1.6)}<i></i>${icon('monitor', 34, 1.6)}`, data: () => '<svg viewBox="0 0 64 60"><g><rect x="15" y="5" width="34" height="40" rx="6"/><path d="M23 15h18M23 23h11"/></g><path class="front" d="M5 30a5 5 0 0 1 5-5h11a5 5 0 0 1 4 2l3 4h26a5 5 0 0 1 5 5v14a6 6 0 0 1-6 6H11a6 6 0 0 1-6-6Z"/></svg>',
};
const tiles = () => `<div class="stiles">${PAGES.map(([k, n], i) => `<button type="button" class="stile" data-page="${k}" style="--i:${i}"><span class="sart a-${k}" aria-hidden="true">${ART[k]()}</span><b>${n}</b><small>${HINT[k]}</small></button>`).join('')}</div>`;

/* What each slot asks the core and how it draws the answer. */
const FILL = {
  chatmodel: async () => {
    const m = await api('/models');
    return m.length ? select('data-a="chatmodel"', store.get('model', m[0].id), m.map((x) => [x.id, x.name || x.id])) : `${btn('Підключити модель', 'cpu', 'data-page-go="models"')}`;
  },
  ownvoice: async () => {
    const v = await api('/voice/own');
    if (v.here && !v.error) return '';
    if (v.part != null) setTimeout(() => emit('own-voice'), 1500);
    return row('Файли голосу', v.part != null ? `Завантажую, ${Math.round(v.part * 100)}%` : v.error || '129 МБ, завантажується один раз. Доти говорить Microsoft', v.here || v.part != null ? '' : btn('Завантажити', 'download', 'data-a="ownvoice"'), 'голос завантажити');
  },
  stt: async () => {
    const cloud = (await api('/voice/cloud')).filter((c) => c.id === 'groq'), { engine } = ears.set, m = ears.model, s = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} с`;
    return row('Розпізнавання мови', ears.engines.find((e) => e.id === engine)?.missing || ENGINES[engine].where, select('data-ears="engine"', engine, Object.entries(ENGINES).map(([id, e]) => [id, e.name])), 'мікрофон локально google groq')
      + (engine === 'google' ? '' : row('Модель мови', m.part != null ? `Завантажую, ${Math.round(m.part * 100)}%` : m.here ? 'Parakeet, лежить на цьому комп’ютері' : 'Parakeet, 470 МБ, завантажується один раз', m.here || m.part != null ? '' : btn('Завантажити', 'download', 'data-a="earsmodel"'), 'parakeet завантажити'))
      + (delay.last ? row('Затримка на цьому комп’ютері', `${delay.first ? `Перше слово за ${s(delay.first)}, ` : ''}кінець за ${s(delay.last)}. Остання диктовка`, '', 'швидкість мікрофон') : '')
      + row('Перевірка розпізнавання', 'Скайнет сам скаже фразу і розбере її', btn('Перевірити', 'mic', 'data-a="stttest"'), 'мікрофон тест')
      + cloud.map((c) => row(`${esc(c.name)} для розпізнавання`, c.connected ? 'ключ є' : 'хмарний, потрібен ключ', btn(c.connected ? 'Прибрати ключ' : 'Додати ключ', 'key-round', `data-cloud="${c.id}" data-on="${c.connected}"`), 'ключ мікрофон')).join('');
  },
  wake: async () => (await import('../phone/wake.js')).rows(), // only on the phone
  me: () => {
    const sw = (key, off) => `<label class="sw"><input type="checkbox" data-ears="${key}" ${ears.set[key] && !off ? 'checked' : ''} ${off ? 'disabled' : ''}><i></i></label>`, w = ears.wake;
    return row('Чути тільки мене', 'Звук відео, музики та ігор з цього комп’ютера відкидається', sw('only_me'), 'фон чужий голос інші програми колонки')
      + row('Мій голос', ears.me ? 'Знаю. Чужих людей поруч теж не слухаю' : 'Скажи чотири речення, і я впізнаватиму тебе серед інших', `${ears.me ? btn('Забути', 'x', 'data-a="forgetme"') : ''}${btn(ears.me ? 'Ще раз' : 'Познайомитись', 'mic', 'data-a="learnme"')}`, 'впізнати навчити')
      + row('Прокидатись від фрази', w.error || (ears.set.wake ? (w.ready ? 'Чекаю на фразу. Мікрофон увімкнений, звук нікуди не йде і не зберігається' : 'Готуюсь слухати…') : 'Скажеш фразу, і почнеться голосова розмова'), sw('wake'), 'скайнет прокидайся активація голосом')
      + row('Фраза', w.recorded && !w.own ? 'Записана твоїм голосом' : `«${esc(w.own || ears.set.wake_phrase)}»${w.own ? '. Записана твоїм голосом' : ''}`, `${w.recorded ? btn('Забути', 'x', 'data-a="forgetphrase"') : ''}${btn(w.recorded ? 'Інша' : 'Записати свою', 'mic', 'data-a="takephrase"')}`, 'слова записати голосом своя') 
      + row('Дозволяти голосом', ears.me ? 'Кажеш «дозволяю» замість кнопки. Оплату, надсилання й видалення підтверджуєш рукою' : 'Спершу познайом мене зі своїм голосом', sw('voice_yes', !ears.me), 'усне підтвердження дозвіл');
  },
  ears: () => {
    const go = (id, label) => btn(ears.on.includes(id) ? 'Стоп' : label, ears.on.includes(id) ? 'square' : '', `data-ears-job="${id}"`), k = (x) => `<kbd>Ctrl Alt ${x}</kbd>`;
    const pick = (key, list) => `<div class="seg">${list.map(([v, n]) => `<button type="button" data-ears="${key}" data-v="${v}" aria-pressed="${ears.set[key] === v}">${n}</button>`).join('')}</div>`;
    return row('Субтитри', 'Поверх будь-якої програми', k('C') + go('captions', 'Увімкнути'), 'титри лекція відео')
      + row('Переклад субтитрів', '', select('data-ears="translate"', ears.set.translate, [['', 'Без перекладу'], ['uk', 'Українською'], ['en', 'Англійською'], ['pl', 'Польською'], ['de', 'Німецькою']]), 'мова')
      + row('Де субтитри', '', pick('place', [['bottom', 'Знизу'], ['top', 'Згори']]), 'місце')
      + row('Розмір субтитрів', '', pick('size', [['small', 'Малі'], ['normal', 'Звичайні'], ['big', 'Великі']]), 'шрифт')
      + row('Запис', 'Созвон або лекція, потім підсумок', k('R') + go('record', 'Записати'), 'дзвінок зустріч')
      + row('Мій голос у записі', '', `<label class="sw"><input type="checkbox" data-ears="mic" ${ears.set.mic ? 'checked' : ''} ${ears.record ? 'disabled' : ''}><i></i></label>`, 'мікрофон')
      + row('Диктування', 'Друкує голосом, де стоїть курсор', k('D') + go('dictate', 'Диктувати'), 'друкувати')
      + row('Розмова', 'Говориш з агентом, що б не було відкрито', k('A'), 'голос агент')
      + row('Зона агента', 'Обведи місце на екрані, і відповідь з’явиться поруч', k('Z'), 'скріншот екран')
      + row('Записи', 'Созвони, лекції й відео з підсумками', btn('Відкрити', 'film', 'data-a="records"'), 'підсумок відео');
  },
  perm: async () => {
    const p = await api('/agent/permissions');
    const modes = `<div class="seg">${[['ask', 'Питати перед дією'], ['smart', 'Питати тільки про ризиковане']].map(([k, n]) => `<button type="button" data-perm="${k}" aria-pressed="${p.mode === k}">${n}</button>`).join('')}</div>`;
    return row('Дозвіл', 'Оплата, надсилання й видалення питаються завжди', modes, 'питати підтвердження');
  },
  folders: async () => {
    const f = await api('/agent/folders');
    if (!f.available) return '<p class="muted">Пошук файлів вимкнений у цій збірці.</p>';
    return f.folders.map((x) => row(esc(x.name), esc(x.path), `<label class="sw"><input type="checkbox" data-folder="${esc(x.path)}" ${x.on ? 'checked' : ''}><i></i></label>`, 'тека папка пошук')).join('')
      + row('Ще одна тека', '', btn('Додати', 'folder', 'data-a="addfolder"'), 'тека папка');
  },
  access: async () => {
    const a = await api('/agent/access');
    return row('Коли теку не чіпали', a.mode === 'all' ? 'Відкрито все, крім того, що праворуч' : 'Відкрито лише те, що ліворуч', `<div class="seg">${[['all', 'Всюди'], ['only', 'Тільки вибрані']].map(([k, n]) => `<button type="button" data-access="${k}" aria-pressed="${a.mode === k}">${n}</button>`).join('')}</div>`, 'доступ')
      + row('Термінал', 'Чи можна запускати команди, коли є закриті теки', `<label class="sw"><input type="checkbox" data-a="terminal" ${a.terminal ? 'checked' : ''}><i></i></label>`, 'команди powershell');
  },
  providers: async () => {
    const all = await api('/providers'), auto = all.filter((p) => p.auto), on = auto.filter((p) => p.connected).length;
    const one = (p) => row(esc(p.name), esc(p.connected && !p.builtin ? 'підключено' : p.note || 'не підключено'), p.builtin ? (p.connected ? '' : btn('Акаунт', 'user', 'data-go-tab="account"'))
      : (p.auto && !p.connected ? btn('Взяти ключ', 'arrow-up-right', `data-getkey="${esc(p.base_url)}"`) : '') + btn(p.connected ? 'Від’єднати' : p.auto ? 'Вставити' : 'Підключити', p.connected ? 'x' : 'plug', `data-prov="${p.id}" data-on="${p.connected}" data-key="${p.key_required}"`, !p.connected), `модель ключ${p.auto ? ' авто безкоштовно' : ''}`);
    const list = (l) => l.map(one).join('');
    return `${list(all.filter((p) => p.builtin))}${auto.length ? `<h3>Авто, безкоштовно</h3><p class="muted" data-words="авто безкоштовно роутер">Скайнет сам вибирає модель серед твоїх безкоштовних ключів, а на ліміті бере наступну. ${on ? `Підключено ${on} з ${auto.length}. Вибери «Авто» в чаті.` : 'Досить одного ключа, картка не потрібна.'} Якщо на ключі ввімкнена оплата, сервіс може брати гроші.</p>${list(auto)}<h3>Інші моделі</h3>` : ''}${list(all.filter((p) => !p.builtin && !p.auto))}`;
  },
  telegram: async () => {
    const t = await api('/integrations/telegram');
    const hint = t.connected ? `Бот ${esc(t.bot || '')}${t.claim_code ? `. Напиши боту код ${esc(t.claim_code)}, щоб він слухав тільки тебе` : ''}` : 'Пиши Скайнету з телефона через свого бота. Токен дає @BotFather';
    return row('Telegram', hint, btn(t.connected ? 'Від’єднати' : 'Підключити', 'send', `data-a="telegram" data-on="${t.connected}"`, !t.connected), 'бот телефон месенджер');
  },
  about: async () => {
    const team = () => row('Розробники', 'Команда DevOops', '', 'автор розробник devoops');
    const [h, c] = await Promise.all([api('/health'), api('/capabilities')]);
    if (host.phone) return await (await import('../phone/update.js')).about() + team() + `<p class="muted">${esc(c.note)}</p>`;
    const u = await check(true);
    return row('Версія', `${esc(short(h.version))}. ${u.latest ? `Є нова: ${esc(short(u.latest))}` : u.error || 'Це найновіша'}`, u.latest ? btn('Оновити', 'download', 'data-a="update"', true) : btn('Перевірити', 'refresh-cw', 'data-a="checkupdate"'), 'версія оновити оновлення')
      + row('Ранні оновлення', 'Нова версія приходить тобі першою, ще до всіх. У ній можуть бути помилки', btn(u.early ? 'Увімкнено' : 'Увімкнути', u.early ? 'check' : 'rocket', `data-a="early" data-on="${!!u.early}"`, !u.early), 'бета ранні оновлення тест')
      + team()
      + row('Ядро', `модель ${esc(h.model || 'не вибрана')}`, btn('Що вміє', 'info', 'data-a="can"'))
      + (c.note ? `<p class="muted">${esc(c.note)}</p>` : '');
  },
};

/** A folder chosen by walking through the computer. */
export function pickFolder(done) {
  sheet('Вибери теку', (b, close) => {
    let here = null;
    const go = async (path) => {
      try { here = await api(`/agent/access/dirs?path=${encodeURIComponent(path)}`); } catch (e) { return toast(e.message); }
      b.innerHTML = `<p class="muted">${esc(here.path)}</p>${btn('Вибрати цю теку', 'check', 'data-x="ok"', true)}<div class="dirlist">
        ${here.parent ? `<button type="button" class="row" data-to="${esc(here.parent)}">${icon('chevron-up', 18)}<span>Вище</span></button>` : ''}
        ${here.drives.map((d) => `<button type="button" class="row" data-to="${esc(d)}">${icon('monitor', 18)}<span>${esc(d)}</span></button>`).join('')}
        ${here.dirs.map((n) => `<button type="button" class="row" data-to="${esc(`${here.path.replace(/[\\/]$/, '')}${here.path.includes('\\') ? '\\' : '/'}${n}`)}">${icon('folder', 18)}<span>${esc(n)}</span></button>`).join('')}</div>`;
    };
    b.onclick = (e) => {
      const x = e.target.closest('button'); if (!x) return;
      if (x.dataset.to) go(x.dataset.to);
      else if (x.dataset.x) { close(); done(here.path); }
    };
    go('');
  });
}

/** The person says a few sentences, and after that their voice is told from others. */
const SENTENCES = ['Скайнет, це я, запам’ятай, будь ласка, мій голос.', 'Сьогодні гарний день, щоб зробити щось цікаве.', 'Увімкни музику тихіше і покажи мої справи на завтра.', 'Коли я говорю, слухай мене, а не те, що грає поруч.'];
const MEET = { got: 'Добре. Тепер наступне', short: 'Закоротко, скажи речення ціле', other: 'Схоже, говорив хтось інший. Скажи ще раз' };
function meet() {
  sheet('Познайомимось', (b, close) => {
    b.innerHTML = `<div class="meet"><p class="muted">Прочитай уголос. Краще, щоб поруч було тихо</p><b></b><div class="meet-bar">${SENTENCES.map(() => '<i></i>').join('')}</div><small>Готую мікрофон…</small></div>`;
    const line = $('b', b), note = $('small', b), step = (n) => { line.textContent = SENTENCES[n] || ''; $$('.meet-bar i', b).forEach((x, i) => { x.className = i < n ? 'done' : i === n ? 'now' : ''; }); };
    let heard = false;
    step(0);
    const stop = attend('learn', {
      level: (v) => { if (!heard) { heard = true; note.textContent = 'Слухаю'; } $('.now', b)?.style.setProperty('--v', Math.min(1, v * 12)); },
      news: (m) => { step(m.have); if (m.what === 'done') { stop(); toast('Тепер я знаю твій голос'); close(); } else note.textContent = MEET[m.what] || ''; },
      over: (error) => { if (error) note.textContent = error; },
    });
    b.closest('dialog').addEventListener('close', () => stop());
  });
}

/** One press, one phrase, and it is remembered. */
const TAKE = { short: 'Не розчув. Скажи ще раз', long: 'Задовго. Досить одного слова або кількох', unlike: 'Це не схоже на першу. Скажи ту саму фразу', other: 'Схоже, говорив хтось інший. Скажи ще раз' };
function takePhrase() {
  sheet('Твоя фраза', (b, close) => {
    b.innerHTML = '<div class="meet"><p class="muted">Скажи фразу, від якої я прокидатимусь. Можна й одне слово</p><b></b><div class="meet-bar"><i></i><i></i><i></i></div><small>Готую мікрофон…</small></div>';
    const line = $('b', b), note = $('small', b);
    let heard = false, n = 0;
    const bars = $$('.meet-bar i', b), mark = () => bars.forEach((x, i) => { x.className = i < n ? 'done' : i === n ? 'now' : ''; });
    mark();
    const stop = attend('phrase', {
      level: (v) => { if (!heard) { heard = true; note.textContent = 'Слухаю'; } $('.now', b)?.style.setProperty('--v', Math.min(1, v * 12)); },
      news: (m) => {
        if (TAKE[m.what]) { note.textContent = TAKE[m.what]; return; }
        n += 1; mark();
        if (m.text) line.textContent = `«${m.text}»`;
        note.textContent = m.what === 'done' ? 'Готово. Закрий і скажи її' : 'Запам’ятав. Скажи ще раз, і впізнаватиму краще';
        if (m.what === 'done') stop();
      },
      over: (error) => { if (error) note.textContent = error; },
    });
    b.closest('dialog').addEventListener('close', () => stop());
  });
}

export const settings = { mount(main) {
  let page = '', alive = true, tried = '', tryAt = 0;
  const view = () => $('.view', main);
  async function fill(name) {
    if (!alive) return;
    const boxes = () => $$(`[data-slot="${name}"]`, main);
    if (!boxes().length) return;
    if (!host.real) return boxes().forEach((b) => { b.innerHTML = '<p class="muted">Це працює в додатку на ноутбуці.</p>'; });
    try { const html = await FILL[name](); if (alive) boxes().forEach((b) => { b.innerHTML = html; }); }
    catch (e) { if (alive) boxes().forEach((b) => { b.innerHTML = `<p class="err">${esc(e.message)}</p>`; }); }
    glide();
  }
  const spots = new Map(), glide = () => slide($$('.seg', main), spots);
  const jelly = () => getComputedStyle(document.documentElement).getPropertyValue('--jelly').trim() || 'ease-out';
  /** Rows of a freshly opened page float up one after another. */
  function enter() {
    if (calm()) return;
    $$('.view .sec>*', main).forEach((n, i) => n.animate([{ opacity: 0, transform: 'translateY(16px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 520, delay: 90 + Math.min(i, 14) * 35, easing: jelly(), fill: 'backwards' }));
  }
  /** The chosen tile grows into its page; going back, the page settles into the tile again. */
  function open(k) {
    const from = $(`.stile[data-page="${k}"]`, main)?.getBoundingClientRect();
    page = k; main.scrollTop = 0; body();
    const sec = $('.sec', main);
    if (!from || !sec || calm()) return;
    const to = sec.getBoundingClientRect(), h = Math.min(to.height, main.clientHeight);
    sec.animate([{ transformOrigin: '0 0', transform: `translate(${from.left - to.left}px,${from.top - to.top}px) scale(${from.width / to.width},${from.height / h})`, opacity: .2 }, { transformOrigin: '0 0', transform: 'none', opacity: 1 }], { duration: 560, easing: jelly() });
  }
  function home() {
    const was = page;
    page = ''; main.scrollTop = 0; body();
    const t = $(`.stile[data-page="${was}"]`, main);
    if (t && !calm()) t.animate([{ transform: 'scale(1.35)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 520, easing: jelly() });
    t?.focus({ preventScroll: true });
  }
  function body(keepScroll) {
    const top = main.scrollTop, shown = PAGES.filter((p) => p[0] === page);
    const crumb = $('.crumb', main);
    crumb.hidden = !page;
    $('b', crumb).textContent = PAGES.find((p) => p[0] === page)?.[1] || '';
    if (!shown.length) { view().innerHTML = tiles(); heads(view()); return; }
    view().innerHTML = shown.map(([k]) => `<section class="sec box" data-sec="${k}">${VIEW[k]()}</section>`).join('');
    $$('[data-slot]', view()).forEach((s) => fill(s.dataset.slot));
    boards(); faces(); isleStage(view());
    glide();
    if (keepScroll) main.scrollTop = top; else enter();
  }
  const redraw = () => body(true);
  const faces = () => $$('[data-mini]', view()).forEach((c) => drawClock(c, c.dataset.mini, false));
  function boards() {
    $$('[data-board]', view()).forEach((b) => {
      const k = b.dataset.board;
      const made = k === 'folders' ? folderBoard(b, { pickFolder, changed: () => fill('access') }) : k === 'tools' ? toolBoard(b) : k === 'quick' ? quickBoard(b, { flows: flows.all }) : k === 'pet' ? petBoard(b) : keyBoard(b, { flows: flows.all() });
      if (k === 'keys') loadBinds(flows.all);
      made?.catch?.((e) => { b.innerHTML = `<p class="err">${esc(e.message)}</p>`; });
    });
  }
  const sized = new ResizeObserver(() => glide());
  const wanted = () => { const want = sessionStorage.getItem('sk-settings'); sessionStorage.removeItem('sk-settings'); if (alive && want) open(want); };
  setTimeout(wanted, 60);
  const attempt = async (fn, slotName) => { try { await fn(); } catch (e) { toast(e.message); } if (slotName) fill(slotName); };

  main.innerHTML = `<div class="page settings">${head('Налаштування')}<div class="crumb" hidden><button type="button" class="btn" data-home>${icon('arrow-left', 17)}Усі</button><b></b></div><div class="view"></div></div>`;
  main.onkeydown = (e) => { if (e.key === 'Escape' && page && !e.target.matches('input,textarea,select')) home(); };

  const file = (accept, use) => { const f = document.createElement('input'); f.type = 'file'; f.accept = accept; f.onchange = () => f.files[0] && use(f.files[0]); f.click(); };
  const photo = () => file('image/*', async (f) => { try { if (!setScene({ name: 'photo', photo: await shrinkImage(f, 1920) })) toast('Фото завелике, збережеться лише до закриття'); redraw(); } catch { toast('Це фото не відкрилося'); } });
  const access = async (change) => { const a = await api('/agent/access'); change(a); await api('/agent/access', 'PUT', { mode: a.mode, allowed: a.allowed, blocked: a.blocked, terminal: a.terminal }); };

  const act = {
    classic: () => { location.href = '/ui/index.html'; },
    bell: () => beep(),
    say: () => speak('Привіт! Я Скайнет. Так звучить мій голос.'),
    photo,
    addfolder: () => pickFolder((path) => attempt(async () => { const f = await api('/agent/folders'); await api('/agent/folders', 'PUT', { paths: [...f.folders.filter((x) => x.on).map((x) => x.path), path] }); }, 'folders')),
    telegram: async (b) => {
      if (b.dataset.on === 'true') return attempt(() => api('/integrations/telegram', 'DELETE'), 'telegram');
      const token = await ask('Токен бота', '', 'Встав токен від @BotFather', 'Підключити');
      if (token) attempt(() => api('/integrations/telegram', 'PUT', { token }), 'telegram');
    },
    locknow: () => lock(),
    update: () => offer(),
    checkupdate: () => fill('about'),
    early: (b) => attempt(() => api('/update/early', 'POST', { on: b.dataset.on !== 'true' }), 'about'),
    pinon: () => sheet('Код на вхід', (b, close) => {
      b.innerHTML = `<p>Від 4 до 12 знаків.</p><form><input class="field" type="password" name="a" placeholder="Код" minlength="4" maxlength="12" autocomplete="off" required><input class="field" type="password" name="b" placeholder="Ще раз" maxlength="12" autocomplete="off" required><button type="submit" class="btn main">Поставити</button></form><p class="err"></p>`;
      $('form', b).onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target.elements;
        if (f.a.value !== f.b.value) { $('.err', b).textContent = 'Коди не однакові'; return; }
        const spare = await setPin(f.a.value);
        b.innerHTML = `<p>Запиши запасний код. Він відчинить Скайнет, якщо забудеш свій. Більше я його не покажу.</p><pre class="codes">${spare}</pre>${btn('Записав', 'check', 'data-x', true)}`;
        $('[data-x]', b).onclick = close;
        redraw();
      };
    }),
    pinoff: async () => {
      const code = await ask('Прибрати замок', '', 'Твій код або запасний', 'Прибрати');
      if (code === null) return;
      if (await removePin(code)) redraw(); else toast('Не той код');
    },
    records: openRecords,
    learnme: () => meet(),
    takephrase: () => takePhrase(),
    forgetphrase: () => api('/ears/phrase', 'DELETE').catch((e) => toast(e.message)),
    forgetme: () => api('/ears/me', 'DELETE').catch((e) => toast(e.message)),
    ownvoice: () => api('/voice/own', 'POST').then(() => setTimeout(() => fill('ownvoice'), 300)).catch((e) => toast(e.message)),
    earsmodel: () => api('/ears/model', 'POST').catch((e) => toast(e.message)),
    stttest: async (b) => {
      b.disabled = true; b.textContent = 'Перевіряю…';
      try { const r = await api('/voice/engine/test', 'POST'); toast(r.ok ? `Почув: «${r.text}» за ${(r.ms / 1000).toFixed(1)} с` : `Не вийшло: ${r.error || r.text}`); } catch (e) { toast(e.message); }
      fill('stt');
    },
    can: async () => {
      try { const c = await api('/capabilities'); sheet('Що вміє Скайнет', (b) => { b.innerHTML = c.can.map((x) => `<div class="row"><span><b>${esc(x.title)}</b><small>${esc(x.what)}</small></span></div>`).join(''); }); }
      catch (e) { toast(e.message); }
    },
    export: () => {
      const all = store.dump(); delete all.sync;
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(all)], { type: 'application/json' }));
      a.download = `skynet-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast('Копію збережено в «Завантаженнях»');
    },
    import: () => file('.json,application/json', async (f) => {
      let data;
      try { data = JSON.parse(await f.text()); if (!data || typeof data !== 'object' || !Object.values(data).every((v) => typeof v === 'string')) throw new Error(); } catch { return toast('Це не копія Скайнета'); }
      sheet('Замінити все копією?', (b) => { b.innerHTML = `<p>Те, що є зараз, зникне.</p>${btn('Замінити', 'upload', 'data-x', true)}`; $('[data-x]', b).onclick = () => attempt(async () => { await replaceAll(data); location.reload(); }); });
    }),
    reset: () => { resetPrefs(); redraw(); toast('Повернув як було'); },
    wipe: () => sheet('Стерти все?', (b, close) => {
      b.innerHTML = `<p>Чати, нотатки, віджети й налаштування зникнуть назавжди. Акаунт, справи, пам’ять агента і сценарії лишаться.</p><div class="chips-row">${btn('Стерти', 'trash-2', 'data-x="yes"', true)}${btn('Ні', 'x', 'data-x="no"')}</div>`;
      b.onclick = (e) => { const x = e.target.closest('[data-x]')?.dataset.x; if (x === 'no') close(); else if (x) attempt(async () => { await replaceAll({}); location.reload(); }); };
    }),
  };

  main.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (b.closest('[data-board]')) return;
    if (d.clock) { store.set('home', { ...(store.get('home', null) || fresh()), face: d.clock }); $$('[data-clock]', main).forEach((x) => x.setAttribute('aria-pressed', x.dataset.clock === d.clock)); }
    else if (d.page) open(d.page);
    else if (d.home !== undefined) home();
    else if (d.pageGo) open(d.pageGo);
    else if (d.goTab) openTab(d.goTab);
    else if (d.pref) { setPref(d.pref, JSON.parse(d.v)); if (d.pref === 'clicks' || d.pref === 'clickVol') click(); redraw(); }
    else if (d.accent !== undefined) { setPref('accent', d.accent); if (!d.accent) setScene({}); redraw(); }
    else if (d.scene === 'photo') { if (scene.photo && scene.name !== 'photo') { setScene({ name: 'photo' }); redraw(); } else photo(); }
    else if (d.scene) { setScene({ name: d.scene }); redraw(); }
    else if (d.move) {
      const order = pref('sideOrder').length ? [...pref('sideOrder')] : sections().map((s) => s[0]);
      sections().forEach(([id]) => { if (!order.includes(id)) order.push(id); });
      const i = order.indexOf(d.move), j = i + +d.by;
      if (j >= 0 && j < order.length) { [order[i], order[j]] = [order[j], order[i]]; setPref('sideOrder', order); redraw(); }
    }
    else if (d.ears && d.v) ears.choose({ [d.ears]: d.v });
    else if (d.earsJob) { b.disabled = true; await (ears.on.includes(d.earsJob) ? ears.off(d.earsJob) : ears.start(d.earsJob)); b.disabled = false; }
    else if (d.perm) attempt(() => api('/agent/permissions', 'PUT', { mode: d.perm }), 'perm');
    else if (d.access) attempt(() => access((a) => { a.mode = d.access; }), 'access');
    else if (d.pick) pickFolder((path) => attempt(() => access((a) => { a[d.pick] = [...new Set([...a[d.pick], path])]; }), 'access'));
    else if (d.unlist) attempt(() => access((a) => { a[d.unlist] = a[d.unlist].filter((p) => p !== d.path); }), 'access');
    else if (d.cloud) {
      if (d.on === 'true') attempt(() => api(`/voice/cloud/${d.cloud}`, 'DELETE'), 'stt');
      else { const key = await ask('Ключ API', '', 'Встав ключ', 'Зберегти'); if (key) attempt(() => api(`/voice/cloud/${d.cloud}`, 'PUT', { key }), 'stt'); }
    }
    else if (d.lang) {
      if (d.lang !== store.get('lang', 'uk')) { store.set('lang', d.lang); await flush(); location.reload(); }
    }
    else if (d.getkey) openUrl(d.getkey);
    else if (d.prov) {
      if (d.on === 'true') attempt(() => api(`/providers/${d.prov}`, 'DELETE'), 'providers');
      else {
        const key = d.key === 'true' ? await ask('Ключ провайдера', '', 'Встав ключ', 'Підключити') : '';
        if (key !== null) attempt(async () => { await api(`/providers/${d.prov}`, 'PUT', { api_key: key }); toast('Підключено'); }, 'providers');
      }
    }
    else if (d.a) act[d.a]?.(b);
  };
  main.onpointerover = (e) => { // the island shows at once what the row under the cursor is about
    const what = e.target.closest('[data-try]')?.dataset.try || ''; if (what !== tried) { tried = what; clearTimeout(tryAt); tryAt = setTimeout(() => emit('isle-try', what), what ? 220 : 0); }
  };
  main.oninput = (e) => {
    const t = e.target, d = t.dataset;
    if (t.closest('[data-board]')) return;
    if (t.type === 'range') {
      t.style.setProperty('--v', `${(t.value - t.min) / (t.max - t.min) * 100}%`);
      t.nextElementSibling.textContent = `${t.value}${d.num === 'chatSize' ? '' : '%'}`;
    }
    if (d.num) setPref(d.num, +t.value);
    else if (d.level) levels.set(d.level, +t.value);
    else if (d.a === 'dim') { setScene({ dim: +t.value }); $('.live .dim', main) && ($('.live .dim', main).style.opacity = t.value / 100); }
    else if (d.a === 'persona') store.set('persona', t.value);
    else if (t.hasAttribute('data-accent-pick')) setPref('accent', t.value);
  };
  main.onchange = (e) => {
    const t = e.target, d = t.dataset;
    if (d.ears) ears.choose({ [d.ears]: t.type === 'checkbox' ? t.checked : t.value });
    else if (t.type === 'checkbox' && d.pref) { setPref(d.pref, t.checked); if (d.pref.startsWith('isle')) isleStage(view()); }
    else if (d.str) { setPref(d.str, t.value); if (d.str === 'voice' && t.value !== 'off') speak('Тепер я звучу так.'); }
    else if (d.show) setPref('sideHidden', t.checked ? pref('sideHidden').filter((x) => x !== d.show) : [...pref('sideHidden'), d.show]);
    else if (d.a === 'bgmotion') setScene({ motion: t.checked });
    else if (d.a === 'evening') { evening.set(t.checked ? { volume: levels.get('volume'), warmth: levels.get('warmth') } : null); redraw(); }
    else if (d.a === 'eveningat') { if (t.value) evening.setAt(t.value); }
    else if (d.a === 'city') weather.setCity(t.value);
    else if (d.a === 'chatmodel') store.set('model', t.value);
    else if (d.a === 'terminal') attempt(() => access((a) => { a.terminal = t.checked; }), 'access');
    else if (d.folder) attempt(() => api('/agent/folders', 'PUT', { paths: $$('[data-folder]', view()).filter((x) => x.checked).map((x) => x.dataset.folder) }), 'folders');
    else if (t.hasAttribute('data-accent-pick')) redraw();
  };
  body();
  sized.observe(view());
  const offHost = on('host', redraw), offEars = on('ears', () => { fill('me'); fill('stt'); fill('ears'); }), offVoice = on('own-voice', () => fill('ownvoice')), offPage = on('settings-page', wanted), off = () => { offPage(); offHost(); offEars(); offVoice(); };
  return () => { alive = false; sized.disconnect(); off(); main.onpointerover = main.onclick = main.oninput = main.onchange = main.onkeydown = null; };
} };
