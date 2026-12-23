// Browser preview only: example data so every screen shows what it is for. Never runs inside the app.
// Imported first in main.js, before the modules that read the storage.
import { store, pad, dayKey } from './lib.js';

const real = !!window.__TAURI__ || location.hash.includes('skapi=') || !!sessionStorage.getItem('skynet.served');
export const demo = !real;

if (demo && !store.get('demo3', false)) {
  store.set('demo3', true);
  const now = Date.now(), at = (daysAgo, h, m) => { const d = new Date(now - daysAgo * 864e5); d.setHours(h, m, 0, 0); return Math.min(d.getTime(), now - 60e3); };
  if ((store.get('log', []).length) < 3) {
    const e = (i, t, icon, text, extra = {}) => ({ id: `demo${i}`, at: t, icon, text, ...extra });
    const week = [[6, 5], [5, 8], [4, 6], [3, 11], [2, 7], [1, 4]].flatMap(([d, n]) => Array.from({ length: n }, (_, i) => e(`${d}-${i}`, at(d, 9 + i, 10), 'check', 'Зроблено: справа з плану')));
    const today = [[8, 10, 'sun', 'Ранковий брифінг'], [10, 25, 'file-text', 'Переказав PDF з лекції'], [13, 40, 'wand-sparkles', 'Прибрав робочий стіл'], [15, 2, 'bell-off', 'Увімкнув «Не турбувати»'], [16, 30, 'message-square', 'Чернетка повідомлення Олегу'], [18, 5, 'music', 'Увімкнув музику'], [18, 42, 'house', 'Сценарій «Прийшов додому»']]
      .map(([h, m, icon, text], i) => e(`t${i}`, at(0, h, m) - (6 - i) * 1000, icon, text));
    store.set('log', [...week, e('late', at(2, 2, 40), 'pen-tool', 'Доробляв макет'), ...[0, 1, 2, 3, 4].map((i) => e(`g${i}`, at(i + 1, 20, i), 'gamepad-2', 'Відкрив CS2', { act: { kind: 'app', value: 'demo-cs2' } })), ...today].sort((a, b) => a.at - b.at));
  }
  const apps = store.get('apps', null);
  if (!apps || apps.every((a) => !a.count)) store.set('apps', [['CS2', 'gamepad-2', 41, { find: 'counter-strike' }], ['Chrome', 'globe', 27, { url: 'https://www.google.com/' }], ['Telegram', 'send', 26, { url: 'https://web.telegram.org/' }], ['Blender', 'box', 17], ['VS Code', 'code', 16, { url: 'https://vscode.dev/', find: 'visual studio code' }], ['Spotify', 'music', 8, { url: 'https://open.spotify.com/' }], ['Figma', 'pen-tool', 7, { url: 'https://figma.com/' }], ['Калькулятор', 'calculator', 6], ['Файли', 'folder', 3]]
    .map(([n, i, count, x], k) => ({ id: k ? `demo-a${k}` : 'demo-cs2', n, i, count, ...x })));
  if (!store.get('capsules', []).length) {
    const cap = (i, title, days, note, extra = {}) => ({ id: `demo-c${i}`, title, note, text: '', photo: '', made: now - 5 * 864e5, open: now + days * 864e5, ...extra });
    store.set('capsules', [cap(1, 'Новий рік', 9, 'лист від тебе', { text: 'Привіт із грудня! Подивись, скільки всього встиг.' }), cap(2, 'Літо', 190, 'фото з зимових тренувань'), cap(3, 'Коли здам сесію', 220, 'відкриєш після оцінок', { text: 'Ти зміг.' }), cap(4, 'За п’ять років', 1826, 'думка на майбутнє')]);
  }
  if (!store.get('tasks', null)) store.set('tasks', [['Пари, 2 аудиторія', '09:00'], ['Обід з Олегом', '13:20'], ['Тренування', '15:00'], ['Есе з історії', '19:00']].map(([title, time], i) => ({ id: `demo-t${i}`, title, time, day: dayKey(), done: false })));
}
export const hourOf = (t) => +t.slice(0, 2) + +t.slice(3) / 60;
export const hm = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
