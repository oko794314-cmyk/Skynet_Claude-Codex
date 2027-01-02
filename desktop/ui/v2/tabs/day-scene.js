// The moving picture of one moment in «Історія дня»: what happened, shown, and how it was done.
import { icon, esc } from '../core/lib.js';
import { appIcon } from '../core/appicon.js';
import { apps } from '../core/apps.js';
import { SCENES } from '../core/scene.js';

const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
const tail = (text) => text.replace(/^[^:«]{0,40}:\s*/, '');

/** Who did it: a mode or a scenario leaves its name before the colon. */
function who(e) {
  if (e.undo !== undefined && e.local === false) return ['sparkles', 'Скайнет у чаті'];
  const from = e.act && e.text.includes(': ') ? e.text.split(': ')[0] : '';
  return from ? ['workflow', `«${from}»`] : ['user-round', 'Ти'];
}

const windowOf = (title, body) => `<div class="win"><header><i></i><i></i><i></i><span>${esc(title)}</span></header><div>${body}</div></div>`;

function picture(e) {
  const k = e.act?.kind, v = e.act?.value, text = tail(e.text);
  if (k === 'app') {
    const a = apps.all().find((x) => x.id === v || x.n === v), name = a?.n || String(v);
    const web = /chrome|edge|firefox|opera|браузер/i.test(name);
    return ['Запустив програму', `<div class="mo mo-app"><div class="launch">${appIcon(a?.core?.split(':').pop() || name, a?.i || 'app-window', 46)}<i class="cursor">${icon('mouse-pointer-2', 26)}</i></div>${windowOf(name, web ? `<div class="bar">${icon('search', 14)}<span></span></div>${many(3, (i) => `<p style="--i:${i}"></p>`)}` : many(4, (i) => `<p style="--i:${i}"></p>`))}</div>`,
      ['Знайшов програму на комп’ютері', `Запустив ${name}`, 'Вікно відкрите']];
  }
  if (k === 'url') return ['Відкрив сайт', `<div class="mo">${windowOf(String(v).replace(/^https?:\/\//, ''), `<div class="bar">${icon('globe', 14)}<b class="type">${esc(String(v))}</b></div>${many(3, (i) => `<p style="--i:${i}"></p>`)}`)}</div>`, ['Відкрив браузер', 'Перейшов за адресою']];
  if (k === 'music' || e.icon === 'music') return ['Музика', `<div class="mo mo-music"><i class="disc"></i><span class="bars">${many(9, (i) => `<em style="--i:${i}"></em>`)}</span></div>`, ['Передав команду плеєру', text]];
  if (k === 'volume' || k === 'warmth') return [k === 'volume' ? 'Гучність' : 'Тепло екрана', `<div class="mo mo-dial" style="--to:${+v || 0}"><svg viewBox="0 0 200 120"><path d="M20 110a80 80 0 0 1 160 0" pathLength="100"/><path class="v" d="M20 110a80 80 0 0 1 160 0" pathLength="100"/></svg><b>${+v || 0}</b>${icon(k === 'volume' ? 'volume-2' : 'sun', 26)}</div>`, ['Запам’ятав, як було', `Поставив ${+v || 0}`]];
  if (k === 'scene') return ['Новий фон', `<div class="mo mo-bg" style="background-image:url('scenes/${SCENES[v] ? v : 'hory'}.svg')"></div>`, ['Змінив картинку', 'Кнопки перефарбувались під неї']];
  if (k === 'timer' || e.icon === 'timer') return ['Таймер', `<div class="mo mo-ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" pathLength="100"/><circle class="v" cx="60" cy="60" r="50" pathLength="100"/></svg><b>${+v ? `${+v} хв` : ''}</b></div>`, ['Запустив відлік', 'Коли час вийде, скажу в острівці']];
  if (k === 'keys') return ['Клавіші', `<div class="mo mo-keys">${String(v).split('+').map((x, i) => `<kbd style="--i:${i}">${esc(x)}</kbd>`).join('<i>+</i>')}</div>`, ['Натиснув усі разом', 'Відпустив']];
  if (e.icon === 'flame') return ['Свічка', `<div class="mo mo-flame"><i class="f"></i><i class="w"></i></div>`, [text]];
  if (e.icon === 'message-square') return ['Розмова', `<div class="mo mo-chat"><p class="me">${esc(tail(e.text))}</p><p class="ai"><i></i><i></i><i></i></p></div>`, ['Ти написав', 'Скайнет відповів', 'Уся розмова є в «Чаті»']];
  if (e.icon === 'workflow' || e.icon === 'clapperboard') return ['Сценарій', `<div class="mo mo-flow">${many(4, (i) => `<span style="--i:${i}">${icon(['play', 'zap', 'sparkles', 'check'][i], 24)}</span>`)}</div>`, ['Пройшов кроки по черзі', text]];
  if (e.icon === 'wand-sparkles' || e.icon === 'rotate-ccw') return ['Файли', `<div class="mo mo-files">${many(7, (i) => `<span style="--i:${i}">${icon('file-text', 22)}</span>`)}<b>${icon('folder', 64, 1.3)}</b></div>`, ['Подивився, що лежить на столі', 'Розклав по теках', 'Можна повернути']];
  if (e.icon === 'sticky-note' || e.icon === 'notebook-text') return ['Нотатка', `<div class="mo mo-note"><p class="type">${esc(text)}</p></div>`, ['Записав у нотатки']];
  if (e.icon === 'list-checks' || e.icon === 'check') return ['План', `<div class="mo mo-todo"><p><i>${icon('check', 16, 3)}</i><span>${esc(text)}</span></p><p></p><p></p></div>`, ['Додав у план дня']];
  return ['Дія', `<div class="mo mo-orbit">${icon(e.icon || 'sparkles', 64, 1.3)}<i></i><i></i></div>`, [text]];
}

export function moment(e) {
  const [title, art, how] = picture(e), [ic, by] = who(e);
  return { title, art, how: `<ol class="how">${how.map((s, i) => `<li style="--i:${i}">${esc(s)}</li>`).join('')}</ol>`, by: `<span class="by">${icon(ic, 15)}${esc(by)}</span>` };
}
