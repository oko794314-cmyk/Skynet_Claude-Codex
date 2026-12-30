// Skynet Free: the model every account gets without a key. A Cloudflare Worker in front of Workers AI.
// The model runs inside the same Cloudflare account (binding AI), so there is no provider key here or in the apps.
// A device of an account shows who it is once (/ticket) and then talks in the OpenAI shape with that ticket as the key.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { device, Fail, reply } from '../common.js';

const HOUR = 36e5, TICKET = 12 * HOUR;
const BODY = 1_500_000;      // characters; one screenshot is 100-400 thousand
const PROMPT = 24_000;       // tokens in one request: a whole day's share must not go in one go
const ANSWER = 2048;         // tokens in one answer
const PICTURE = 1200;        // tokens, roughly
const PER_MINUTE = 20;       // requests of one account

const today = () => new Date().toISOString().slice(0, 10); // the free share of Cloudflare starts anew at 00:00 UTC as well
const price = (env, input, output) => Math.ceil((input * env.IN_RATE + output * env.OUT_RATE) / 1e6);

// --- the counter: one for everybody, so two requests at once cannot both take the last share ----------
// Kept by day: t what everybody spent, a/<account> and h/<hardware> what they spent, in neurons (the unit Cloudflare bills in).
export class Meter {
  constructor(state, env) { Object.assign(this, { store: state.storage, env, recent: new Map() }); }

  async fetch(req) {
    const [what, x] = await req.json();
    return Response.json(await this[{ secret: 'secret', left: 'left', take: 'take', settle: 'settle' }[what]](x) ?? null);
  }

  async secret() {
    let s = await this.store.get('secret');
    if (!s) await this.store.put('secret', s = randomBytes(32).toString('hex'));
    return s;
  }

  async spent({ acc, hw }) {
    if (await this.store.get('day') !== today()) {
      const secret = await this.secret();
      await this.store.deleteAll();
      await this.store.put({ secret, day: today() });
    }
    const got = await this.store.get(['t', `a/${acc}`, `h/${hw}`]);
    return { all: got.get('t') || 0, own: Math.max(got.get(`a/${acc}`) || 0, got.get(`h/${hw}`) || 0), got };
  }

  /** Percent of today's share that this person still has. */
  async left(who) {
    const { all, own } = await this.spent(who), share = +this.env.PERSON;
    return all >= +this.env.TOTAL ? 0 : Math.max(0, Math.round((1 - own / share) * 100));
  }

  /** Books the highest possible price before the model starts. */
  async take({ acc, hw, cost }) {
    const now = Date.now(), last = (this.recent.get(acc) || []).filter((t) => t > now - 6e4);
    if (last.length >= PER_MINUTE) return 'often';
    const { all, own } = await this.spent({ acc, hw });
    if (own >= +this.env.PERSON) return 'person';
    if (all + cost > +this.env.TOTAL) return 'total';
    if (this.recent.size > 5000) this.recent.clear();
    this.recent.set(acc, [...last, now]);
    await this.add({ acc, hw, cost });
    return '';
  }

  /** The real price is known: the difference goes back. A request that ran over midnight changes nothing in the new day. */
  async settle({ day, ...x }) { if (day === today()) await this.add(x); }

  async add({ acc, hw, cost }) {
    const { got } = await this.spent({ acc, hw });
    await this.store.put(Object.fromEntries(['t', `a/${acc}`, `h/${hw}`].map((k) => [k, Math.max(0, (got.get(k) || 0) + cost)])));
  }
}

const meter = async (env, what, x) => (await env.METER.get(env.METER.idFromName('all')).fetch('https://meter/', { method: 'POST', body: JSON.stringify([what, x]) })).json();

// --- tickets -----------------------------------------------------------
let secret = '';
const sign = async (env, text) => createHmac('sha256', secret ||= await meter(env, 'secret')).update(text).digest();

async function ticket(env, body) {
  const { acc, id } = await device(env, body, 'free'), until = Date.now() + TICKET;
  const text = Buffer.from(JSON.stringify({ acc, hw: id, until })).toString('base64url');
  return { ticket: `${text}.${(await sign(env, text)).toString('base64url')}`, until, left: await meter(env, 'left', { acc, hw: id }) };
}

async function holder(env, req) {
  const [text = '', mark = ''] = (req.headers.get('authorization') || '').replace(/^Bearer /, '').split('.');
  const good = await sign(env, text), given = Buffer.from(mark, 'base64url');
  const who = given.length === good.length && timingSafeEqual(given, good) && JSON.parse(Buffer.from(text, 'base64url'));
  if (!who || who.until < Date.now()) throw new Fail(401, 'ticket', 'Вхід застарів. Повтори запит');
  return { acc: who.acc, hw: who.hw };
}

// --- the model ---------------------------------------------------------
const NO = {
  often: [429, 'often', 'Забагато запитів за хвилину. Зачекай трохи'],
  person: [429, 'person', 'Безкоштовну частку на сьогодні використано. Нова буде о 00:00 UTC. Або додай свій ключ у Налаштуваннях → Моделі'],
  total: [429, 'total', 'Безкоштовна модель на сьогодні закінчилась для всіх. Нова частка о 00:00 UTC. Або додай свій ключ у Налаштуваннях → Моделі'],
  busy: [503, 'busy', 'Безкоштовна модель зараз перевантажена. Спробуй за хвилину'],
};

/** Input tokens, counted high: about 3 characters a token for Ukrainian and JSON. */
export function weigh({ messages, tools }) {
  let pictures = 0;
  const text = JSON.stringify([messages, tools], (k, v) => {
    if (k !== 'image_url') return v;
    pictures += 1;
    return 0;
  });
  return Math.ceil(text.length / 3) + pictures * PICTURE;
}

function clean(body) {
  const { messages, tools } = body || {};
  if (!Array.isArray(messages) || !messages.length || (tools !== undefined && !Array.isArray(tools))) throw new Fail(400, 'json', 'Не розумію запит');
  for (const m of messages) for (const p of Array.isArray(m?.content) ? m.content : []) {
    if (p?.type === 'image_url' && !/^data:image\//.test(p.image_url?.url)) throw new Fail(400, 'image', 'Картинка має бути в самому запиті');
  }
  return { messages, ...(tools?.length ? { tools } : {}) }; // the model and its settings are ours to choose
}

async function chat(env, ctx, req) {
  const who = await holder(env, req), raw = await req.text();
  if (raw.length > BODY) throw new Fail(413, 'big', 'Запит завеликий для безкоштовної моделі');
  let body = null;
  try { body = JSON.parse(raw); } catch { throw new Fail(400, 'json', 'Не розумію запит'); }
  const ask = clean(body), size = weigh(ask), day = today(), most = price(env, size, ANSWER);
  if (size > PROMPT) throw new Fail(400, 'context', 'context too long: розмова завелика для безкоштовної моделі. Почни новий чат');
  const no = await meter(env, 'take', { ...who, cost: most });
  if (no) throw new Fail(...NO[no]);
  const settle = (cost) => meter(env, 'settle', { ...who, day, cost: cost - most });

  let stream;
  try {
    stream = await env.AI.run(env.MODEL, { ...ask, stream: true, stream_options: { include_usage: true }, max_completion_tokens: ANSWER, chat_template_kwargs: { enable_thinking: false } });
  } catch (e) {
    await settle(0);
    console.error(`AI: ${String(e.message).slice(0, 200)}`);
    if (/\b(3036|4006)\b|daily free allocation/i.test(e.message)) throw new Fail(...NO.total);
    throw new Fail(...NO.busy);
  }
  // The answer goes through untouched; only its end is looked at, for the usage. A stopped answer keeps the booked price.
  const text = new TextDecoder();
  let tail = '';
  const watch = new TransformStream({
    transform(piece, out) { out.enqueue(piece); tail = (tail + text.decode(piece, { stream: true })).slice(-4000); },
    flush() {
      const input = tail.match(/.*"prompt_tokens":\s*(\d+)/s)?.[1], output = tail.match(/.*"completion_tokens":\s*(\d+)/s)?.[1];
      if (input && output) ctx.waitUntil(settle(price(env, +input, +output)));
    },
  });
  return new Response(stream.pipeThrough(watch), { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' } });
}

export default {
  async fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);
    try {
      if (req.method !== 'POST') return reply({ error: { code: 'none', message: 'Тут нічого немає' } }, 404);
      if (pathname === '/v1/chat/completions') return await chat(env, ctx, req);
      if (pathname !== '/ticket') return reply({ error: { code: 'none', message: 'Тут нічого немає' } }, 404);
      const raw = await req.text();
      if (raw.length > 20_000) throw new Fail(413, 'big', 'Запит завеликий');
      let body = null;
      try { body = JSON.parse(raw); } catch { throw new Fail(400, 'json', 'Не розумію запит'); }
      return reply(await ticket(env, body));
    } catch (e) {
      if (e instanceof Fail) return reply({ error: { code: e.code, message: e.message } }, e.status);
      console.error(e.message); // no tokens, no accounts, no words of the person
      return reply({ error: { code: 'oops', message: 'Щось пішло не так. Спробуй ще раз' } }, 500);
    }
  },
};
