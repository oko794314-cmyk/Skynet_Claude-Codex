// The agent on the phone: talks straight to the model the person connected with their own key, and does what a phone can:
// the plan, notes, memory, a timer, opening apps and sites. The computer's own tools stay on the computer.
import { httpStream, http, native } from './native.js';
import { secret, saveSecret, data, saveData, one } from './keep.js';
import { plan, facts, dayKey, ring } from './plan.js';

/* every one of them answers in the OpenAI shape; the names and first models are those of skynet_core/providers.py */
const PROVIDERS = [
  ['gemini', 'Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-3.5-flash', 'щедрий безкоштовний ліміт, ключ на aistudio.google.com'],
  ['openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 'google/gemini-3.5-flash', 'сотні моделей, з :free у назві безкоштовні'],
  ['groq', 'Groq', 'https://api.groq.com/openai/v1', 'llama-3.3-70b-versatile', 'дуже швидко, є безкоштовний ліміт'],
  ['cerebras', 'Cerebras', 'https://api.cerebras.ai/v1', 'gpt-oss-120b', 'дуже швидко'],
  ['mistral', 'Mistral', 'https://api.mistral.ai/v1', 'mistral-large-latest', 'є безкоштовний ключ'],
  ['deepseek', 'DeepSeek', 'https://api.deepseek.com/v1', 'deepseek-chat', 'дуже дешево'],
  ['openai', 'OpenAI', 'https://api.openai.com/v1', 'gpt-4.1-mini', ''],
  ['xai', 'xAI Grok', 'https://api.x.ai/v1', 'grok-4', ''],
  ['custom', 'Свій сервер або Qwen', '', '', 'встав адресу і ключ через пробіл: https://…/v1 ключ'],
].map(([id, name, base, model, note]) => ({ id, name, base, model, note }));
const NOT_CHAT = /embed|whisper|tts|image|imagen|veo|audio|live|robotics|computer|moderation|dall|realtime|transcribe|guard|aqa|lyria|sora/i;
const names = new Map();
const refuse = (status, message) => Object.assign(new Error(message), { status });
const baseOf = (p) => secret.keys[p.id]?.base || p.base;
const auth = (p, key = secret.keys[p.id]?.key) => (key ? { Authorization: `Bearer ${key}` } : {});

async function listModels(p, base, key) {
  let r; try { r = await http(`${base}/models`, { headers: auth(p, key) }); } catch { throw refuse(502, 'Немає зв’язку з провайдером. Перевір інтернет'); }
  if ([400, 401, 403].includes(r.status)) throw refuse(400, 'Ключ не підійшов');
  if (!r.ok) throw refuse(502, `Провайдер відповів помилкою ${r.status}`);
  let list; try { list = r.json().data; } catch { throw refuse(502, 'Це не схоже на сервер моделей'); }
  const all = (list || []).map((m) => String(m.id).replace(/^models\//, '')).filter((n) => !NOT_CHAT.test(n));
  return all.sort((a, b) => (b === p.model) - (a === p.model) || a.localeCompare(b));
}
export const providers = {
  list: () => PROVIDERS.map((p) => ({ id: p.id, name: p.name, note: p.note, connected: !!secret.keys[p.id], key_required: true, free: false })),
  async connect(id, text) {
    const p = PROVIDERS.find((x) => x.id === id); if (!p) throw refuse(404, 'Немає такого провайдера');
    let key = String(text || '').trim(), base = p.base;
    if (id === 'custom') {
      const [url = '', k = ''] = key.split(/\s+/); base = url.replace(/\/+$/, ''); key = k;
      if (!/^https:\/\/[^\s/]+/.test(base)) throw refuse(400, 'Спершу адреса, що починається з https://, потім пробіл і ключ');
    }
    if (!key && id !== 'custom') throw refuse(400, 'Введи ключ');
    names.set(id, await listModels(p, base, key));
    secret.keys[id] = { key, ...(id === 'custom' ? { base } : {}) };
    await saveSecret();
    return { id, connected: true };
  },
  async disconnect(id) { delete secret.keys[id]; names.delete(id); await saveSecret(); return { id, connected: false }; },
  async models() {
    const out = [];
    for (const p of PROVIDERS.filter((x) => secret.keys[x.id])) {
      if (!names.has(p.id)) { try { names.set(p.id, await listModels(p, baseOf(p), secret.keys[p.id].key)); } catch { /* offline: the tested one is offered */ } }
      for (const n of names.get(p.id) || (p.model ? [p.model] : [])) out.push({ id: `${p.id}/${n}`, provider: p.id, name: n });
    }
    return out;
  },
};

/* ---------- what it can do ---------- */
const page = () => Promise.all([import('../tabs/notes.js'), import('../core/timer.js'), import('../core/lib.js'), import('../core/log.js')]);
const T = (type, description) => ({ type, description });
const tool = (label, description, props, run, need = Object.keys(props)) => ({ label, run, spec: { description, parameters: { type: 'object', properties: props, required: need } } });
const line = (t) => `${t.id}: ${t.time || 'без часу'} ${t.title}${t.done ? ' (зроблено)' : ''}`;
const changed = async () => (await import('../core/lib.js')).emit('plan');
const TOOLS = {
  plan_list: tool('Дивлюся план', 'Tasks of one day', { day: T('string', 'YYYY-MM-DD') }, async ({ day }) => plan.of(day || dayKey()).map(line).join('\n') || 'На цей день нічого немає', []),
  plan_add: tool('Додаю справу', 'Adds a task or a reminder. Android rings at its time.', { title: T('string', 'Short, in the person’s words'), day: T('string', 'YYYY-MM-DD'), time: T('string', 'HH:MM, or empty when there is no exact time'), repeat: { type: 'string', enum: ['', 'daily', 'weekdays', 'weekly', 'monthly'] } },
    async (a) => { const t = await plan.add(a); changed(); return `Додано ${line(t)}, ${t.day}`; }, ['title']),
  plan_done: tool('Відмічаю справу', 'Marks a task as done by its id from plan_list', { id: T('string', 'like r12'), day: T('string', 'YYYY-MM-DD') }, async ({ id, day }) => { const t = await plan.change(id, { done: true, day }); changed(); return `Зроблено: ${t.title}`; }, ['id']),
  plan_remove: tool('Прибираю справу', 'Deletes a task by its id. Only when the person asks to remove it.', { id: T('string', 'like r12') }, async ({ id }) => { await plan.remove(id); changed(); return 'Прибрано'; }),
  notes_read: tool('Читаю нотатки', 'Reads the person’s notes; with a query, only those that contain it', { query: T('string', 'a word or empty') }, async ({ query = '' }) => {
    const [n] = await page(), q = query.toLowerCase();
    return n.notes.all().map((x) => `«${x.title || x.tab}»: ${[x.text, ...x.items.map(([t, d]) => `${d ? '[x]' : '[ ]'} ${t}`)].filter(Boolean).join('\n')}`).filter((x) => x.toLowerCase().includes(q)).join('\n\n').slice(0, 9000) || 'Нічого не знайшов';
  }, []),
  notes_add: tool('Записую нотатку', 'Writes a new note', { title: T('string', 'up to 40 letters'), text: T('string', 'the note') }, async ({ title, text }) => {
    const [n, , lib] = await page(), name = String(title).slice(0, 40), l = n.notes.all();
    n.notes.save([{ id: lib.uid(), tab: name, title: name, text: String(text), items: [] }, ...l]); lib.emit('notes'); return `Записав «${name}»`;
  }),
  remember: tool('Запам’ятовую', 'Keeps one lasting fact about the person', { fact: T('string', 'one sentence') }, async ({ fact }) => { await facts.put(0, fact); (await page())[2].emit('facts'); return 'Запам’ятав'; }),
  timer: tool('Ставлю таймер', 'Starts a countdown; 0 stops it', { minutes: T('number', 'minutes') }, async ({ minutes }) => { const [, t] = await page(); if (minutes > 0) t.timer.start(Math.round(minutes * 60)); else t.timer.stop(); return minutes > 0 ? `Таймер на ${minutes} хв пішов` : 'Таймер вимкнено'; }),
  open_app: tool('Відкриваю програму', 'Opens an app installed on this phone by its name', { name: T('string', 'like YouTube') }, async ({ name }) => {
    const all = await native('apps'), q = String(name).toLowerCase(), hit = all.find((a) => a.name.toLowerCase() === q) || all.find((a) => a.name.toLowerCase().includes(q) || q.includes(a.name.toLowerCase()));
    if (!hit) return `ПОМИЛКА: немає програми «${name}». Є: ${all.map((a) => a.name).join(', ').slice(0, 1500)}`;
    await native('launch', { id: hit.id }); return `Відкрив ${hit.name}`;
  }),
  open_url: tool('Відкриваю сайт', 'Opens a web page in the phone’s browser', { url: T('string', 'https://…') }, async ({ url }) => { await native('open', { url }); return 'Відкрив'; }),
};

const prompt = () => {
  const d = new Date();
  return [`Ти Скайнет, особистий асистент у телефоні. Відповідай українською (або мовою людини), коротко, по-людськи, без довгих тире.`,
    `Зараз ${d.toLocaleString('uk', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}, дата ${dayKey(d)}.`,
    'Коли треба щось зробити, роби це інструментом і кажи «зроблено» лише після його відповіді. Прості речі не перепитуй.',
    'На телефоні ти не бачиш комп’ютера, екрана й не шукаєш в інтернеті. Якщо просять саме це, скажи чесно і запропонуй зробити це у Скайнеті на комп’ютері.',
    data.facts.length ? `Що ти знаєш про людину:\n${data.facts.slice(-40).map((f) => `- ${f.text}`).join('\n')}` : ''].filter(Boolean).join('\n');
};

/* ---------- files the person attached ---------- */
async function withFiles(text) {
  const ids = [...text.matchAll(/phone:([\w-]+)/g)].map((m) => m[1]); if (!ids.length) return text;
  const parts = []; let words = text.replace(/\n?Файли: phone:.*/s, '');
  for (const id of ids) {
    const f = await one('files', id); if (!f) { words += '\n(файл уже не зберігся на телефоні)'; continue; }
    if (f.type.startsWith('image/')) parts.push({ type: 'image_url', image_url: { url: f.url } });
    else words += `\n\nФайл «${f.name}»:\n${f.text}`;
  }
  return parts.length ? [{ type: 'text', text: words || 'Що на фото?' }, ...parts] : words;
}

/* ---------- a run ---------- */
const runs = new Map();
export function start({ model, messages }) {
  const [pid, ...rest] = String(model).split('/'), p = PROVIDERS.find((x) => x.id === pid), id = `run${Date.now()}`;
  if (!p || !secret.keys[pid]) throw refuse(400, 'Цю модель не під’єднано. Додай ключ у Налаштуваннях → Моделі');
  const run = { id, events: [], ears: new Set(), over: false, abort: new AbortController() };
  runs.set(id, run); if (runs.size > 8) runs.delete(runs.keys().next().value);
  work(run, p, rest.join('/'), messages).catch((e) => { if (!run.abort.signal.aborted) tell(run, 'error', { message: e.message }); }).finally(() => { run.over = true; tell(run, 'run.status', { status: run.abort.signal.aborted ? 'cancelled' : 'completed' }); });
  return { id };
}
const tell = (run, kind, d) => { run.events.push([kind, d]); run.ears.forEach((fn) => fn(kind, d)); };
export const cancel = (id) => { runs.get(id)?.abort.abort(); return {}; };
/** Calls fn(kind, data) until the run ends, from its very beginning. */
export function follow(id, signal, fn) {
  const run = runs.get(id); if (!run) return Promise.reject(new Error('Цієї відповіді вже немає'));
  return new Promise((yes, no) => {
    const end = () => { run.ears.delete(ear); yes(); }, ear = (kind, d) => { fn(kind, d); if (kind === 'run.status') end(); };
    signal?.addEventListener('abort', () => { run.ears.delete(ear); no(new DOMException('', 'AbortError')); }, { once: true });
    run.events.forEach(([k, d]) => fn(k, d));
    if (run.over) yes(); else run.ears.add(ear);
  });
}

const SAY = { 401: 'Ключ моделі не підійшов. Перевір його в Налаштуваннях → Моделі', 402: 'На рахунку моделі закінчились гроші', 403: 'Цей ключ не має доступу до моделі', 404: 'Такої моделі вже немає. Вибери іншу', 429: 'Ліміт моделі вичерпано. Зачекай або вибери іншу модель' };
async function turn(run, p, model, messages) {
  const out = { text: '', calls: [], usage: null }; let buf = '';
  const extras = { stream_options: { include_usage: true }, ...(p.id === 'gemini' ? { reasoning_effort: 'low' } : {}) };
  const send = (more) => httpStream(`${baseOf(p)}/chat/completions`, { method: 'POST', signal: run.abort.signal, headers: { 'Content-Type': 'application/json', ...auth(p) },
    body: JSON.stringify({ model, messages, stream: true, tools: Object.entries(TOOLS).map(([name, t]) => ({ type: 'function', function: { name, ...t.spec } })), ...more }) }, (piece) => {
    buf += piece;
    for (let at; (at = buf.indexOf('\n')) >= 0;) {
      const row = buf.slice(0, at).trim(); buf = buf.slice(at + 1);
      if (!row.startsWith('data:') || row.endsWith('[DONE]')) continue;
      let j; try { j = JSON.parse(row.slice(5)); } catch { continue; }
      if (j.usage) out.usage = j.usage;
      const d = j.choices?.[0]?.delta; if (!d) continue;
      if (d.content) { out.text += d.content; tell(run, 'message.delta', { text: d.content }); }
      for (const c of d.tool_calls || []) {
        // providers either number the pieces or send whole calls with ids of their own
        let x = out.calls.find((y) => (c.id ? y.id === c.id : y.index === (c.index ?? 0)));
        if (!x) out.calls.push(x = { ...c, id: c.id || `call${out.calls.length}`, index: c.index ?? out.calls.length, type: 'function', function: { name: '', arguments: '' } });
        x.function.name ||= c.function?.name || ''; x.function.arguments += c.function?.arguments || '';
      }
    }
  });
  let r = await send(extras);
  if (r.status === 400 && !out.text) r = await send({}); // an extra field this provider does not know
  if (run.abort.signal.aborted) return out;
  if (r.status !== 200) {
    let said = ''; try { const j = JSON.parse(r.text); said = [j].flat()[0]?.error?.message || ''; } catch { /* not a message */ }
    throw new Error(SAY[r.status] || `Модель відповіла помилкою ${r.status}${said ? `: ${said.slice(0, 200)}` : ''}`);
  }
  return out;
}
async function work(run, p, model, given) {
  const messages = [{ role: 'system', content: [prompt(), ...given.filter((m) => m.role === 'system').map((m) => `Як говорити: ${m.content}`)].join('\n') }];
  const talk = given.filter((m) => m.role !== 'system').slice(-24);
  for (const m of talk) messages.push({ role: m.role, content: m.role === 'user' ? await withFiles(String(m.content)) : m.content });
  let text = '';
  for (let step = 0; step < 8 && !run.abort.signal.aborted; step++) {
    const out = await turn(run, p, model, messages);
    if (out.usage) count(`${p.id}/${model}`, out.usage);
    if (run.abort.signal.aborted) return;
    text += out.text;
    if (!out.calls.length) { if (!text) throw new Error('Модель нічого не відповіла. Спробуй ще раз'); return tell(run, 'message.completed', { text }); }
    messages.push({ role: 'assistant', content: out.text || null, tool_calls: out.calls.map(({ index, ...c }) => c) });
    for (const c of out.calls) {
      const t = TOOLS[c.function.name], label = t?.label || c.function.name;
      tell(run, 'tool.started', { label });
      let result, ok = true;
      try { if (!t) throw new Error('немає такого інструмента'); result = await t.run(JSON.parse(c.function.arguments || '{}')); ok = !result.startsWith('ПОМИЛКА'); } catch (e) { result = `ПОМИЛКА: ${e.message}`; ok = false; }
      tell(run, 'tool.finished', { label, ok });
      messages.push({ role: 'tool', tool_call_id: c.id, content: result });
      if (ok && t && !/_list|_read/.test(c.function.name)) { data.journal = [{ at: Date.now() / 1000, tool: c.function.name, summary: result.slice(0, 200), outcome: 'ok' }, ...data.journal].slice(0, 200); saveData('journal'); }
    }
    if (text && !text.endsWith('\n')) { text += '\n\n'; tell(run, 'message.delta', { text: '\n\n' }); }
  }
  tell(run, 'message.completed', { text: text || 'Зробив, що вийшло за вісім кроків. Скажи, що далі.' });
}

/* ---------- how much it cost ---------- */
function count(model, u) {
  const day = dayKey(); let row = data.usage.find((x) => x.day === day && x.model === model);
  if (!row) data.usage.push(row = { day, model, input: 0, output: 0, requests: 0 });
  row.input += u.prompt_tokens || 0; row.output += u.completion_tokens || 0; row.requests += 1;
  data.usage = data.usage.slice(-600); saveData('usage');
}
export function usage() {
  const days = {}, models = {}, add = (box, k, r) => { const x = (box[k] ||= { input: 0, output: 0, requests: 0 }); for (const f of ['input', 'output', 'requests']) x[f] += r[f]; };
  data.usage.forEach((r) => { add(days, r.day, r); add(models, r.model, r); });
  return { days, models: Object.entries(models).map(([model, x]) => ({ model, ...x })).sort((a, b) => b.input + b.output - a.input - a.output) };
}
export { ring };
