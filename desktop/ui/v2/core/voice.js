// Speaking and listening. In the app the core does both (Ukrainian neural voice, its own recognition);
// in a browser the browser's own are used, when it has them.
import { toast } from './lib.js';
import { host, post, socket } from './host.js';
import { pref } from './prefs.js';

const phone = globalThis.skynetPhone; // Android speaks and listens by itself
let playing = null, turn = 0, after = null;
const ended = () => { const f = after; after = null; f?.(); };
export function hush() {
  turn++; ended();
  phone?.hush();
  window.speechSynthesis?.cancel();
  if (playing) { playing.pause(); URL.revokeObjectURL(playing.src); playing = null; }
}
function native(text) {
  if (!window.speechSynthesis) { toast('Цей браузер не вміє говорити вголос'); return false; }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'uk-UA'; u.voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith('uk')) || null;
  u.onend = u.onerror = ended;
  speechSynthesis.speak(u);
  return true;
}
/** Reads the text aloud; stops whatever was being said. `done` is called when it falls silent, whatever the reason.
    Returns false when nothing will be said (`done` is not called then). */
export function say(text, done) {
  hush();
  const clean = String(text).replace(/```[\s\S]*?```/g, ' ').replace(/[*_#>|`~]+/g, ' ').replace(/https?:\/\/\S+/g, 'посилання').trim().slice(0, 4800);
  if (!clean) return false;
  after = done || null;
  if (!host.real) return native(clean) || (after = null, false);
  if (pref('voice') === 'off') { after = null; toast('Озвучку вимкнено в Налаштуваннях → Голос'); return false; }
  if (phone) { const now = turn; phone.speak(clean).catch((e) => toast(e.message)).finally(() => { if (now === turn) ended(); }); return true; }
  const mine = turn;
  (async () => {
    try {
      const sound = await (await post('/voice/speak', JSON.stringify({ text: clean, voice: pref('voice') }), 'application/json')).blob();
      if (mine !== turn) return;
      playing = new Audio(URL.createObjectURL(sound));
      playing.onended = playing.onerror = ended;
      await playing.play();
    } catch (e) { if (mine === turn) { toast(`Голос Скайнета не відповів (${e.message}). Кажу системним`); if (!native(clean)) ended(); } }
  })();
  return true;
}

const RATE = 16000, LOUD = 0.012;
/** The last measured delays on this computer, ms: from the voice to the first word, and from the last sound to the finished text. */
export const delay = JSON.parse(localStorage.getItem('sk-mic-delay') || '{}');
const keepDelay = () => localStorage.setItem('sk-mic-delay', JSON.stringify(delay)); // of this computer, so not in the account

/** Live words from the microphone.
    fn: {state('listening'|'thinking'), words(text) while the person speaks, level(rms), done(text), fail(message)}.
    o.turn: ends by itself when the person has said their piece (a conversation); otherwise it listens until stop(),
    or until half a minute of silence. Returns {stop, cancel}. */
export function listen(fn, o = {}) {
  if (phone) return phone.listen(fn);
  let stream = null, ctx = null, ws = null, over = false, stopped = 0, ready = false;
  let said = '', guess = '', voiceAt = 0, rest = 0, quietAt = Date.now(), seen = false;
  const waiting = [], all = () => `${said} ${guess}`.trim();
  const release = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; ctx?.close(); ctx = null; };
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
    setTimeout(() => finish(all() ? '' : 'Розпізнавання не відповіло'), 20000);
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
      if (m.final) { said = `${said} ${m.text}`.trim(); guess = ''; } else guess = m.text;
      if (m.text && !seen) { seen = true; if (voiceAt) { delay.first = Date.now() - voiceAt; keepDelay(); } }
      if (m.text) quietAt = Date.now();
      fn.words?.(all());
      // a conversation: after a finished phrase the person has a moment to go on
      if (o.turn) { clearTimeout(rest); if (m.final && m.text) rest = setTimeout(finish, 300); }
    };
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }); }
    catch { return finish('Немає доступу до мікрофона'); }
    if (over || stopped) return release();
    ctx = new AudioContext({ sampleRate: RATE });
    const node = ctx.createScriptProcessor(1024, 1, 1);
    ctx.createMediaStreamSource(stream).connect(node); node.connect(ctx.destination);
    node.onaudioprocess = (e) => {
      if (over || stopped) return;
      const data = e.inputBuffer.getChannelData(0), pcm = new Int16Array(data.length); let sum = 0;
      for (let i = 0; i < data.length; i++) { const x = Math.max(-1, Math.min(1, data[i])); pcm[i] = x * 32767; sum += x * x; }
      const rms = Math.sqrt(sum / data.length), now = Date.now();
      send(pcm.buffer); fn.level?.(rms);
      if (rms > LOUD) { voiceAt ||= now; quietAt = now; }
      if (now - quietAt > (o.turn && !seen ? 9000 : 30000)) stop();
    };
    fn.state('listening');
  })();
  return { stop, cancel: () => { if (over) return; said = guess = ''; finish(); } };
}
