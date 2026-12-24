// Ctrl+K: one field over everything.
import { $, $$, icon, esc, store, sheet, dayKey, emit } from '../core/lib.js';
import { openTab, hasTab } from '../core/shell.js';
import { host } from '../core/host.js';
import { apps } from '../core/apps.js';
import { tasks } from '../core/tasks.js';
import { run } from '../core/actions.js';
import { notes } from './notes.js';
import { sendToChat } from './chat.js';
import { ears } from '../core/ears.js';
import { openRecords } from './records.js';

/* the listening modes: a key or a word here, never a tab */
const MODES = () => (host.phone ? [] : [['captions', 'Субтитри', 'captions'], ['record', 'Запис созвону чи лекції', 'radio'], ['dictate', 'Диктування у вікно', 'mic']]
  .map(([id, n, i]) => ({ g: 'Режими', i, n: `${ears.on.includes(id) ? 'Вимкнути' : 'Увімкнути'}: ${n}`, go: () => (ears.on.includes(id) ? ears.off(id) : ears.start(id)) }))
  .concat({ g: 'Режими', i: 'headphones', n: 'Розмова голосом', go: () => emit('talk-key') }, { g: 'Режими', i: 'film', n: 'Записи й підсумки відео', go: openRecords }));

const TABS = [['defense', 'Захист', 'shield'], ['home', 'Головна', 'house'], ['chat', 'Чат', 'message-square'], ['notes', 'Нотатки', 'notebook-text'], ['flows', 'Сценарії', 'workflow'], ['plugins', 'Плагіни', 'plug'], ['morning', 'Ранок', 'sun'], ['history', 'Історія дня', 'clock'], ['week', 'Твій тиждень', 'calendar-days'], ['apps', 'Програми', 'app-window'], ['modes', 'Режими', 'sliders-horizontal'], ['tidy', 'Прибрати стіл', 'wand-sparkles'], ['music', 'Музика', 'music'], ['capsule', 'Капсула часу', 'shovel'], ['memory', 'Пам’ять', 'brain'], ['showonce', 'Покажи раз', 'clapperboard'], ['settings', 'Налаштування', 'settings'], ['account', 'Акаунт', 'user']];
let open = false;

export function openSearch() {
  if (open) return; open = true;
  sheet('Знайти', (b, close) => {
    b.innerHTML = '<input class="field" type="search" placeholder="Розділ, нотатка, чат, програма" aria-label="Пошук" autocomplete="off"><div class="found" role="listbox"></div>';
    const q = $('input', b), box = $('.found', b);
    let rows = [], at = 0;
    const paint = () => {
      const s = q.value.toLowerCase().trim(), has = (t) => t.toLowerCase().includes(s);
      rows = [
        ...(s ? [{ g: 'Зробити', i: 'sparkles', n: `Попросити агента: «${q.value.trim()}»`, go: () => sendToChat(q.value.trim()) }] : []),
        ...TABS.filter((t) => hasTab(t[0]) && has(t[1])).map(([id, n, i]) => ({ g: 'Розділи', i, n, go: () => openTab(id) })),
        ...MODES().filter((m) => has(m.n)),
        ...apps.all().filter((a) => s && has(a.n)).map((a) => ({ g: 'Програми', i: a.i, n: `Відкрити ${a.n}`, go: () => run({ kind: 'app', value: a.id }) })),
        ...notes.all().filter((n) => s && has(`${n.title} ${n.text} ${n.tab}`)).map((n) => ({ g: 'Нотатки', i: 'notebook-text', n: n.title || n.tab, go: () => openTab('notes') })),
        ...store.get('chats', []).filter((c) => s && has(c.title + c.messages.map((m) => m.text).join(' '))).map((c) => ({ g: 'Чати', i: 'message-square', n: c.title, go: () => { openTab('chat'); import('../core/lib.js').then((l) => l.emit('open-chat', c.id)); } })),
        ...tasks.of(dayKey()).filter((t) => s && has(t.title)).map((t) => ({ g: 'Справи сьогодні', i: 'list-checks', n: `${t.title} ${t.time}`, go: () => openTab('morning') })),
      ].slice(0, 30);
      at = Math.min(at, rows.length - 1); if (at < 0) at = 0;
      let g = '';
      box.innerHTML = rows.map((r, i) => `${r.g !== g ? `<p class="muted">${g = r.g}</p>` : ''}<button type="button" class="pick" role="option" data-i="${i}" aria-pressed="${i === at}">${icon(r.i, 19)}<span>${esc(r.n)}</span></button>`).join('') || '<p class="muted">Нічого не знайшов</p>';
    };
    const pick = (i) => { const r = rows[i]; if (r) { close(); r.go(); } };
    q.oninput = () => { at = 0; paint(); };
    q.onkeydown = (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length; paint(); $(`[data-i="${at}"]`, box)?.scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'Enter') { e.preventDefault(); pick(rows.length > 1 && q.value.trim() && at === 0 && rows[1].g === 'Розділи' ? 1 : at); }
    };
    box.onclick = (e) => { const x = e.target.closest('[data-i]'); if (x) pick(+x.dataset.i); };
    b.closest('dialog').addEventListener('close', () => { open = false; });
    paint(); setTimeout(() => q.focus());
  });
}
