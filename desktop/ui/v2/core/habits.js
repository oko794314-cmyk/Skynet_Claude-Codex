// Small things SkyNet does by itself while it is open, all switched on in Settings:
// the background follows the time of day, a break reminder, a spoken good morning, a sound when the answer is ready.
import { store, emit, on, plural, dayKey } from './lib.js';
import { pref, sleeping } from './prefs.js';
import { scene, setScene } from './scene.js';
import { tasks } from './tasks.js';
import { say as island } from './shell.js';
import { say as speak } from './voice.js';
import { beep } from './timer.js';
import { quiet } from './actions.js';

const DAY = [[5, 'hory'], [11, 'more'], [17, 'dyuny'], [22, 'nich']];
const sceneNow = (h) => (DAY.filter(([from]) => h >= from).pop() || DAY[DAY.length - 1])[1];
const silent = () => quiet.on || sleeping();
let started = Date.now(), reminded = new Set();

function followDay() {
  if (!pref('autoScene')) return store.set('autoscene', '');
  const want = sceneNow(new Date().getHours());
  if (store.get('autoscene', '') === want) return; // the person may pick another until the day moves on
  store.set('autoscene', want);
  if (scene.name !== want) setScene({ name: want });
}
function rest() {
  const every = pref('breakEvery');
  if (!every) { started = Date.now(); return; }
  if (Date.now() - started < every * 60e3) return;
  started = Date.now();
  if (silent()) return;
  if (pref('beeps')) beep();
  island({ icon: 'coffee', text: `Минуло ${every} хвилин. Встань і відпочинь очам`, keep: true, actions: [{ label: 'Добре', run: () => {} }] });
}
function before() {
  const min = pref('remindBefore');
  if (!min || !pref('reminders') || silent()) return;
  const at = new Date(Date.now() + min * 60e3), hm = at.toTimeString().slice(0, 5), key = `${dayKey(at)} ${hm}`;
  for (const t of tasks.of(dayKey(at))) {
    if (t.done || t.time !== hm || reminded.has(`${t.id} ${key}`)) continue;
    reminded.add(`${t.id} ${key}`);
    if (pref('beeps')) beep();
    island({ icon: 'bell', text: `Через ${min} хв: ${t.title}`, keep: true, actions: [{ label: 'Бачу', run: () => {} }] });
  }
}
function greet() {
  if (!pref('greet') || silent() || store.get('greeted', '') === dayKey()) return;
  store.set('greeted', dayKey());
  const h = new Date().getHours(), open = tasks.of(dayKey()).filter((t) => !t.done);
  const hello = h < 5 ? 'Доброї ночі' : h < 11 ? 'Доброго ранку' : h < 18 ? 'Доброго дня' : 'Доброго вечора';
  speak(`${hello}. ${open.length ? `На сьогодні ${open.length} ${plural(open.length, 'справа', 'справи', 'справ')}.` : 'На сьогодні справ немає.'}`);
}

let answering = false;
on('agent', (a) => { if (answering && !a && pref('chatChime') && !silent()) beep(); answering = !!a; });
on('prefs', followDay);
setInterval(() => { followDay(); rest(); before(); }, 20e3);
setTimeout(() => { followDay(); greet(); emit('levels'); }, 4000);
