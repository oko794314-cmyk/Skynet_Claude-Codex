// Everything about this window the agent may set for the person: one table with names people use, allowed values, and
// how to read and write each one. A new choice in prefs.js appears here by itself. Permissions, folders, keys, accounts
// and erasing data are left out on purpose: only the person changes those.
import { CLICKS } from './click.js';
import * as prefs from './prefs.js';
import { store, emit, clamp } from './lib.js';
import { scene, setScene, SCENES } from './scene.js';
import { levels, evening } from './sound.js';
import { weather, CITIES } from './weather.js';
import { sections } from './shell.js';
import { api } from './host.js';
import { VOICES } from './voice.js';

const { pref, setPref, DEFAULTS } = prefs;
const low = (x) => String(x ?? '').trim().toLowerCase().replace(/[’ʼ]/g, "'");
const YES = /^(1|true|так|on|yes|увімк|ввімк|вмик|включ|покаж)/i, NO = /^(0|false|ні|no|off|вимк|виключ|прибер|схов|без)/i;

// the agent could hide the island and leave the person no way back: it only explains where the switch is
const OWN = 'це вмикає й вимикає лише людина. Поясни їй: Налаштування → Острівець → «Де показувати»';

// name, words people say, and for choices {value: name}
const P = { clickVol: 'Гучність натискань', clicks: { name: 'Звук натискання кнопок', words: 'клік клацання', of: Object.fromEntries(CLICKS) },
  accent: { name: 'Колір кнопок', words: 'акцент кольор', type: 'color' },
  textSize: { name: 'Розмір усього', words: 'масштаб шрифт тексту інтерфейс додаток більше', min: 80, max: 150, step: 10, unit: '%' },
  motion: { name: 'Анімації', words: 'рух анімація', of: { full: 'всі', less: 'менше', off: 'без' } },
  glass: { name: 'Щільність бічної панелі', words: 'прозорість скло', min: 55, max: 100, step: 10, unit: '%' },
  dots: { name: 'Зірки й сніг', words: 'крапки сніг' },
  sideRight: { name: 'Панель справа', words: 'бокова сторона меню', of: { false: 'зліва', true: 'справа' } },
  sideOrder: { name: 'Порядок розділів у панелі', words: 'меню', type: 'sections' },
  sideHidden: { name: 'Сховані розділи панелі', words: 'прибрати приховані розділ меню', type: 'sections' },
  start: { name: 'Що відкривати при запуску', words: 'старт перша вкладка', of: { last: 'де закрив', home: 'Головна', chat: 'Чат', notes: 'Нотатки', flows: 'Сценарії', morning: 'Ранок', music: 'Музика' } },
  deskIsle: { name: 'Острівець поверх усіх програм', words: 'робочий стіл сховай прибери вимкни', own: OWN },
  stay: { name: 'Працювати без вікна', words: 'трей закрити хрестик острівець', own: OWN },
  isle: { name: 'Острівець', words: 'завжди показувати сховай прибери вимкни', own: OWN },
  isleClock: { name: 'Годинник в острівці', words: 'час' }, isleSeconds: { name: 'Секунди в острівці', words: 'час' },
  isleWeather: { name: 'Погода в острівці', words: 'температура' }, isleBattery: { name: 'Батарея в острівці', words: 'заряд' },
  musicSelf: { name: 'Музика вмикається сама', words: 'автоматично без питання режим гра плеєр', of: { false: 'спершу питає', true: 'сама' } }, musicTab: { name: 'Музика у вкладці SoundCloud', words: 'браузер плеєр де грати' },
  hotkeys: { name: 'Швидкі клавіші', words: 'комбінації' },
  voice: { name: 'Голос Скайнета', words: 'озвучка', of: Object.fromEntries(VOICES.map(([id, name]) => [id, name.toLowerCase()])) },
  beeps: { name: 'Звуки таймера й нагадувань', words: 'сигнал' }, reminders: { name: 'Нагадування про справи', words: 'задачі' },
  quietFrom: { name: 'Тихі години з', words: 'не турбувати ніч', type: 'time' }, quietTo: { name: 'Тихі години до', words: 'не турбувати ранок', type: 'time' },
  enterSends: { name: 'Enter надсилає', words: 'клавіша' }, chatSize: { name: 'Розмір тексту в чаті', words: 'шрифт чат', min: 13, max: 22, step: 1 },
  chatWidth: { name: 'Ширина розмови', words: 'чат широкий', of: { normal: 'звична', wide: 'на все вікно' } },
  chatTimes: { name: 'Час під повідомленнями', words: 'чат година' }, readAloud: { name: 'Читати відповіді вголос', words: 'озвучувати' },
  hour12: { name: 'Формат часу', words: 'годинник', of: { false: '24 години', true: '12 годин' } },
  weekStart: { name: 'Перший день тижня', words: 'календар', of: { 1: 'понеділок', 0: 'неділя' } },
  isleShapes: { name: 'Живі форми острівця', words: 'анімація крапля' }, isleEyes: { name: 'Очі острівця', words: 'маскот курсор' },
  isleSize: { name: 'Розмір острівця', words: 'масштаб', of: { small: 'малий', normal: 'звичний', big: 'великий' } },
  isleFace: { name: 'Персонаж острівця', words: 'маскот обличчя хто живе', of: { sky: 'Скай', eyes: 'очі', moon: 'місяць', owl: 'сова', shroom: 'гриб', cactus: 'кактус', lamp: 'лампа', cloud: 'хмарка' } },
  isleColor: { name: 'Колір острівця', words: 'фон тема світлий темний', of: { app: 'за фоном', black: 'чорний', plum: 'сливовий', sea: 'морський', forest: 'лісовий', wine: 'винний', light: 'світлий' } },
  isleLiquid: { name: 'Рідкий край острівця', words: 'хвилі краплі анімація біт' }, isleGames: { name: 'Острівець лишається в іграх', words: 'гра ігри показувати поверх гри' }, isleFull: { name: 'Острівець ховається на весь екран', words: 'гра фільм повний екран' },
  isleMini: { name: 'Маленький плеєр при наведенні', words: 'острівець музика' }, isleLyrics: { name: 'Слова пісні в острівці', words: 'музика текст караоке' },
  isleTab: { name: 'Що відкриває острівець', words: 'вкладка', of: { home: 'Головну', last: 'останню вкладку' } },
  isleHome: { name: 'Головна острівця', type: 'skip' },
  pet: { name: 'Маскот на робочому столі', words: 'маскот пет персонаж улюбленець гуляє сховай' }, petTalk: { name: 'Маскот підказує', words: 'маскот бульбашка говорить' },
  petStay: { name: 'Маскот сидить на місці', words: 'маскот не ходити гуляти' }, petMenu: { name: 'Клік по маскоту відкриває швидке меню', words: 'маскот меню клік' }, petName: { name: 'Ім’я маскота', words: 'маскот пет звати', type: 'text', max: 20 }, petSize: { name: 'Розмір маскота', words: 'маскот масштаб', of: { s: 'малий', m: 'звичний', l: 'великий' } },
  autoScene: { name: 'Фон за часом доби', words: 'авто ранок день вечір ніч' }, chatChime: { name: 'Звук, коли відповідь готова', words: 'сигнал' },
  breakEvery: { name: 'Нагадувати про перерву', words: 'відпочинок помодоро очі', of: { 0: 'ні', 25: '25 хв', 45: '45 хв', 60: '60 хв' } },
  greet: { name: 'Вітатися вранці', words: 'привітання' },
  remindBefore: { name: 'Попередити заздалегідь', words: 'нагадування раніше до справи', of: { 0: 'ні', 5: '5 хв', 10: '10 хв', 30: '30 хв' } },
  snow: { name: 'Сніг на екрані', words: 'сніжок новий рік новорічний зима приколюха робочий стіл', of: { off: 'вимкнено', winter: 'взимку', always: 'завжди' } },
  snowAmount: { name: 'Скільки снігу', words: 'сніжок хуртовина', of: { light: 'трохи', normal: 'звично', storm: 'хуртовина' } },
  snowOver: { name: 'Сніг над розгорнутими вікнами', words: 'сніжок заважає' },
  snowPlay: { name: 'Гра зі снігом', words: 'сніжки сніговик ліпити кидати катати' },
  learnMe: { name: 'Скайнет вивчає мене', words: 'запам\'ятовувати пам\'ять факти звички смаки' },
  proactive: { name: 'Скайнет сам підказує', words: 'проактивність підказки ініціатива' },
};
const MINE = { // choices that live outside prefs
  scene: { name: 'Фон', words: 'тема картинка шпалери', of: Object.fromEntries(Object.entries(SCENES).map(([k, s]) => [k, s[0]])), get: () => scene.name, set: (v) => setScene({ name: v }) },
  dim: { name: 'Затемнення фону', words: 'темніше яскравість', min: 0, max: 70, step: 10, unit: '%', get: () => scene.dim || 0, set: (v) => setScene({ dim: v }) },
  sceneMotion: { name: 'Фон рухається', words: 'паралакс', type: 'bool', get: () => !!scene.motion, set: (v) => setScene({ motion: v }) },
  volume: { name: 'Гучність', words: 'звук', min: 0, max: 100, step: 10, unit: '%', get: () => levels.get('volume'), set: (v) => levels.set('volume', v) },
  warmth: { name: 'Тепло екрана', words: 'нічне світло синій', min: 0, max: 100, step: 10, unit: '%', get: () => levels.get('warmth'), set: (v) => levels.set('warmth', v) },
  evening: { name: 'Щовечора ці гучність і тепло', words: 'автоматично увечері', type: 'bool', get: () => !!evening.get(), set: (v) => evening.set(v ? { volume: levels.get('volume'), warmth: levels.get('warmth') } : null) },
  eveningAt: { name: 'О котрій вечірні гучність і тепло', words: 'час вечора', type: 'time', get: () => evening.at, set: (v) => evening.setAt(v) },
  city: { name: 'Місто для погоди', words: 'погода', of: Object.fromEntries(Object.keys(CITIES).map((c) => [c, c])), get: () => weather.choice, set: (v) => weather.setCity(v) },
  persona: { name: 'Як Скайнет говорить', words: 'характер тон поведінка стиль', type: 'text', max: 1500, get: () => store.get('persona', ''), set: (v) => store.set('persona', v) },
  model: { name: 'Модель чату', words: 'ші gemini нейромережа', type: 'model', get: () => store.get('model', ''), set: (v) => store.set('model', v) },
};

function all() {
  const out = {};
  for (const [k, was] of Object.entries(DEFAULTS)) {
    const mine = P[k] || { name: k }, of = mine.of || (mine.min == null && prefs.CHOICES?.[k] && Object.fromEntries([prefs.CHOICES[k]].flat().map((v) => [v, String(v)])));
    out[k] = { ...mine, of, type: mine.type || (of ? 'choice' : typeof was === 'boolean' ? 'bool' : typeof was === 'number' ? 'number' : Array.isArray(was) ? 'skip' : 'text'),
      get: () => pref(k), set: (v) => setPref(k, v) };
  }
  for (const [k, m] of Object.entries(MINE)) out[k] = { type: m.of ? 'choice' : 'number', ...m };
  for (const k of Object.keys(out)) if (out[k].type === 'skip') delete out[k];
  return out;
}

const names = (ids) => ids.map((id) => sections().find((s) => s[0] === id)?.[1] || id).join(', ');
function shown(k, v) {
  if (k.type === 'choice') return k.of[v] ?? String(v);
  if (k.type === 'bool') return v ? 'увімкнено' : 'вимкнено';
  if (k.type === 'sections') return names(v) || 'як звично';
  if (v === '' || v == null) return k.type === 'color' ? 'за фоном' : 'не задано';
  return `${k.type === 'text' ? String(v).slice(0, 80) : v}${k.unit || ''}`;
}
const allowed = (k) => k.type === 'choice' ? Object.values(k.of).join(' | ') : k.type === 'bool' ? 'так | ні' : k.min != null ? `${k.min}…${k.max}` : k.type === 'time' ? 'ГГ:ХХ або порожньо'
  : k.type === 'color' ? '#rrggbb або порожньо' : k.type === 'sections' ? `розділи через кому: ${sections().map((s) => s[1]).join(', ')}` : k.type === 'model' ? 'назва підключеної моделі' : 'текст';

const roots = (s) => low(s).split(/[^\p{L}\p{N}']+/u).filter((w) => w.length > 2).map((w) => w.replace(/^вс/, 'ус').slice(0, 5));
/** The setting meant by a key or by its name in any form; several when it is not clear. */
function pick(said) {
  const list = all(), q = low(said);
  const exact = Object.keys(list).find((k) => low(k) === q || low(list[k].name) === q);
  if (exact) return [exact];
  const want = roots(said);
  const scored = Object.entries(list).map(([k, x]) => {
    const n = roots(x.name), w = roots(x.words || '');
    return [k, want.reduce((s, r) => s + (n.includes(r) ? 3 : w.includes(r) ? 2 : 0), 0) - n.length * 0.1];
  }).filter((x) => x[1] > 0.5).sort((a, b) => b[1] - a[1]);
  return scored.length && (scored.length === 1 || scored[0][1] - scored[1][1] >= 1) ? [scored[0][0]] : scored.slice(0, 5).map((x) => x[0]);
}

const bad = (k) => { throw new Error(`«${k.name}»: можна ${allowed(k)}`); };
async function read(k, raw) { // the value in the person's words -> the value the app keeps
  const v = low(raw), now = k.get();
  if (k.type === 'bool') return YES.test(v) ? true : NO.test(v) ? false : bad(k);
  if (k.type === 'choice') {
    const keys = Object.keys(k.of), hit = keys.find((x) => low(x) === v || low(k.of[x]) === v) ?? keys.find((x) => v.length > 2 && (low(k.of[x]).startsWith(v) || v.startsWith(low(k.of[x]))))
      ?? (keys.length === 2 && keys.includes('true') ? (YES.test(v) ? 'true' : NO.test(v) ? 'false' : undefined) : undefined);
    if (hit === undefined) bad(k);
    return typeof now === 'boolean' ? hit === 'true' : typeof now === 'number' ? Number(hit) : hit;
  }
  if (k.type === 'number') {
    const m = v.replace(',', '.').match(/[-+]?\d+(\.\d+)?/), by = k.step || 1;
    const n = m ? (/^[+-]/.test(m[0]) ? now + Number(m[0]) : Number(m[0])) : /більш|вищ|гучніш|тепліш|темніш/.test(v) ? now + by : /менш|нижч|тихіш|холодніш|світліш|дрібн/.test(v) ? now - by : /макс/.test(v) ? k.max : /мін/.test(v) ? k.min : NaN;
    if (Number.isNaN(n)) bad(k);
    if (m && !/^[+-]/.test(m[0]) && k.min != null && (n < k.min || n > k.max)) bad(k);
    return k.min == null ? n : clamp(n, k.min, k.max);
  }
  if (k.type === 'time') { if (!v || NO.test(v) && !/\d:\d/.test(v)) return ''; const m = v.match(/^(\d{1,2})(?::(\d{2}))?$/); return m && +m[1] < 24 && +(m[2] || 0) < 60 ? `${m[1].padStart(2, '0')}:${m[2] || '00'}` : bad(k); }
  if (k.type === 'color') return !v || /фон|авто/.test(v) ? '' : /^#[0-9a-f]{6}$/.test(v) ? v : bad(k);
  if (k.type === 'sections') {
    if (!v || NO.test(v) || /звичн|усі|всі/.test(v)) return [];
    return v.split(',').map((x) => sections().find(([id, n]) => id === x.trim() || low(n) === x.trim())?.[0] ?? bad(k));
  }
  if (k.type === 'model') {
    const list = await api('/models'), hit = list.find((m) => low(m.id) === v || low(m.name) === v) || list.find((m) => low(`${m.id} ${m.name}`).includes(v));
    if (!hit || !v) throw new Error(`Такої моделі не підключено. Є: ${list.map((m) => m.name || m.id).slice(0, 15).join(', ') || 'жодної'}`);
    return hit.id;
  }
  return String(raw ?? '').slice(0, k.max || 200);
}

const past = []; // batches of [key, value before], for «поверни як було»
export const knobs = {
  list(query = '') {
    const l = all(), keys = query ? pick(query) : Object.keys(l);
    return (keys.length ? keys : Object.keys(l)).map((k) => `${l[k].name}: ${shown(l[k], l[k].get())}${l[k].own ? ' (міняє лише людина: Налаштування → Острівець)' : query ? ` (можна: ${allowed(l[k])})` : ''}`).join('\n');
  },
  async put(items) {
    const l = all(), before = [], said = [], failed = [];
    items = items.flatMap((i) => { // «тихі години»: «23-8» sets both ends
      const m = /^(тихі години|quiet.*)$/i.test(String(i.key).trim()) && String(i.value).match(/(\d{1,2}(?::\d{2})?)\D+(\d{1,2}(?::\d{2})?)/);
      return m ? [{ key: 'quietFrom', value: m[1] }, { key: 'quietTo', value: m[2] }] : [i];
    });
    for (const { key, value } of items) {
      const hit = pick(key);
      if (hit.length !== 1) { failed.push(hit.length ? `«${key}»: уточни, є ${hit.map((k) => l[k].name).join(', ')}` : `«${key}»: такого налаштування немає`); continue; }
      const k = l[hit[0]];
      if (k.own) { failed.push(`«${k.name}»: ${k.own}`); continue; }
      try {
        const v = await read(k, value), was = structuredClone(k.get());
        k.set(v);
        if (JSON.stringify(k.get()) !== JSON.stringify(v)) throw new Error(`«${k.name}» не змінилось`);
        before.push([hit[0], was]);
        said.push(`${k.name}: ${shown(k, was)} → ${shown(k, v)}`);
      } catch (e) { failed.push(e.message); }
    }
    if (before.length) { past.push(before); past.splice(0, past.length - 20); emit('knobs'); }
    return { ok: said.length > 0, message: [said.join('; '), failed.length && `Не вийшло: ${failed.join('; ')}`].filter(Boolean).join('. ') };
  },
  undo() {
    const batch = past.pop(), l = all();
    if (!batch) return { ok: false, message: 'Немає чого повертати: я ще нічого не міняв' };
    for (const [k, v] of batch.reverse()) l[k]?.set(v);
    emit('knobs');
    return { ok: true, message: `Повернув: ${batch.map(([k, v]) => `${l[k].name}: ${shown(l[k], v)}`).join('; ')}` };
  },
};
