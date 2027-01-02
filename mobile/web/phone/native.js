// The line between the page and Android (mobile/app/.../Bridge.kt). The page asks {n, do, …}; Android answers
// {n, ok, value} or {n, error}, sends {n, part} while something is still running, and {event} by itself.
const line = globalThis.skynetNative, waiting = new Map(), ears = {};
let last = 0;

line.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.event) { (ears[m.event] || []).forEach((fn) => fn(m.value)); return; }
  const w = waiting.get(m.n);
  if (!w) return;
  if ('part' in m) { w.part?.(m.part); return; }
  waiting.delete(m.n);
  if (m.ok) w.yes(m.value); else w.no(Object.assign(new Error(m.error || 'Телефон не виконав цю дію'), { code: m.code }));
};
const SHOWN = { notify: ['title', 'text'], busy: ['text'], bio: ['title'], 'web.show': ['title'] };
/** One thing done by Android. `part` hears the pieces of a long answer; `started` gets the number that stops it. */
export function native(what, args = {}, part = null, started = null) {
  return new Promise((yes, no) => {
    const n = ++last, say = globalThis.skynetSay; // there only when the interface is not in Ukrainian
    if (say) for (const k of SHOWN[what] || []) if (args[k]) args = { ...args, [k]: say(args[k]) };
    waiting.set(n, { yes, no, part });
    started?.(n);
    line.postMessage(JSON.stringify({ ...args, n, do: what }));
  });
}
export const heard = (event, fn) => { (ears[event] ||= []).push(fn); };

/** Requests go through Android: the accounts server and the model providers do not answer a web page. https only. */
export async function http(url, { method = 'GET', headers = {}, body = null } = {}) {
  const r = await native('http', { url, method, headers, body });
  return { ok: r.status >= 200 && r.status < 300, status: r.status, date: r.date, text: r.body, json() { return JSON.parse(r.body); } };
}
/** The same, but the text arrives piece by piece. Resolves with the status and, for a refusal, its text. */
export async function httpStream(url, { method = 'GET', headers = {}, body = null, signal } = {}, piece) {
  let id = 0;
  const stop = () => native('http.stop', { id }).catch(() => {});
  if (signal?.aborted) return { status: 0, text: '' };
  signal?.addEventListener('abort', stop, { once: true });
  try { const r = await native('http.stream', { url, method, headers, body }, piece, (n) => { id = n; }); return { status: r.status, text: r.body || '' }; }
  finally { signal?.removeEventListener('abort', stop); }
}
