// Chat with the agent. In the app a message starts a real run of the Skynet core (steps, approvals, Stop);
// in a browser there is no model, so only things Home can do itself are done, and it says so.
import { $, icon, esc, store, emit, on, uid, toast, sheet } from '../core/lib.js';
import { btn, mascot, ask } from '../core/page.js';
import { host, api, stream, upload } from '../core/host.js';
import { openTab, hasTab } from '../core/shell.js';
import { log } from '../core/log.js';
import { run as runAct } from '../core/actions.js';
import { levels } from '../core/sound.js';
import { tasks } from '../core/tasks.js';
import { parse } from './home-commands.js';
import { listen, say, hush } from '../core/voice.js';
import { pref } from '../core/prefs.js';

let chats = store.get('chats', []), current = chats[0]?.id || null, pending = null;
let live = null; // the answer being produced: {chat, msg, runId, abort}
const save = () => { if (!store.set('chats', chats)) toast('Сховище заповнене, старі чати можуть не зберегтися'); };
const touch = () => { save(); emit('chats'); };
const byId = (id) => chats.find((c) => c.id === id);
const size = (n) => n > 1e6 ? `${(n / 1e6).toFixed(1)} МБ` : `${Math.max(1, Math.round(n / 1e3))} КБ`;

on('chats-remote', () => { // another device added something; the answer being written now stays the same object
  chats = store.get('chats', []).map((c) => (live?.chat === c.id && byId(c.id)) || c);
  if (current && !byId(current)) current = null;
  emit('chats'); emit('chat-changed');
});

/** Other places hand work over to the chat through this. */
export function sendToChat(text, files = []) { 
  if (!hasTab('chat')) return toast(`У цілому додатку це піде в Чат: «${text.slice(0, 60)}»`); // a tab shown on its own page
  current = null; pending = { text, files }; openTab('chat'); emit('chat-pending'); }

/* ---------- producing an answer (keeps going while another tab is open) ---------- */
const changed = () => { save(); emit('chat-changed'); };
function demo(msg, text) {
  const { acts } = parse(text, levels);
  const lines = acts.map((a) => {
    if (a.type === 'task') { tasks.add(a.rest, a.time, a.day); return `Додав справу «${a.rest}»${a.time ? ` на ${a.time}` : ''}`; }
    if (a.type === 'level') return runAct({ kind: a.key, value: a.to });
    if (a.type === 'timer') return runAct({ kind: 'timer', value: Math.round(a.sec / 6) / 10 });
    if (a.type === 'scene') return runAct({ kind: 'scene', value: a.id });
    if (a.type === 'music') return runAct({ kind: 'music', value: a.do });
    if (a.type === 'app') return runAct({ kind: 'app', value: a.app.id });
    return '';
  }).filter(Boolean);
  msg.steps = lines.map((t) => ({ label: t, ok: true }));
  return lines.length ? 'Готово.' : 'Тут, у браузері, немає моделі, тому відповісти на це я не можу. У додатку на ноутбуці це повідомлення піде справжньому агенту. Прості речі роблю й тут: «таймер 10 хв», «нагадай о 19:00 подзвонити», «зроби тихіше».';
}

async function answer(chat, text, attached) {
  const msg = { id: uid(), role: 'assistant', text: '', steps: [], busy: true, at: Date.now() };
  chat.messages.push(msg);
  const mine = (live = { chat: chat.id, msg, abort: new AbortController() });
  changed();
  const finish = () => { msg.busy = false; delete msg.approval; if (live === mine) live = null; touch(); emit('chat-changed'); };
  if (!host.real) {
    await new Promise((r) => setTimeout(r, 500));
    if (mine.abort.signal.aborted) return;
    msg.text = demo(msg, text); log.add('message-square', `Чат: ${text.slice(0, 60)}`); return finish();
  }
  try {
    const model = store.get('model', '') || (await api('/models'))[0]?.id;
    if (!model) throw new Error('Не підключено жодної моделі. Додай ключ у Налаштуваннях → Моделі');
    const persona = store.get('persona', '');
    const history = chat.messages.filter((m) => m !== msg && m.text).map((m) => ({ role: m.role, content: m.text + (m.paths?.length ? `\nФайли: ${m.paths.join('; ')}` : '') }));
    const r = await api('/runs', 'POST', { model, messages: [...(persona ? [{ role: 'system', content: persona }] : []), ...(history.length ? history : [{ role: 'user', content: `${text}\nФайли: ${attached.join('; ')}` }])] });
    mine.runId = r.id;
    if (mine.abort.signal.aborted) { await api(`/runs/${r.id}/cancel`, 'POST'); return; }
    await stream(`/runs/${r.id}/events`, mine.abort.signal, (kind, d) => {
      if (kind === 'message.delta') msg.text += d.text;
      else if (kind === 'message.completed') msg.text = d.text;
      else if (kind === 'tool.started') msg.steps.push({ label: d.label });
      else if (kind === 'tool.finished') { const s = [...msg.steps].reverse().find((x) => x.label === d.label && x.ok === undefined); if (s) s.ok = d.ok; }
      else if (kind === 'agent.status') msg.status = d.label;
      else if (kind === 'approval.requested') msg.approval = d;
      else if (kind === 'approval.resolved') delete msg.approval;
      else if (kind === 'error') msg.error = d.message;
      else if (kind === 'run.status' && d.status === 'cancelled') msg.stopped = true;
      changed();
    });
    log.add('message-square', `Чат: ${text.slice(0, 60)}`);
    if (pref('readAloud') && !msg.stopped && msg.text) say(msg.text);
  } catch (e) { if (!mine.abort.signal.aborted) msg.error = e.message; }
  finish();
}

function stop() {
  hush();
  if (!live) return;
  const l = live; live = null;
  l.abort.abort();
  l.msg.stopped = true; l.msg.busy = false; delete l.msg.approval; // stopping is not an error
  if (l.runId) api(`/runs/${l.runId}/cancel`, 'POST').catch((e) => toast(e.message));
  touch(); emit('chat-changed');
}

async function send(text, files = []) {
  if (live) stop();
  let chat = byId(current);
  if (!chat) { chat = { id: uid(), title: (text || files[0]?.name || 'Новий чат').slice(0, 34), messages: [] }; chats.unshift(chat); current = chat.id; }
  else chats = [chat, ...chats.filter((c) => c !== chat)];
  const paths = [], meta = files.map((f) => ({ name: f.name, size: f.size }));
  if (host.real) for (const f of files) { try { paths.push((await upload(f)).path); } catch (e) { toast(e.message); } }
  chat.at = Date.now();
  chat.messages.push({ id: uid(), role: 'user', text, files: meta, paths, at: chat.at });
  touch();
  await answer(chat, text || 'Подивись на файл', paths);
}

export function mount(main) {
  let files = [];
  main.innerHTML = `<div class="chat">
    <header><button type="button" class="chip" data-c="list">${icon('messages-square', 17)}<span></span>${icon('chevron-down', 15)}</button><span class="grow"></span><select class="field model" aria-label="Модель" hidden></select><button type="button" class="chip" data-c="new">${icon('plus', 17)}Новий чат</button></header>
    <div class="feed" aria-live="polite"></div>
    <div class="foot"><div class="files" hidden></div><form class="composer"><button type="button" class="round" data-c="file" aria-label="Додати файл">${icon('paperclip', 20)}</button>${host.real ? `<button type="button" class="round" data-c="mic" aria-label="Сказати голосом">${icon('mic', 20)}</button>` : ''}<textarea rows="1" aria-label="Повідомлення" placeholder="Напиши або перетягни файл"></textarea><input type="file" multiple hidden><button class="go" aria-label="Надіслати"></button></form></div></div>`;
  const feed = $('.feed', main), inp = $('textarea', main), pick = $('[type=file]', main), go = $('.go', main), fbox = $('.files', main), title = $('[data-c=list] span', main);
  const down = () => { feed.scrollTop = feed.scrollHeight; };

  const when = (m) => (pref('chatTimes') && m.at ? `<small class="when">${new Date(m.at).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit', hour12: pref('hour12') })}</small>` : '');
  const bubble = (m) => m.role === 'user'
    ? `<div class="me-msg" data-id="${m.id}">${(m.files || []).map((f) => `<div class="att">${icon('file-text', 20)}<span><b>${esc(f.name)}</b><small>${size(f.size)}</small></span></div>`).join('')}${m.text ? `<p>${esc(m.text)}</p>` : ''}</div>`
    : `<div class="ai" data-id="${m.id}">${m.steps?.length ? `<ul class="steps">${m.steps.map((s) => `<li class="${s.ok === undefined ? (m.busy ? 'run' : 'off') : s.ok ? 'ok' : 'bad'}">${icon(s.ok === undefined ? (m.busy ? 'loader' : 'square') : s.ok ? 'check' : 'x', 15, 2.4)}<span>${esc(s.label)}</span></li>`).join('')}</ul>` : ''}
      ${m.text ? `<p>${esc(m.text).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')}</p>` : ''}
      ${m.approval ? `<div class="allow box"><b>Дозволити?</b><p>${esc(m.approval.label)}</p><div class="chips-row">${btn('Дозволити', 'check', 'data-c="yes"', true)}${btn('Ні', 'x', 'data-c="no"')}</div></div>` : ''}
      ${m.busy && !m.approval ? `<span class="typing"><i></i><i></i><i></i>${esc(m.status || 'Думаю')}</span>` : ''}
      ${m.stopped ? `<span class="stopped">${icon('square', 13)}Зупинено</span>` : ''}${m.error ? `<p class="err">${esc(m.error)}</p>` : ''}
      ${!m.busy && m.text ? `<div class="tools"><button type="button" class="round" data-c="copy" aria-label="Копіювати">${icon('copy', 16)}</button><button type="button" class="round" data-c="say" aria-label="Прочитати вголос">${icon('volume-2', 16)}</button><button type="button" class="round" data-c="again" aria-label="Відповісти ще раз">${icon('rotate-ccw', 16)}</button></div>` : ''}</div>`;

  function sendIcon() {
    const stopping = !!live && live.chat === current && !inp.value.trim() && !files.length;
    go.innerHTML = icon(stopping ? 'square' : 'arrow-up', stopping ? 18 : 22, 2.4); go.setAttribute('aria-label', stopping ? 'Стоп' : 'Надіслати'); go.classList.toggle('stop', stopping);
  }
  function draw() {
    const chat = byId(current), bottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
    title.textContent = chat?.title || 'Новий чат';
    feed.innerHTML = chat ? chat.messages.map((m) => bubble(m).replace(/<\/div>$/, `${when(m)}</div>`)).join('') : `<div class="hello"><h1>Дай мені файл, далі я сам</h1><div>${mascot(210)}<div class="ideas">${[['Переказати коротко', 'Перекажи мені коротко цей файл'], ['Перекласти українською', 'Переклади цей файл українською'], ['Витягнути таблиці', 'Витягни таблиці з цього файлу'], ['Покласти на місце', 'Поклади цей файл у правильну папку']].map(([n, t]) => `<button type="button" data-say="${t}">${n}</button>`).join('')}<span class="muted">або скажи своїми словами</span></div></div></div>`;
    sendIcon();
    if (bottom) down();
  }
  const drawFiles = () => { fbox.hidden = !files.length; fbox.innerHTML = files.map((f, i) => `<div>${icon('file-text', 20)}<span><b>${esc(f.name)}</b><small>${size(f.size)}</small></span><button type="button" class="round" data-x="${i}" aria-label="Прибрати">${icon('x', 16, 2)}</button></div>`).join(''); sendIcon(); };
  const grow = () => { inp.style.height = 'auto'; inp.style.height = `${Math.min(inp.scrollHeight, 160)}px`; };
  const submit = () => {
    const text = inp.value.trim();
    if (live && live.chat === current && !text && !files.length) return stop();
    if (!text && !files.length) return inp.focus();
    const f = files; files = []; inp.value = ''; grow(); drawFiles();
    send(text, f); draw(); down();
  };
  $('form', main).onsubmit = (e) => { e.preventDefault(); submit(); };
  inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing && (pref('enterSends') ? !e.shiftKey : e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } };
  inp.oninput = () => { grow(); sendIcon(); };
  pick.onchange = () => { files.push(...pick.files); pick.value = ''; drawFiles(); inp.focus(); };
  fbox.onclick = (e) => { const x = e.target.closest('[data-x]'); if (x) { files.splice(+x.dataset.x, 1); drawFiles(); } };
  main.ondragover = (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); main.classList.add('over'); } };
  main.ondragleave = (e) => { if (!main.contains(e.relatedTarget)) main.classList.remove('over'); };
  main.ondrop = (e) => { e.preventDefault(); main.classList.remove('over'); files.push(...e.dataTransfer.files); drawFiles(); };

  function list() {
    sheet('Чати', (b, close) => {
      const paint = () => { b.innerHTML = chats.length ? chats.map((c) => `<div class="chat-row"><button type="button" class="pick" data-o="${c.id}" aria-pressed="${c.id === current}">${icon('message-square', 18)}<span>${esc(c.title)}</span></button><button type="button" class="round" data-r="${c.id}" aria-label="Перейменувати">${icon('pencil', 17)}</button><button type="button" class="round" data-d="${c.id}" aria-label="Видалити">${icon('trash-2', 17)}</button></div>`).join('') : '<p class="muted">Ще немає жодного чату</p>'; };
      paint();
      b.onclick = async (e) => {
        const x = e.target.closest('button'); if (!x) return;
        const { o, r, d } = x.dataset;
        if (o) { current = o; close(); draw(); down(); }
        else if (r) { const c = byId(r), n = await ask('Назва чату', c.title); if (n) { c.title = n.slice(0, 34); touch(); paint(); draw(); } }
        else if (d) { if (live?.chat === d) stop(); const i = chats.findIndex((c) => c.id === d), [c] = chats.splice(i, 1); if (current === d) current = null; touch(); close(); draw(); toast('Чат видалено', { label: 'Повернути', run: () => { chats.splice(i, 0, c); touch(); draw(); } }); }
      };
    });
  }
  let rec = null;
  function dictate(mic) {
    if (rec) return rec.stop();
    hush();
    const before = inp.value, hint = inp.placeholder;
    const over = () => { rec = null; mic.classList.remove('live'); inp.placeholder = hint; };
    rec = listen({
      state: (st) => { mic.classList.toggle('live', st === 'listening'); inp.placeholder = st === 'listening' ? 'Слухаю, говори' : 'Розбираю…'; },
      done: (text) => { over(); if (text) inp.value = `${before} ${text}`.trim(); grow(); sendIcon(); inp.focus(); },
      fail: (m) => { over(); toast(m); },
    });
  }
  main.onclick = async (e) => {
    const s = e.target.closest('[data-say]');
    if (s) { inp.value = s.dataset.say; grow(); sendIcon(); if (!files.length) pick.click(); else inp.focus(); return; }
    const c = e.target.closest('[data-c]')?.dataset.c; if (!c) return;
    const chat = byId(current), id = e.target.closest('[data-id]')?.dataset.id, m = chat?.messages.find((x) => x.id === id);
    if (c === 'file') pick.click();
    else if (c === 'mic') dictate(e.target.closest('button'));
    else if (c === 'say') say(m.text);
    else if (c === 'new') { current = null; draw(); inp.focus(); }
    else if (c === 'list') list();
    else if (c === 'copy') navigator.clipboard?.writeText(m.text).then(() => toast('Скопійовано'), () => toast('Не вдалося скопіювати'));
    else if (c === 'again') { const i = chat.messages.indexOf(m), q = chat.messages[i - 1]; if (q && !live) { chat.messages.splice(i); answer(chat, q.text || 'Подивись на файл', q.paths || []); } }
    else if (c === 'yes' || c === 'no') { const a = m.approval; delete m.approval; draw(); try { await api(`/runs/${live.runId}/approvals/${a.id}`, 'POST', { approved: c === 'yes' }); } catch (err) { toast(err.message); } }
  };
  const models = async () => {
    if (!host.real) return;
    try {
      const all = await api('/models'), sel = $('.model', main);
      if (!all.length) return;
      sel.hidden = false; sel.innerHTML = all.map((m) => `<option value="${esc(m.id)}">${esc(m.name || m.id)}</option>`).join('');
      sel.value = store.get('model', all[0].id); sel.onchange = () => store.set('model', sel.value);
    } catch { /* the picker stays hidden */ }
  };
  const takePending = () => { if (!pending) return false; const p = pending; pending = null; current = null; send(p.text, p.files); draw(); down(); return true; };
  const offs = [on('chat-changed', draw), on('chat-pending', takePending), on('open-chat', (id) => { current = id === 'new' ? null : id; draw(); down(); }), on('host', models), on('prefs', draw)];
  models(); draw(); down();
  if (!takePending() && innerWidth > 760) inp.focus({ preventScroll: true });
  return () => { rec?.cancel(); offs.forEach((f) => f()); main.ondragover = main.ondrop = main.ondragleave = main.onclick = null; main.classList.remove('over'); };
}
