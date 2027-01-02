// Speaking and listening. In the app the core does both (its own voice and its own recognition, on this computer);
// in a browser the browser's own are used, when it has them.
import { toast } from './lib.js';
import { host, post, socket } from './host.js';
import { pref } from './prefs.js';
import { ears } from './ears.js';

const phone = globalThis.skynetPhone; // Android speaks and listens by itself
const plain = (t) => String(t).replace(/```[\s\S]*?(```|$)/g, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, 'посилання').replace(/-{3,}/g, ' ').replace(/[*_#>|`~]+/g, ' ');
const bare = (t) => t.toLowerCase().replace(/[’ʼ`]/g, "'").match(/[\p{L}\d']+/gu) || [];
const HALT = /^(стоп|досить|зачекай|чекай|тихо|помовч)$/;

const COUNT = /^(нул|один|одн|два|дві|три|чотир|п'ят|шіст|шіс|сім|сем|вісім|вісе|восе|дев'ят|десят|сорок|сот|сто$|двіст|тисяч|гривен|гривн|відсот|градус|годин)/;
/** One word heard badly is still the same word: «Скай», «Скане» for «Скайнет». */
export function near(a, b) {
  if (a === b) return true;
  const n = Math.min(a.length, b.length), m = Math.max(a.length, b.length);
  if (n < 3) return false;
  if (b.startsWith(a.slice(0, Math.max(3, a.length - 1))) && a.length <= b.length) return true; // the end is not said yet
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) { let old = row[0]; row[0] = i; for (let j = 1; j <= b.length; j++) { const x = row[j]; row[j] = Math.min(x + 1, row[j - 1] + 1, old + (a[i - 1] !== b[j - 1])); old = x; } }
  return row[b.length] <= m * 0.4;
}
/** How much of what was heard is what is being said aloud, 0..1. Numbers are written there in digits, so they do not count. */
export function echoed(heard, said) {
  const words = /\d/.test(said.join('')) ? heard.filter((w) => !COUNT.test(w) && !/^\d/.test(w)) : heard;
  return words.length ? words.filter((w) => said.some((s) => near(w, s))).length / words.length : 1;
}

/** The voices of the app: our own, made on this computer, and Microsoft's for those who like them more. */
export const VOICES = [['male', 'Чоловічий 1'], ['male2', 'Чоловічий 2'], ['male3', 'Чоловічий 3'], ['male4', 'Чоловічий 4'], ['male5', 'Чоловічий 5'],
  ['female', 'Жіночий 1'], ['female2', 'Жіночий 2'], ['female3', 'Жіночий 3'], ['female4', 'Жіночий 4'], ['female5', 'Жіночий 5'],
  ['online_male', 'Microsoft Остап, інтернет'], ['online_female', 'Microsoft Поліна, інтернет'], ['off', 'Вимкнено']];

let now = null, told = false; // what is being said; whether the person knows that another voice stands in
export function hush() { now?.drop(); now = null; phone?.hush(); window.speechSynthesis?.cancel(); }

/** Where the next piece to say ends in the text, 0 when it is not written yet. A sentence, or the first part of a long first one. */
export function cut(text, first, whole) {
  const end = /[.!?…]+["»”)]*\s+(?=["«“„(—–-]?\s?[A-ZА-ЯҐЄІЇ\d])|\n+/gu;
  for (let m; (m = end.exec(text));) if (bare(text.slice(0, m.index)).join('').length > 5) return m.index + m[0].length; // «1.» alone is not a sentence
  if (text.length > (first ? 90 : 260)) {
    const near = text.slice(0, first ? 90 : 260), at = Math.max(near.lastIndexOf(', '), near.lastIndexOf(': '), near.lastIndexOf(' — '));
    return at > 25 ? at + 2 : near.lastIndexOf(' ') + 1 || near.length;
  }
  return whole ? text.length : 0;
}

/** Says a text that may still be being written: feed(all of it so far), then end(the final one).
    Each sentence is made while the one before it sounds. fn: {start(), done()}; done is called once, whatever the reason.
    Returns null when nothing can be said. */
export function reader(fn = {}) {
  hush();
  if (host.real && pref('voice') === 'off') { toast('Озвучку вимкнено в Налаштуваннях → Голос'); return null; }
  if (!host.real && !window.speechSynthesis) { toast('Цей браузер не вміє говорити вголос'); return null; }
  const pieces = [], abort = new AbortController();
  let fed = '', at = 0, closed = false, over = false, playing = null, wake = null, started = false, quietAt = 0;
  const finish = () => { if (over) return; over = true; quietAt = Date.now(); if (now === me) now = null; fn.done?.(); };
  const make = (p) => (p.sound ??= (async () => {
    const r = await post('/voice/speak', JSON.stringify({ text: p.text, voice: pref('voice') }), 'application/json', abort.signal);
    if (!told && !pref('voice').startsWith('online') && r.headers.get('content-type')?.includes('mpeg')) { told = true; toast('Завантажую свій голос, це один раз. Поки говорю голосом Microsoft'); }
    return r.blob();
  })());
  const play = (blob) => new Promise((res, rej) => {
    playing = new Audio(URL.createObjectURL(blob));
    const { src } = playing, end = () => { setTimeout(() => URL.revokeObjectURL(src), 1000); res(); };
    playing.onended = playing.onpause = playing.onerror = end;
    playing.play().catch(rej);
  });
  const native = (text) => new Promise((res) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'uk-UA'; u.voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith('uk')) || null;
    u.onend = u.onerror = res; speechSynthesis.speak(u);
  });
  const add = (text) => { text = text.replace(/\s+/g, ' ').trim(); if (!bare(text).length) return; pieces.push({ text }); if (host.real && !phone && pieces.length <= me.n + 2) make(pieces.at(-1)).catch(() => {}); wake?.(); };
  const take = (whole) => { for (let n; (n = cut(fed.slice(at), !pieces.length, whole)) && fed.length > at;) { add(fed.slice(at, at + n)); at += n; } };
  const me = {
    n: 0,
    get on() { return !over; },
    feed(text) { if (over || closed) return; fed = plain(text); take(false); },
    note(text) { if (!over) add(text); },
    end(text) {
      if (over || closed) return;
      const all = plain(text);
      if (all.startsWith(fed.slice(0, at))) fed = all;
      else if (!fed.trimEnd().endsWith(all.trim())) { fed = all; at = 0; } // the answer was rewritten; otherwise it is the end of what was fed
      take(true); closed = true; wake?.();
    },
    drop() { if (over) return; abort.abort(); finish(); playing?.pause(); wake?.(); },
    /** The microphone heard Skynet itself, not the person. One stray word does not interrupt either, unless it asks to stop. */
    mine(text, final = true) {
      const words = bare(text);
      if (over && Date.now() - quietAt > 1500) return false;
      if (words.some((w) => HALT.test(w))) return false;
      const said = [...new Set(pieces.slice(Math.max(0, me.n - 3), me.n + 1).flatMap((p) => bare(p.text)))];
      return (!over && words.length < (final ? 2 : 3)) || echoed(words, said) >= 0.5;
    },
  };
  now = me;
  (async () => {
    try {
      for (; !over; me.n += 1) {
        while (!pieces[me.n] && !closed && !over) await new Promise((r) => { wake = r; });
        const p = pieces[me.n];
        if (!p || over) break;
        const sound = host.real && !phone ? await make(p) : null;
        if (over) break;
        if (sound && pieces[me.n + 1]) make(pieces[me.n + 1]).catch(() => {});
        if (!started) { started = true; fn.start?.(); }
        await (sound ? play(sound) : phone ? phone.speak(p.text) : native(p.text));
      }
    } catch (e) { if (!over) toast(`Голос Скайнета не відповів: ${e.message}`); }
    finish();
  })();
  return me;
}
/** Reads a finished text aloud; stops whatever was being said. `done` is called when it falls silent, whatever the reason.
    Returns false when nothing will be said (`done` is not called then). */
export function say(text, done) {
  if (!bare(plain(text)).length) { hush(); return false; }
  const r = reader({ done });
  r?.end(String(text).slice(0, 4800));
  return !!r;
}

const RATE = 16000, LOUD = 0.012;
/** The loudness of the microphone as a person feels it: a whisper or a quiet microphone moves the wave too, and is not
    taken for silence. Returns {level for the wave, voice: whether somebody speaks}. */
export function hearing() {
  let floor = 0.001, top = 0.02;
  return (rms) => {
    floor = Math.max(1e-5, Math.min(rms, floor * 1.003)); // the noise of the room
    top = Math.max(0.004, rms, top * 0.99);
    return { level: Math.max(0, rms - floor * 1.5) * Math.max(1, 0.06 / top), voice: rms > Math.min(LOUD, Math.max(0.0012, floor * 3)) };
  };
}
/** The last measured delays on this computer, ms: from the voice to the first word, and from the last sound to the finished text. */
export const delay = JSON.parse(localStorage.getItem('sk-mic-delay') || '{}');
const keepDelay = () => localStorage.setItem('sk-mic-delay', JSON.stringify(delay)); // of this computer, so not in the account

/** The microphone as 16 kHz Int16 pieces: each(buffer, loudness). Resolves to the function that ends it.
    When the core takes the sound of other programs out by itself, the browser must not touch the sound: what it does
    for calls spoils both the core's work and the voice. */
async function capture(each) {
  const raw = !!ears.clean;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: !raw, noiseSuppression: !raw, ...(raw ? { autoGainControl: false } : {}), channelCount: 1 } });
  const ctx = new AudioContext({ sampleRate: RATE }), node = ctx.createScriptProcessor(1024, 1, 1);
  ctx.createMediaStreamSource(stream).connect(node); node.connect(ctx.destination);
  node.onaudioprocess = (e) => {
    const data = e.inputBuffer.getChannelData(0), pcm = new Int16Array(data.length); let sum = 0;
    for (let i = 0; i < data.length; i++) { const x = Math.max(-1, Math.min(1, data[i])); pcm[i] = x * 32767; sum += x * x; }
    each(pcm.buffer, Math.sqrt(sum / data.length));
  };
  return () => { node.onaudioprocess = null; stream.getTracks().forEach((t) => t.stop()); ctx.close(); };
}

/** The microphone for something other than words: a spoken permission ('yes') or getting to know the voice ('learn').
    fn: {news(message), level(rms), over(error text or '')}. Returns the function that ends it. */
export function attend(what, fn) {
  let mic = null, over = false;
  const hearIt = hearing();
  const ws = socket(`/ears/${what}`), waiting = [];
  const end = (error = '') => { if (over) return; over = true; mic?.(); ws.onmessage = ws.onclose = null; ws.close(); fn.over?.(error); };
  ws.addEventListener('open', () => waiting.splice(0).forEach((x) => ws.send(x)));
  ws.onclose = () => end('Зв’язок із ядром обірвався');
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'error') end(m.message); else if (m.type === 'end') end(); else fn.news(m); };
  capture((pcm, rms) => { if (over) return; if (ws.readyState === 1) ws.send(pcm); else waiting.push(pcm); fn.level?.(hearIt(rms).level); })
    .then((stop) => { if (over) stop(); else mic = stop; }, () => end('Немає доступу до мікрофона'));
  return end;
}

/** Live words from the microphone.
    fn: {state('listening'|'thinking'), words(text) while the person speaks, level(rms), done(text), fail(message)}.
    o.turn: ends by itself when the person has said their piece (a conversation); otherwise it listens until stop(),
    or until half a minute of silence. o.with: a reader that is speaking meanwhile: its own words are not taken for the
    person's, and nobody is hurried until it ends. Returns {stop, cancel}. */
export function listen(fn, o = {}) {
  if (phone) return phone.listen(fn);
  let mic = null, ws = null, over = false, stopped = 0, ready = false;
  const hearIt = hearing();
  let said = '', guess = '', voiceAt = 0, rest = 0, quietAt = Date.now(), seen = false, odd = false;
  const waiting = [], all = () => `${said} ${guess}`.trim();
  const release = () => { mic?.(); mic = null; };
  const finish = (error) => {
    if (over) return;
    over = true; release(); clearTimeout(rest);
    if (ws) { ws.onmessage = ws.onclose = null; ws.close(); }
    if (stopped && !error) { delay.last = Date.now() - stopped; keepDelay(); }
    if (error && !all()) fn.fail(error); else { fn.done(all()); if (error) toast(error); } // what was heard is never lost
  };
  const stop = () => {
    if (over || stopped) return;
    stopped = Date.now(); release(); fn.state('thinking');
    if (ready) ws.send('{"type":"end"}');
    setTimeout(() => finish(all() ? '' : ears.model.part != null ? `Модель мови ще завантажується, ${Math.round(ears.model.part * 100)}%. Спробуй трохи згодом` : 'Розпізнавання не відповіло'), 20000);
  };
  const send = (x) => { if (ready) ws.send(x); else waiting.push(x); };
  (async () => {
    // the line and the microphone open together; what is said meanwhile waits and is not lost
    ws = socket('/ears/mic');
    ws.onopen = () => { ready = true; waiting.splice(0).forEach((x) => ws.send(x)); if (stopped) ws.send('{"type":"end"}'); };
    ws.onclose = () => finish('Зв’язок із ядром обірвався');
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === 'error') return finish(m.message);
      if (m.type === 'end') return finish();
      if (m.type === 'stranger') { if (!odd) toast(m.message); odd = true; return; }
      if (m.text && !said && !guess && o.with?.mine(m.text, m.final)) return;
      if (m.final) { said = `${said} ${m.text}`.trim(); guess = ''; } else guess = m.text;
      if (m.text && !seen) { seen = true; if (voiceAt) { delay.first = Date.now() - voiceAt; keepDelay(); } }
      if (m.text) quietAt = Date.now();
      fn.words?.(all());
      // a conversation: after a finished phrase the person has a moment to go on
      if (o.turn) { clearTimeout(rest); if (m.final && m.text) rest = setTimeout(finish, m.command ? 0 : 300); } // a plain command is whole already
    };
    try { mic = await capture((pcm, rms) => {
      if (over || stopped) return;
      const now = Date.now(), { level, voice } = hearIt(rms);
      send(pcm); fn.level?.(level);
      if (o.with?.on || ears.model.part != null) quietAt = now; // the model is still on its way: that is not silence
      if (voice) { voiceAt ||= now; quietAt = now; }
      if (now - quietAt > (o.turn && !seen ? 9000 : 30000)) stop();
    }); }
    catch { return finish('Немає доступу до мікрофона'); }
    if (over || stopped) return release();
    fn.state('listening');
  })();
  return { stop, cancel: () => { if (over) return; said = guess = ''; finish(); } };
}
