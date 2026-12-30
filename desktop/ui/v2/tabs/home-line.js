// The command line: says what will happen while you type, does it on Enter.
import { $, $$, icon, esc, toast, dayKey } from '../core/lib.js';
import { levels, evening } from '../core/sound.js';
import { scene, setScene, SCENES } from '../core/scene.js';
import { run as runAct } from '../core/actions.js';
import { log } from '../core/log.js';
import { flows, runLocal, runRemote } from './flows.js';
import { sendToChat } from './chat.js';
import { say } from '../core/shell.js';
import { timer } from '../core/timer.js';
import { music } from '../core/music.js';
import { weather } from '../core/weather.js';
import { tasks } from '../core/tasks.js';
import { apps } from '../core/apps.js';
import { host } from '../core/host.js';
import { listen } from '../core/voice.js';
import { parse } from './home-commands.js';

const LEVEL = { volume: ['Гучність', 'volume-2'], warmth: ['Тепло екрана', 'sun'] };
const FACE = { digits: 'цифри', arrows: 'стрілки', words: 'слова' };
const dayWord = (k) => k === dayKey() ? '' : k === dayKey(new Date(Date.now() + 864e5)) ? ', завтра' : `, ${new Date(`${k}T12:00`).toLocaleDateString('uk', { day: 'numeric', month: 'long' })}`;
const describe = (a) => ({
  level: () => [LEVEL[a.key][1], `${LEVEL[a.key][0]} ${levels.get(a.key)} → ${a.to}`],
  timer: () => ['timer', `Таймер ${timer.text(a.sec)}`],
  task: () => ['list-checks', `${a.rest}${a.time ? `, ${a.time}` : ''}${dayWord(a.day)}`],
  note: () => ['sticky-note', 'Запишу в нотатку'],
  scene: () => ['image', `Фон «${SCENES[a.id][0]}»`],
  clock: () => ['clock', `Годинник: ${FACE[a.to]}`],
  music: () => ['music', { play: 'Увімкну музику', pause: 'Пауза', next: 'Наступна пісня' }[a.do]],
  weather: () => ['cloud-sun', 'Скажу погоду'],
  app: () => ['app-window', `Відкрию ${a.app.n}`],
}[a.type]());

/** Slider sheet: the phrase in big letters, each coloured word tied to its slider. Everything changes live. */
function showLevels(text, marks, acts, done) {
  const was = Object.fromEntries(acts.map((a) => [a.key, levels.get(a.key)]));
  let html = esc(text);
  marks.filter((m) => m).forEach((m, i) => { const at = html.toLowerCase().indexOf(m); if (at >= 0) html = `${html.slice(0, at)}<b data-w="${i}">${html.slice(at, at + m.length)}</b>${html.slice(at + m.length)}`; });
  const d = document.createElement('dialog');
  d.className = 'one';
  d.innerHTML = `<h2>${html}</h2><svg class="wires" aria-hidden="true"></svg><div class="cards">${acts.map((a) => `<label data-key="${a.key}"><span>${icon(LEVEL[a.key][1], 19)}<b>${LEVEL[a.key][0]}</b><i>${was[a.key]} →</i><output>${was[a.key]}</output></span><div class="bar" style="--was:${was[a.key]}%"><input type="range" min="0" max="100" value="${was[a.key]}"></div></label>`).join('')}</div>
    <div class="acts"><button type="button" class="btn main" data-do="keep">${icon('corner-down-left', 18)}Залишити так</button><button type="button" class="btn" data-do="back">Повернути</button><button type="button" class="btn" data-do="always">Завжди так увечері</button></div><p>Зміни видно одразу. Повзунок можна потягнути рукою.</p>`;
  document.body.append(d);
  const set = (key, v) => { const c = $(`[data-key=${key}]`, d), r = $('input', c); r.value = v; r.style.setProperty('--v', `${v}%`); $('output', c).textContent = Math.round(v); levels.set(key, v); };
  let raf = 0;
  const wires = () => {
    const o = d.getBoundingClientRect(), svg = $('.wires', d);
    svg.innerHTML = $$('h2 b', d).map((w) => {
      const c = $$('.cards label', d)[w.dataset.w]; if (!c) return '';
      const a = w.getBoundingClientRect(), b = c.getBoundingClientRect();
      const x1 = a.left + a.width / 2 - o.left, y1 = a.bottom - o.top + 8, x2 = b.left + b.width / 2 - o.left, y2 = b.top - o.top + d.scrollTop, my = (y1 + y2) / 2;
      return y2 - y1 < 14 || b.top > $('.cards label', d).getBoundingClientRect().top + 4 ? '' : `<path pathLength="1" d="M${x1} ${y1}C${x1} ${my} ${x2} ${my} ${x2} ${y2}"/><circle cx="${x1}" cy="${y1}" r="4"/><circle cx="${x2}" cy="${y2}" r="4"/>`;
    }).join('');
  };
  let kept = false;
  d.oninput = (e) => { cancelAnimationFrame(raf); set(e.target.closest('label').dataset.key, +e.target.value); };
  d.onclick = (e) => {
    const b = e.target.closest('[data-do]')?.dataset.do; if (!b) return;
    kept = b !== 'back';
    if (b === 'always') { evening.set(Object.fromEntries(acts.map((a) => [a.key, levels.get(a.key)]))); say({ icon: 'sun', text: `Щовечора о ${evening.at} буде так само` }); }
    d.close();
  };
  d.onkeydown = (e) => { if (e.key === 'Enter' && !e.target.closest('button')) { e.preventDefault(); kept = true; d.close(); } };
  d.onclose = () => { cancelAnimationFrame(raf); removeEventListener('resize', wires); if (!kept) acts.forEach((a) => levels.set(a.key, was[a.key])); d.remove(); done(); };
  d.showModal(); wires(); addEventListener('resize', wires);
  $('[data-do=keep]', d).focus({ focusVisible: false });
  const t0 = performance.now(); // the slider travels to its new place, the sound and the screen follow
  const go = (t) => { const k = Math.min(1, (t - t0) / 700), e = 1 - (1 - k) ** 3; acts.forEach((a) => set(a.key, was[a.key] + (a.to - was[a.key]) * e)); if (k < 1) raf = requestAnimationFrame(go); };
  raf = requestAnimationFrame(go);
}

export function mountLine(box, home) {
  let files = [], rec = null;
  box.innerHTML = `<div class="files" hidden></div><form class="line"><input aria-label="Команда" placeholder="Напиши, що зробити" autocomplete="off" enterkeyhint="go" maxlength="500"><input type="file" multiple hidden>
    <button type="button" class="round" data-l="file" aria-label="Додати файл">${icon('paperclip', 20)}</button><button type="button" class="round" data-l="mic" aria-label="Сказати голосом">${icon('mic', 20)}</button><button class="go" aria-label="Виконати">${icon('arrow-up', 22, 2.2)}</button></form><div class="chips"></div>`;
  const f = $('form', box), inp = $('input', f), pick = $('[type=file]', f), chips = $('.chips', box), fbox = $('.files', box);

  const drawChips = () => {
    const v = inp.value.trim(), { acts } = parse(v, levels);
    if (v) { chips.innerHTML = acts.length ? acts.map((a) => { const [i, t] = describe(a); return `<span class="will">${icon(i, 17)}${esc(t)}</span>`; }).join('') : '<span class="will agent">Піде агенту в Чат</span>'; return; }
    const top = apps.all()[0];
    chips.innerHTML = `${top ? (!host.real && top.url ? `<a href="${esc(top.url)}" target="_blank" rel="noopener" data-c="link">Відкрити ${esc(top.n)}</a>` : `<button type="button" data-c="app">Відкрити ${esc(top.n)}</button>`) : ''}<button type="button" data-c="weather">Погода</button><button type="button" data-c="note">Записати думку</button>`;
  };
  const drawFiles = () => {
    fbox.hidden = !files.length;
    fbox.innerHTML = files.map((x, i) => `<div>${x.url ? `<img src="${x.url}" alt="">` : icon('file-text', 22)}<span><b>${esc(x.f.name)}</b><small>${x.f.size > 1e6 ? `${(x.f.size / 1e6).toFixed(1)} МБ` : `${Math.max(1, Math.round(x.f.size / 1e3))} КБ`}</small></span><button type="button" class="round" data-x="${i}" aria-label="Прибрати файл">${icon('x', 17, 2)}</button></div>`).join('');
  };
  const addFiles = (list) => { for (const x of list) { if (files.length >= 10) { toast('До десяти файлів за раз'); break; } files.push({ f: x, url: x.type.startsWith('image/') ? URL.createObjectURL(x) : '' }); } drawFiles(); inp.focus(); };

  function act(a) {
    if (a.type === 'timer') runAct({ kind: 'timer', value: Math.round(a.sec / 6) / 10 });
    else if (a.type === 'task') { tasks.add(a.rest, a.time, a.day); log.add('list-checks', `Нова справа: ${a.rest}`); say({ icon: 'list-checks', text: `Додав: ${describe(a)[1]}` }); }
    else if (a.type === 'note') { home.note(a.text); log.add('sticky-note', `Записав: ${a.text.slice(0, 60)}`); }
    else if (a.type === 'scene') { const old = { ...scene }; runAct({ kind: 'scene', value: a.id }); say({ icon: 'image', text: `Фон «${SCENES[a.id][0]}»`, actions: [{ label: 'Залишити', run: () => {} }, { label: 'Повернути', run: () => setScene(old) }] }); }
    else if (a.type === 'clock') home.face(a.to);
    else if (a.type === 'music') runAct({ kind: 'music', value: a.do });
    else if (a.type === 'weather') say({ icon: weather.now.icon, text: weather.now.sample ? 'Справжня погода буде в додатку, тут лише приклад' : weather.text() });
    else if (a.type === 'app') runAct({ kind: 'app', value: a.app.id });
  }
  f.onsubmit = (e) => {
    e.preventDefault();
    const text = inp.value.trim();
    if (!text && !files.length) { inp.focus(); return; }
    const low = text.toLowerCase(), flow = flows.all().find((x) => x.name.toLowerCase() === low || x.triggers?.phrases?.some((p) => p.toLowerCase() === low));
    if (!files.length && flow) { inp.value = ''; drawChips(); (host.real ? runRemote : runLocal)(flow); return; }
    const { acts, marks } = parse(text, levels);
    if (!acts.length || files.length) { // the rest is work for the agent: hand it to the chat
      sendToChat(text, files.map((x) => x.f));
      return;
    }
    const lv = acts.filter((a) => a.type === 'level');
    acts.filter((a) => a.type !== 'level').forEach(act);
    inp.value = ''; drawChips();
    if (lv.length) { inp.blur(); showLevels(text, marks, lv, () => { if (innerWidth > 760) inp.focus(); }); }
  };
  inp.oninput = drawChips;
  inp.onkeydown = (e) => { if (e.key === 'Escape' && inp.value) { e.stopPropagation(); inp.value = ''; drawChips(); } };
  chips.onclick = (e) => {
    const c = e.target.closest('[data-c]')?.dataset.c;
    if (c === 'app' || c === 'link') { apps.open(apps.all()[0]); log.add(apps.all()[0].i, `Відкрив ${apps.all()[0].n}`); }
    else if (c === 'weather') act({ type: 'weather' });
    else if (c === 'note') { inp.value = 'Запиши '; inp.focus(); drawChips(); }
  };
  fbox.onclick = (e) => { const x = e.target.closest('[data-x]'); if (x) { const [d] = files.splice(+x.dataset.x, 1); if (d.url) URL.revokeObjectURL(d.url); drawFiles(); } };
  pick.onchange = () => { addFiles(pick.files); pick.value = ''; };
  $('[data-l=file]', f).onclick = () => pick.click();
  const mic = $('[data-l=mic]', f);
  mic.onclick = () => {
    if (rec) { rec.stop(); return; }
    if (host.real) {
      const before = inp.value;
      rec = listen({
        state: (st) => { mic.classList.toggle('live', st === 'listening'); inp.placeholder = st === 'listening' ? 'Слухаю, говори' : 'Розбираю…'; },
        words: (text) => { inp.value = `${before} ${text}`.trim(); },
        done: (text) => { rec = null; mic.classList.remove('live'); inp.placeholder = 'Напиши, що зробити'; if (text) inp.value = `${before} ${text}`.trim(); drawChips(); inp.focus(); },
        fail: (m) => { rec = null; mic.classList.remove('live'); inp.placeholder = 'Напиши, що зробити'; toast(m); },
      });
      rec.abort = rec.cancel;
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { toast('Голос працюватиме в додатку, цей браузер його не вміє'); return; }
    rec = new SR(); rec.lang = 'uk-UA'; rec.interimResults = true;
    const before = inp.value;
    rec.onresult = (e) => { inp.value = `${before} ${[...e.results].map((r) => r[0].transcript).join('')}`.trim(); drawChips(); };
    rec.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') toast('Тут немає доступу до мікрофона. У додатку голос працюватиме'); };
    rec.onend = () => { rec = null; mic.classList.remove('live'); inp.focus(); };
    mic.classList.add('live');
    try { rec.start(); } catch { rec.onend(); }
  };
  const over = (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); f.classList.add('over'); } };
  const drop = (e) => { f.classList.remove('over'); if (e.dataTransfer?.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files); } };
  const out = (e) => { if (!e.relatedTarget) f.classList.remove('over'); };
  document.addEventListener('dragover', over); document.addEventListener('drop', drop); document.addEventListener('dragleave', out);
  drawChips();
  return { redraw: drawChips, focus: () => inp.focus(), off() { rec?.abort(); files.forEach((x) => x.url && URL.revokeObjectURL(x.url)); document.removeEventListener('dragover', over); document.removeEventListener('drop', drop); document.removeEventListener('dragleave', out); } };
}
