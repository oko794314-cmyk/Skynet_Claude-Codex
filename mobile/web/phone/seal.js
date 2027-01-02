// Encryption of the Firebase account, byte for byte the same as skynet_core/accounts/e2e.py and crypto.py.
const enc = new TextEncoder(), dec = new TextDecoder(), S = crypto.subtle;
export const ALPHABET = '23456789BCDFGHJKMNPQRTVWXY';

export const b64 = (raw) => { const a = new Uint8Array(raw); let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s); };
export const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
export const hex = (raw) => [...new Uint8Array(raw)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const random = (n) => crypto.getRandomValues(new Uint8Array(n));
export const sha = async (text) => hex(await S.digest('SHA-256', enc.encode(text)));
/** A fair number from 0 to n-1. */
export function below(n) { const top = Math.floor(2 ** 32 / n) * n; for (;;) { const x = crypto.getRandomValues(new Uint32Array(1))[0]; if (x < top) return x % n; } }
export const randomCode = (n) => Array.from({ length: n }, () => ALPHABET[below(ALPHABET.length)]).join('');
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const through = async (raw, stream) => new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(stream)).arrayBuffer());
const MAX = 40e6;

async function derive(secret, info, salt = new Uint8Array()) {
  const base = await S.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(info) }, base, 256));
}
const aes = (key) => S.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt']);
const shut = async (key, raw, more) => { const iv = random(12); return join(iv, new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv, ...(more ? { additionalData: enc.encode(more) } : {}) }, key, raw))); };
const unshut = async (key, raw, more) => new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12), ...(more ? { additionalData: enc.encode(more) } : {}) }, key, raw.subarray(12)));

export class Keys {
  constructor(acc, key) {
    this.acc = acc;
    this.aes = derive(unb64(key), 'skynet/data').then(aes);
    this.mac = derive(unb64(key), 'skynet/names').then((k) => S.importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
  }
  async seal(value, where, pack = false) {
    let raw = enc.encode(JSON.stringify(value));
    if (pack) raw = await through(raw, new CompressionStream('deflate'));
    return b64(await shut(await this.aes, raw, `${this.acc}/${where}`));
  }
  async open(text, where, pack = false) {
    let raw = await unshut(await this.aes, unb64(text), `${this.acc}/${where}`);
    if (pack) { raw = await through(raw, new DecompressionStream('deflate')); if (raw.length > MAX) throw new Error('too big'); }
    return JSON.parse(dec.decode(raw));
  }
  /** What an item is called in the base: says nothing, but is the same on every device. */
  async name(kind, item) { return hex(await S.sign('HMAC', await this.mac, enc.encode(`${kind}\0${item}`))).slice(0, 40); }
}

/* a message that only the owner of one key pair can open */
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const part = (t) => unb64(t.replace(/-/g, '+').replace(/_/g, '/'));
export async function newPair() {
  const k = await S.generateKey(CURVE, true, ['deriveBits']);
  return [b64(await S.exportKey('pkcs8', k.privateKey)), b64(await S.exportKey('raw', k.publicKey))];
}
const mine = (text) => S.importKey('pkcs8', unb64(text), CURVE, true, ['deriveBits']);
async function pointOf(key) { const { x, y } = await S.exportKey('jwk', key); return join(new Uint8Array([4]), part(x), part(y)); }
export const publicOf = async (privateText) => b64(await pointOf(await mine(privateText)));
const shared = async (key, point) => new Uint8Array(await S.deriveBits({ name: 'ECDH', public: await S.importKey('raw', point, CURVE, false, []) }, key, 256));
export async function boxSeal(publicText, value) {
  const theirs = unb64(publicText), pair = await S.generateKey(CURVE, true, ['deriveBits']), point = new Uint8Array(await S.exportKey('raw', pair.publicKey));
  return b64(join(point, await shut(await aes(await derive(await shared(pair.privateKey, theirs), 'skynet/box', join(point, theirs))), enc.encode(JSON.stringify(value)))));
}
export async function boxOpen(privateText, text) {
  const raw = unb64(text), point = raw.subarray(0, 65), key = await mine(privateText);
  return JSON.parse(dec.decode(await unshut(await aes(await derive(await shared(key, point), 'skynet/box', join(point, await pointOf(key)))), raw.subarray(65))));
}

export async function rolling(secret, step) {
  const at = new Uint8Array(8); new DataView(at.buffer).setBigUint64(0, BigInt(step));
  const mac = new Uint8Array(await S.sign('HMAC', await S.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), at));
  let n = BigInt(`0x${hex(mac.subarray(0, 16))}`), out = '';
  for (let i = 0; i < 5; i++) { out += ALPHABET[Number(n % 26n)]; n /= 26n; }
  return out;
}

/* recovery codes: scrypt with n=2^15, r=8, p=1 */
const pbkdf = async (pass, salt, len) => new Uint8Array(await S.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 1 }, await S.importKey('raw', pass, 'PBKDF2', false, ['deriveBits']), len * 8));
export async function scrypt(pass, salt, N, r, len) {
  const X = new Uint32Array((await pbkdf(pass, salt, 128 * r)).buffer), W = 32 * r, V = new Uint32Array(W * N), Y = new Uint32Array(W), B = new Uint32Array(16);
  const mix = () => { // BlockMix with Salsa20/8, X -> X
    B.set(X.subarray(W - 16));
    for (let i = 0; i < 2 * r; i++) {
      for (let j = 0; j < 16; j++) B[j] ^= X[i * 16 + j];
      let [a, b, c, d, e, f, g, h, k, l, m, n, o, p, q, s] = B;
      for (let t = 0; t < 4; t++) {
        let u = a + o; e ^= u << 7 | u >>> 25; u = e + a; k ^= u << 9 | u >>> 23; u = k + e; o ^= u << 13 | u >>> 19; u = o + k; a ^= u << 18 | u >>> 14;
        u = f + b; l ^= u << 7 | u >>> 25; u = l + f; p ^= u << 9 | u >>> 23; u = p + l; b ^= u << 13 | u >>> 19; u = b + p; f ^= u << 18 | u >>> 14;
        u = m + g; q ^= u << 7 | u >>> 25; u = q + m; c ^= u << 9 | u >>> 23; u = c + q; g ^= u << 13 | u >>> 19; u = g + c; m ^= u << 18 | u >>> 14;
        u = s + n; d ^= u << 7 | u >>> 25; u = d + s; h ^= u << 9 | u >>> 23; u = h + d; n ^= u << 13 | u >>> 19; u = n + h; s ^= u << 18 | u >>> 14;
        u = a + d; b ^= u << 7 | u >>> 25; u = b + a; c ^= u << 9 | u >>> 23; u = c + b; d ^= u << 13 | u >>> 19; u = d + c; a ^= u << 18 | u >>> 14;
        u = f + e; g ^= u << 7 | u >>> 25; u = g + f; h ^= u << 9 | u >>> 23; u = h + g; e ^= u << 13 | u >>> 19; u = e + h; f ^= u << 18 | u >>> 14;
        u = m + l; n ^= u << 7 | u >>> 25; u = n + m; k ^= u << 9 | u >>> 23; u = k + n; l ^= u << 13 | u >>> 19; u = l + k; m ^= u << 18 | u >>> 14;
        u = s + q; o ^= u << 7 | u >>> 25; u = o + s; p ^= u << 9 | u >>> 23; u = p + o; q ^= u << 13 | u >>> 19; u = q + p; s ^= u << 18 | u >>> 14;
      }
      [a, b, c, d, e, f, g, h, k, l, m, n, o, p, q, s].forEach((v, j) => { B[j] += v; });
      Y.set(B, (i & 1 ? r + (i >> 1) : i >> 1) * 16);
    }
    X.set(Y);
  };
  const fill = (i) => { V.set(X, i * W); mix(); }, blend = () => { const at = (X[W - 16] & (N - 1)) * W; for (let j = 0; j < W; j++) X[j] ^= V[at + j]; mix(); };
  for (const step of [fill, blend]) for (let from = 0; from < N; from += 4096) {
    for (let i = from; i < Math.min(N, from + 4096); i++) step(i);
    await new Promise((r) => setTimeout(r)); // the screen stays alive meanwhile
  }
  return pbkdf(pass, new Uint8Array(X.buffer), len);
}
export async function recoveryParts(acc, code) {
  const raw = await scrypt(enc.encode(code), enc.encode(`skynet/recovery/${acc}`), 2 ** 15, 8, 48);
  return [hex(raw.subarray(0, 16)), raw.subarray(16)];
}
export async function recoverySeal(acc, code, key) {
  const [name, lock] = await recoveryParts(acc, code);
  return [name, b64(await shut(await aes(lock), unb64(key), acc))];
}
export const recoveryOpen = async (acc, lock, text) => b64(await unshut(await aes(lock), unb64(text), acc));
