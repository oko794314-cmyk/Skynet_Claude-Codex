// The chat's input: a small pill that springs open into a card with the model, the permission
// mode, attachments and one round button: it starts a voice talk, and turns into send, stop or «Завершити».
// After the «prompt input» component the person picked, rebuilt for this app without React.
import { $, $$, icon, esc, store, toast, calm, on } from '../core/lib.js';
import { host, api } from '../core/host.js';
import { listen, hush } from '../core/voice.js';
import { ears } from '../core/ears.js';
import { giveFile, openRecords } from './records.js';
import { pref } from '../core/prefs.js';
import { openTab } from '../core/shell.js';

const size = (n) => n > 1e6 ? `${(n / 1e6).toFixed(1)} МБ` : `${Math.max(1, Math.round(n / 1e3))} КБ`;
const BARS = 90; // as many as the widest field shows; a narrow one hides the oldest
const MODES = { ask: ['Питає', 'shield', 'Питає перед кожною дією'], smart: ['Сам', 'zap', 'Питає тільки про ризиковане'] };
// what was typed survives a switch of tabs
let draft = '', kept = [];

/** root: where to put it. o: {send(text, files), stop(), running(), talk() starts or ends the voice talk, talking() its state or ''} */
export function composer(root, o) {
  root.innerHTML = `<div class="pi">
    <div class="pi-tray"><div></div></div>
    <form class="pi-card">
      <button type="button" class="pi-ghost" data-pi="open">Напиши, що зробити</button>
      <textarea rows="1" aria-label="Повідомлення" placeholder="Напиши, що зробити"></textarea>
      <i class="pi-fade top"></i><i class="pi-fade bottom"></i>
      <div class="pi-bar">
        <div class="pi-model"><button type="button" class="pi-chip" data-pi="models" aria-haspopup="listbox" aria-expanded="false" title="Вибрати модель">${icon('brain', 15)}<span class="pi-morph"><b>Модель</b></span>${icon('chevron-down', 13)}</button><div class="pi-pop" role="listbox" aria-label="Модель"><i class="pi-hover"></i></div></div>
        <button type="button" class="pi-chip" data-pi="perm" hidden></button>
      </div>
      <button type="button" class="pi-tool pi-attach" data-pi="file" aria-label="Додати файл" title="Додати файл">${icon('plus', 20, 2)}</button>
      <div class="pi-live" aria-hidden="true"><b></b><div class="pi-wave">${'<i></i>'.repeat(BARS)}</div></div>
      <button type="button" class="pi-tool pi-no" data-pi="drop" aria-label="Скасувати" title="Скасувати">${icon('x', 18, 2.2)}</button>
      <button type="button" class="pi-tool pi-mic" data-pi="mic" aria-label="Сказати голосом" title="Сказати голосом" aria-pressed="false">${icon('mic', 18, 2)}${icon('check', 19, 2.4)}</button>
      <button type="button" class="pi-go" data-pi="go"><span class="a-send">${icon('arrow-up', 19, 2.4)}</span><span class="a-stop"><i></i></span><span class="a-talk">${icon('audio-lines', 19, 2.2)}</span><span class="a-end">${icon('x', 16, 2.6)}<b>Завершити</b></span></button>
      <input type="file" multiple hidden>
    </form></div>`;
  const box = $('.pi', root), card = $('.pi-card', box), ta = $('textarea', box), pick = $('[type=file]', box), tray = $('.pi-tray>div', box), go = $('.pi-go', box), mic = $('.pi-mic', box);
  const model = $('.pi-model', box), pop = $('.pi-pop', box), perm = $('[data-pi=perm]', box), bars = $$('.pi-wave i', box), word = $('.pi-live b', box), hint = ta.placeholder;
  let files = kept, open = false, rec = null, heard = false, urls = new Map();
  ta.value = draft;

  const url = (f) => urls.get(f) || urls.set(f, URL.createObjectURL(f)).get(f);
  const full = () => ta.value.trim() || files.length;

  function state() {
    const running = o.running(), talking = o.talking(), typed = full() && !heard;
    const act = rec || typed ? 'send' : talking ? 'end' : running ? 'stop' : 'talk';
    if (go.dataset.act !== act) { go.dataset.act = act; go.title = { send: 'Надіслати', stop: 'Стоп', talk: 'Розмова голосом', end: 'Завершити' }[act]; go.setAttribute('aria-label', go.title); }
    mic.setAttribute('aria-pressed', !!rec);
    mic.title = rec ? 'Готово' : 'Сказати голосом'; mic.setAttribute('aria-label', mic.title);
    if (!rec) { word.textContent = talking; ta.placeholder = talking ? 'Говори, слова з’являться тут' : hint; }
    box.dataset.talk = { 'Слухаю': 'listen', 'Кажу': 'speak' }[talking] || (talking ? 'think' : '');
    box.classList.toggle('talk', !!talking && !rec);
    box.classList.toggle('open', open || !!full() || !!rec || running || !!talking);
    box.classList.toggle('has-files', files.length > 0);
    box.classList.toggle('rec', !!rec);
    fades();
  }
  function grow() {
    const was = ta.style.height;
    ta.style.transition = 'none'; ta.style.height = '0px';
    const need = ta.scrollHeight;
    ta.style.height = was; void ta.offsetHeight; ta.style.transition = '';
    const h = Math.max(52, Math.min(need, 168));
    ta.style.height = `${h}px`;
    card.style.setProperty('--th', `${h}px`);
    ta.classList.toggle('long', need > 168);
  }
  function fades() {
    $('.pi-fade.top', box).style.opacity = Math.min(1, ta.scrollTop / 20);
    $('.pi-fade.bottom', box).style.opacity = ta.scrollHeight - ta.clientHeight - ta.scrollTop > 8 ? 1 : 0;
  }
  function drawFiles() {
    tray.innerHTML = files.map((f, i) => `<figure style="--i:${i}" title="${esc(f.name)}">${f.type.startsWith('image/')
      ? `<button type="button" class="pi-thumb" data-zoom="${i}" aria-label="Переглянути ${esc(f.name)}"><img src="${url(f)}" alt=""></button>`
      : `<div class="pi-doc">${icon('file-text', 18)}<span><b>${esc(f.name)}</b><small>${size(f.size)}</small></span></div>`}
      <button type="button" class="pi-x" data-x="${i}" aria-label="Прибрати ${esc(f.name)}">${icon('x', 11, 3)}</button></figure>`).join('');
    state();
  }
  const keep = () => { draft = ta.value; kept = files; };
  const add = (list) => {
    const long = [...list].find((f) => f.size > 50 * 2 ** 20 && /^(audio|video)\//.test(f.type));
    if (long) { giveFile(long); openRecords(); list = [...list].filter((f) => f !== long); } // too big for a message: straight to the summary
    files = [...files, ...list].slice(0, 12); keep(); drawFiles(); ta.focus(); };
  function set(text) { ta.value = text; open = true; keep(); state(); grow(); ta.focus(); }

  function submit() {
    if (rec) { rec.then = submit; rec.stop(); return; } // said and sent at once: first the last words
    if (!full()) return ta.focus();
    if (heard) return; // these words are already on their way: the talk sends them itself
    const text = ta.value.trim(), f = files;
    files = []; ta.value = ''; keep(); grow(); drawFiles();
    o.send(text, f);
    state();
  }
  /** The voice runs through the bars from right to left, the newest sound at the right. */
  const loud = Array(BARS).fill(0);
  const paint = () => bars.forEach((b, i) => { b.style.scale = `1 ${Math.max(.12, Math.min(1, loud[i] * 9))}`; });
  function level(v) { loud.shift(); loud.push(v); paint(); }
  function still() { loud.fill(0); bars.forEach((b) => { b.style.scale = ''; }); }
  function dictate() {
    if (rec) return rec.stop();
    if (!host.real) return toast('Голос працює в додатку на ноутбуці');
    hush();
    const before = ta.value.trim();
    const put = (text) => { ta.value = `${before} ${text}`.trim(); keep(); state(); grow(); ta.scrollTop = ta.scrollHeight; };
    const over = () => { quiet(); const then = rec?.then; rec = null; ta.placeholder = hint; box.classList.remove('thinking'); still(); state(); ta.focus(); then?.(); };
    let at = '';
    const tell = () => { ta.placeholder = at === 'thinking' ? 'Дослуховую…' : ears.model.part == null ? 'Говори, слова з’являться тут' : `Завантажую модель мови, це один раз: ${Math.round(ears.model.part * 100)}%`; };
    const quiet = on('ears', tell);
    rec = listen({
      state: (st) => { at = st; tell(); box.classList.toggle('thinking', st !== 'listening'); },
      level,
      words: put,
      done: (text) => { if (text) put(text); over(); },
      fail: (m) => { if (rec) rec.then = null; over(); toast(m); },
    });
    rec.before = before;
    state();
  }
  /** Dictation is thrown away: the field gets back what was in it. */
  function forget() {
    if (!rec) return;
    const { before } = rec; rec.then = null; rec.cancel();
    ta.value = before; keep(); state(); grow();
  }
  /** The picture flies out of its thumbnail and back into it. */
  function zoom(img, from) {
    const d = document.createElement('dialog');
    d.className = 'pi-zoom';
    d.innerHTML = `<img src="${img.src}" alt="">`;
    document.body.append(d); d.showModal();
    const big = $('img', d), move = () => { const a = from.getBoundingClientRect(), b = big.getBoundingClientRect(); return `translate(${a.left + a.width / 2 - b.left - b.width / 2}px,${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${a.width / b.width},${a.height / b.height})`; };
    const run = (back) => calm() ? null : big.animate(back ? [{ transform: 'none' }, { transform: move() }] : [{ transform: move() }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,1.2,.35,1)', fill: 'forwards' });
    big.decode().then(() => run(false), () => {});
    const shut = () => { const a = run(true); d.classList.add('out'); if (a) a.onfinish = () => d.remove(); else d.remove(); };
    d.onclick = shut;
    d.oncancel = (e) => { e.preventDefault(); shut(); };
  }

  /* ---------- the model list: one highlight slides between the rows ---------- */
  const light = $('.pi-hover', pop);
  const show = (on_) => { pop.classList.toggle('on', on_); $('[data-pi=models]', box).setAttribute('aria-expanded', on_); };
  pop.onpointerover = (e) => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    light.style.cssText = `opacity:1;height:${b.offsetHeight}px;translate:0 ${b.offsetTop}px`;
  };
  pop.onpointerleave = () => { light.style.opacity = 0; };
  function name(text) {
    const m = $('.pi-morph', box), b = $('b', m);
    if (b.textContent === text) return;
    const was = m.offsetWidth;
    b.textContent = text;
    if (!calm() && was) { m.animate([{ width: `${was}px` }, { width: `${b.offsetWidth}px` }], { duration: 420, easing: 'cubic-bezier(.2,1.5,.4,1)' }); b.animate([{ opacity: 0, scale: .9 }, { opacity: 1, scale: 1 }], { duration: 300 }); }
  }
  let all = [];
  /** The list always ends with the way to connect one more model. */
  function rows(sel, note) {
    $$('[data-m],[data-connect],p', pop).forEach((x) => x.remove());
    pop.insertAdjacentHTML('beforeend', (note ? `<p class="muted">${note}</p>` : '') + all.map((m) => `<button type="button" role="option" data-m="${esc(m.id)}" aria-selected="${m.id === sel?.id}">${esc(m.name || m.id)}</button>`).join('')
      + `<button type="button" class="pi-connect" data-connect>${icon('plus', 14)}Підключити модель</button>`);
  }
  async function load() {
    if (!host.real) return rows(null, 'Моделі з’являться в додатку на ноутбуці');
    try {
      all = await api('/models');
      const sel = all.find((m) => m.id === store.get('model', '')) || all[0];
      name(sel ? sel.name || sel.id : 'Немає моделі');
      rows(sel, sel ? '' : 'Ще не підключено жодної');
    } catch { rows(null, 'Ядро не віддало список'); }
    try { permission((await api('/agent/permissions')).mode); } catch { /* an older core */ }
  }
  function permission(mode) {
    const m = MODES[mode] ? mode : 'ask';
    perm.hidden = false; perm.dataset.mode = m; perm.title = MODES[m][2];
    perm.innerHTML = `${icon(MODES[m][1], 15)}<span>${MODES[m][0]}</span>`;
  }

  card.onsubmit = (e) => { e.preventDefault(); submit(); };
  card.onpointerdown = (e) => { // the empty parts of the card type into the field
    if (e.target === ta || e.target.closest('button') || !box.classList.contains('open')) return;
    e.preventDefault(); ta.focus();
  };
  card.onclick = async (e) => {
    const b = e.target.closest('[data-pi]'), m = e.target.closest('[data-m]');
    if (e.target.closest('[data-connect]')) { show(false); sessionStorage.setItem('sk-settings', 'models'); return openTab('settings'); }
    if (m) { store.set('model', m.dataset.m); name(all.find((x) => x.id === m.dataset.m)?.name || m.dataset.m); $$('[data-m]', pop).forEach((x) => x.setAttribute('aria-selected', x === m)); show(false); ta.focus(); return; }
    if (!b) return;
    const act = b.dataset.pi;
    if (act === 'open') { open = true; state(); ta.focus(); }
    else if (act === 'file') pick.click();
    else if (act === 'models') { if (!pop.classList.contains('on')) load(); show(!pop.classList.contains('on')); }
    else if (act === 'perm') {
      const next = perm.dataset.mode === 'ask' ? 'smart' : 'ask';
      try { await api('/agent/permissions', 'PUT', { mode: next }); permission(next); toast(MODES[next][2]); } catch (err) { toast(err.message); }
    } else if (act === 'mic') dictate();
    else if (act === 'drop') forget();
    else if (act === 'go') {
      if (go.dataset.act === 'send') submit();
      else if (go.dataset.act === 'stop') o.stop();
      else o.talk();
    }
  };
  box.onclick = (e) => {
    const x = e.target.closest('[data-x]'), z = e.target.closest('[data-zoom]');
    if (x) {
      const fig = x.closest('figure'), f = files[+x.dataset.x];
      const done = () => { files = files.filter((y) => y !== f); URL.revokeObjectURL(urls.get(f)); urls.delete(f); keep(); drawFiles(); };
      if (calm()) done(); else fig.animate([{}, { scale: 0, opacity: 0 }], { duration: 180, fill: 'forwards' }).onfinish = done;
    } else if (z) zoom($('img', z), z);
  };
  ta.onfocus = () => { open = true; state(); };
  box.addEventListener('focusout', (e) => { if (box.contains(e.relatedTarget)) return; setTimeout(() => { if (box.contains(document.activeElement)) return; open = false; show(false); state(); }, 120); });
  ta.oninput = () => { rec?.cancel(); keep(); state(); grow(); };
  ta.onscroll = fades;
  ta.onpaste = (e) => { if (e.clipboardData.files.length) { e.preventDefault(); add(e.clipboardData.files); } };
  ta.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing && (pref('enterSends') ? !e.shiftKey : e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
    else if (e.key === 'Escape') { if (pop.classList.contains('on')) show(false); else if (!full()) ta.blur(); }
  };
  pick.onchange = () => { add(pick.files); pick.value = ''; };
  const outside = (e) => { if (!model.contains(e.target)) show(false); };
  addEventListener('pointerdown', outside, true);
  const off = on('host', load);
  load(); drawFiles(); grow();
  return {
    add, set, level, refresh: () => { if (!o.talking() && !rec) still(); state(); },
    /** Words of a spoken conversation, shown as they are heard; a draft is not touched. */
    hear: (text) => { if (heard || !ta.value) { heard = !!text; ta.value = text; state(); grow(); ta.scrollTop = ta.scrollHeight; } },
    focus: () => { open = true; state(); ta.focus({ preventScroll: true }); },
    destroy: () => { keep(); rec?.cancel(); off(); removeEventListener('pointerdown', outside, true); urls.forEach((u) => URL.revokeObjectURL(u)); },
  };
}
