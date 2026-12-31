// One executor for everything a phrase, a mode, a «Я вдома» set or a recorded routine can do.
import { say } from './voice.js';
import { store, emit, dayKey, toast } from './lib.js';
import { levels } from './sound.js';
import { setScene, SCENES } from './scene.js';
import { timer } from './timer.js';
import { music } from './music.js';
import { weather } from './weather.js';
import { tasks } from './tasks.js';
import { apps } from './apps.js';
import { host, api } from './host.js';
import { log } from './log.js';

/** Kinds offered when a person builds their own set of actions. `ask` describes the one value it needs. */
export const KINDS = {
  music: { name: 'Увімкнути музику', icon: 'music' },
  volume: { name: 'Гучність', icon: 'volume-2', ask: { type: 'range', def: 35 } },
  warmth: { name: 'Тепліший екран', icon: 'sun', ask: { type: 'range', def: 40 } },
  app: { name: 'Відкрити програму', icon: 'app-window', ask: { type: 'app' } },
  keys: { name: 'Натиснути клавіші', icon: 'keyboard', ask: { type: 'text', def: 'ctrl+c', hint: 'Напр. ctrl+shift+t' } },
  url: { name: 'Відкрити сайт', icon: 'globe', ask: { type: 'text', def: 'https://', hint: 'Адреса сайту' } },
  speak: { name: 'Сказати вголос', icon: 'message-square', ask: { type: 'text', def: 'Привіт! Я тут.', hint: 'Що сказати' } },
  timer: { name: 'Поставити таймер', icon: 'timer', ask: { type: 'number', def: 25, hint: 'Хвилин' } },
  scene: { name: 'Змінити фон', icon: 'image', ask: { type: 'scene', def: 'nich' } },
  quiet: { name: 'Не турбувати', icon: 'bell-off', ask: { type: 'number', def: 60, hint: 'Хвилин' } },
  plan: { name: 'Показати план', icon: 'list-checks' },
};

export const quiet = {
  get until() { return store.get('quiet', 0); },
  get on() { return Date.now() < this.until; },
  set(min) { store.set('quiet', min ? Date.now() + min * 60e3 : 0); emit('quiet'); },
};

export const speak = (text) => say(text);

export function openUrl(url) {
  if (host.real) return api('/system/open-url', 'POST', { url }).catch((e) => toast(e.message));
  // a browser only opens sites from a real link, so offer one
  toast(`Сайт: ${url.replace(/^https?:\/\//, '')}`, { label: 'Відкрити', run: () => window.open(url, '_blank', 'noopener') });
}

/** A recorded click or drag; resolves to false when it could not be done, so the chain stops there. */
async function replay(v) {
  if (!host.real) { toast('Мишка клацає тільки на ноутбуці'); return false; }
  try { await api('/system/replay', 'POST', JSON.parse(v)); return true; } catch (e) { toast(e.message); return false; }
}

/** Runs one action {kind, value}. Returns a short line about what was done. */
export function run(a, from = '') {
  const v = a.value;
  const done = (icon, text) => { log.add(icon, from ? `${from}: ${text}` : text, { act: { kind: a.kind, value: v } }); return text; };
  switch (a.kind) {
    case 'music': music[v === 'pause' ? 'pause' : v === 'next' ? 'next' : 'play'](); return done('music', v === 'pause' ? 'Пауза' : v === 'next' ? 'Наступна пісня' : 'Увімкнув музику');
    case 'volume': levels.set('volume', v); return done('volume-2', `Гучність ${v}`);
    case 'warmth': levels.set('warmth', v); return done('sun', `Тепло екрана ${v}`);
    case 'app': {
      const app = apps.all().find((x) => x.id === v || x.n === v);
      if (!app && host.real) { // recorded by «Покажи раз»: the core finds it among the installed programs
        api(`/system/apps/${encodeURIComponent(v)}/launch`, 'POST').catch((e) => toast(e.message));
        return done('app-window', `Відкрив ${v}`);
      }
      if (!app) return 'Програму прибрано';
      apps.open(app);
      if (!host.real && app.url) openUrl(app.url);
      return done(app.i, `Відкрив ${app.n}`);
    }
    case 'keys':
      if (host.real) api('/system/keys', 'POST', { keys: v }).catch((e) => toast(e.message));
      else toast('Клавіші натискаються тільки на ноутбуці');
      return done('keyboard', `Натиснув ${v}`);
    case 'type':
      if (host.real) api('/system/type', 'POST', { text: String(v || ''), app: a.app || '' }).catch((e) => toast(e.message));
      else toast('Текст друкується тільки в додатку');
      return done('text', 'Надрукував текст');
    case 'click': case 'drag': done('mouse-pointer-click', a.kind === 'drag' ? 'Перетягнув мишкою' : 'Клацнув мишкою'); return replay(v);
    case 'url': openUrl(v); return done('globe', `Відкрив сайт ${String(v).replace(/^https?:\/\//, '')}`);
    case 'speak': speak(v); return done('message-square', `Сказав: ${v}`);
    case 'timer': timer.start(v * 60); return done('timer', `Таймер на ${v} хв`);
    case 'scene': setScene({ name: v }); return done('image', `Фон «${SCENES[v]?.[0] || v}»`);
    case 'quiet': quiet.set(v); return done('bell-off', v ? `Не турбувати ${v} хв` : 'Сповіщення увімкнено');
    case 'plan': { const t = tasks.of(dayKey()).filter((x) => !x.done); toast(t.length ? `Лишилось: ${t.map((x) => x.title).join(', ')}` : 'На сьогодні все зроблено'); return done('list-checks', 'Показав план'); }
    case 'ask': if (!String(v || '').trim()) return ''; emit('to-chat', String(v)); return done('bot', `Передав у чат: ${String(v).slice(0, 80)}`);
    case 'notify': emit('tell-me', String(v || '')); return done('bell', String(v || '').slice(0, 80));
    default: return '';
  }
}
