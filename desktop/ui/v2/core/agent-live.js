// What the agent is doing right now, in the island on every tab: the step, the list of steps, Stop, and its question.
import { on, emit, plural, toast } from './lib.js';
import { api } from './host.js';
import { log } from './log.js';
import { plain } from './blocks.js';
import { openTab, say, tabName, work } from './shell.js';
import { canSay } from './yes.js';

const ICON = { app: 'app-window', window: 'app-window', keyboard: 'keyboard', eye: 'eye', mouse: 'mouse', clock: 'clock', search: 'search', folder: 'folder', file: 'file', doc: 'file-text', globe: 'globe', browser: 'globe',
  play: 'play', music: 'music', volume: 'volume-2', bell: 'bell', desktop: 'monitor', terminal: 'terminal', shield: 'shield', plan: 'list-checks', memory: 'brain', brain: 'brain', tool: 'wrench', x: 'x', card: 'shield' };
const jobs = new Map(); // run id -> {title, label, icon, detail, steps, ask, err}
let last = '', seen = '';

const inChat = () => tabName() === tabName('chat');
const answer = (run, ask, approved) => api(`/runs/${run}/approvals/${ask.id}`, 'POST', { approved }).catch((e) => toast(e.message));

function draw() {
  const entry = [...jobs].at(-1), q = [...jobs].findLast(([, x]) => x.ask);
  emit('question', q ? { run: q[0], ...q[1].ask } : null); // the mascot asks from any place, even while the chat is open
  if (!entry) { if (last) { last = ''; work(null); } return; }
  const [run, j] = entry;
  if (j.quiet && !j.ask) { if (last) { last = ''; work(null); } return; } // the person asked not to show this scenario's steps
  const asking = j.ask && !inChat() && !document.querySelector('dialog[open]'); // the chat and scenario windows ask on their own card
  const text = j.ask ? `Дозволити? ${j.ask.label}${j.ask.detail ? `: ${j.ask.detail}` : ''}${canSay(j.ask) ? '. Можна сказати «дозволяю»' : ''}` : `${j.label}${j.detail ? `: ${j.detail}` : ''}`;
  const actions = asking ? [{ label: 'Так', main: true, run: () => answer(run, j.ask, true) }, { label: 'Ні', run: () => answer(run, j.ask, false) }]
    : [...(inChat() || run.startsWith('sc') ? [] : [{ label: 'Чат', main: true, run: () => openTab('chat') }]),
      { label: 'Стоп', bad: true, run: () => api(`/runs/${run}/cancel`, 'POST').catch((e) => toast(e.message)) }];
  const key = JSON.stringify([run, text, asking, inChat(), j.steps.length, j.steps.at(-1)?.ok]);
  if (key === last) return;
  last = key;
  const fresh = seen !== `${run} ${j.ask?.id || ''}`; seen = `${run} ${j.ask?.id || ''}`;
  work({ fresh, icon: j.ask ? 'shield' : ICON[j.icon] || 'brain', text: text.slice(0, 180), detail: j.title, steps: j.steps, actions });
}

/** One event of the feed: {run, kind, data}. */
export function live({ run, kind, data: d }) {
  if (kind === 'run.status' && d.status !== 'running') {
    const j = jobs.get(run); jobs.delete(run);
    if (run.startsWith('sc')) emit('flow-over', { ok: d.status === 'completed' });
    if (j && d.status !== 'cancelled' && !run.startsWith('sc')) emit('run-over', { ok: d.status === 'completed', steps: j.steps.length, title: j.err || j.title || 'завдання' });
    if (j && !inChat() && !run.startsWith('sc')) { // a scenario reports by itself
      const n = j.steps.filter((s) => s.ok).length;
      say({ icon: d.status === 'completed' ? 'check' : 'triangle-alert', always: true, text: `${d.status === 'completed' ? 'Готово' : d.status === 'cancelled' ? 'Зупинив' : 'Не вийшло'}: ${j.err || j.title || 'завдання'}${n ? ` (${n} ${plural(n, 'дія', 'дії', 'дій')})` : ''}`.slice(0, 160),
        actions: [{ label: 'Відкрити чат', run: () => openTab('chat') }] });
    }
    if (j) j.steps.filter((s) => s.ok && s.detail).slice(-6).forEach((s) => log.add('brain', `Скайнет: ${s.label.toLowerCase()}: ${s.detail}`.slice(0, 120)));
    return draw();
  }
  const j = jobs.get(run) || { title: '', label: 'Думаю', icon: 'brain', detail: '', steps: [], ask: null };
  jobs.set(run, j);
  if (kind === 'run.started') Object.assign(j, { title: d.title, quiet: !!d.quiet });
  else if (kind === 'agent.status') Object.assign(j, { label: d.label || j.label, icon: d.icon, detail: '' });
  else if (kind === 'tool.started') { Object.assign(j, { label: d.label, icon: d.icon, detail: d.detail || '' }); j.steps = [...j.steps, { label: d.label, detail: d.detail || '' }].slice(-30); }
  else if (kind === 'tool.finished') { const s = [...j.steps].reverse().find((x) => x.label === d.label && x.ok === undefined); if (s) s.ok = !!d.ok; }
  else if (kind === 'scenario.node' && d.status === 'running') {
    if (d.type) { const label = d.name || plain({ type: d.type, label: 'Крок' }).label; j.steps = [...j.steps.map((s) => ({ ...s, ok: s.ok ?? true })), { label }].slice(-30); Object.assign(j, { label, icon: 'plan', detail: d.total > 1 ? `${d.at} з ${d.total}` : '' }); }
  }
  else if (kind === 'approval.requested') j.ask = d;
  else if (kind === 'approval.resolved') j.ask = null;
  else if (kind === 'error') j.err = d.message;
  draw();
}
on('tab', draw);
document.addEventListener('close', draw, true); // a window over the app closed: the island may ask now
