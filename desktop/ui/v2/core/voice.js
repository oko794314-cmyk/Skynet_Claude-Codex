// Speaking and listening. In the app the core does both (Ukrainian neural voice, Whisper);
// in a browser the browser's own are used, when it has them.
import { toast } from './lib.js';
import { host, post, api } from './host.js';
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

function wav(chunks, rate) {
  const n = chunks.reduce((a, c) => a + c.length, 0), all = new Float32Array(n);
  let o = 0; chunks.forEach((c) => { all.set(c, o); o += c.length; });
  const ratio = rate / 16000, len = Math.floor(n / ratio), buf = new ArrayBuffer(44 + len * 2), v = new DataView(buf);
  const tag = (p, t) => [...t].forEach((ch, i) => v.setUint8(p + i, ch.charCodeAt(0)));
  tag(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); tag(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); tag(36, 'data'); v.setUint32(40, len * 2, true);
  for (let i = 0; i < len; i++) {
    const a = Math.floor(i * ratio), b = Math.min(n, Math.floor((i + 1) * ratio)); let s = 0;
    for (let j = a; j < b; j++) s += all[j];
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s / Math.max(1, b - a))) * 32767, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

/** Records until the person stops talking (or calls stop), then gives the words.
    fn: {state('listening'|'thinking'), done(text), fail(message)}. Returns {stop, cancel}. */
export function listen(fn) {
  if (phone) return phone.listen(fn);
  let stream = null, ctx = null, over = false, heard = false, quietAt = 0;
  const chunks = [], started = Date.now();
  const release = () => { stream?.getTracks().forEach((t) => t.stop()); ctx?.close(); ctx = null; };
  const stop = async () => {
    if (over) return;
    over = true;
    const rate = ctx?.sampleRate;
    release();
    if (!chunks.length) return fn.done('');
    fn.state('thinking');
    try { fn.done((await (await post('/voice/transcribe?language=uk', wav(chunks, rate), 'audio/wav')).json()).text.trim()); }
    catch (e) { fn.fail(e.message); }
  };
  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch { over = true; return fn.fail('Немає доступу до мікрофона'); }
    if (over) return release();
    ctx = new AudioContext();
    const node = ctx.createScriptProcessor(4096, 1, 1);
    ctx.createMediaStreamSource(stream).connect(node); node.connect(ctx.destination);
    node.onaudioprocess = (e) => {
      if (over) return;
      const data = e.inputBuffer.getChannelData(0); chunks.push(new Float32Array(data));
      const rms = Math.sqrt(data.reduce((a, x) => a + x * x, 0) / data.length), loud = rms > 0.015, now = Date.now();
      fn.level?.(rms);
      if (loud) { heard = true; quietAt = now; }
      if ((heard && now - quietAt > 1600) || now - started > 60000 || (!heard && now - started > 9000)) stop();
    };
    fn.state('listening');
  })();
  return { stop, cancel: () => { over = true; release(); fn.done(''); } };
}

/** Which recogniser the core uses, for Settings. */
export const engines = () => api('/voice/engine');
