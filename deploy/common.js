// Shared by the small servers of SkyNet (deploy/pay, deploy/free): who is asking, and from which hardware.
import { createHash, createPublicKey, createVerify } from 'node:crypto';

export class Fail extends Error {
  constructor(status, code, text) { super(text); Object.assign(this, { status, code }); }
}

export const reply = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
export const safe = (id) => typeof id === 'string' && /^[A-Za-z0-9]{6,128}$/.test(id);

// Who asks. The base decides by its own rules: only a device in one of the three slots of a not frozen account may read this.
export async function member(env, body) {
  if (!safe(body?.acc) || typeof body.token !== 'string') throw new Fail(401, 'signin', 'Увійди в акаунт');
  const res = await fetch(`${env.BASE}/a/${body.acc}/live/rev.json?auth=${encodeURIComponent(body.token)}`);
  if (!res.ok) throw new Fail(401, 'signin', 'Увійди в акаунт');
  return body.acc;
}

// Which hardware asks. The private half of `hw.pub` lies in the TPM or the phone's keystore and cannot be copied out,
// so a copied session on another computer signs with another key. The app itself says what kind of store it is: that part is a hint.
export async function device(env, body, path) {
  const acc = await member(env, body), hw = body.hw || {}, no = new Fail(401, 'hardware', 'Не вдалося впізнати цей пристрій. Онови Скайнета');
  if (typeof hw.pub !== 'string' || typeof hw.sig !== 'string' || !(Math.abs(Date.now() - hw.at) < 3e5)) throw no;
  const der = Buffer.from(hw.pub, 'base64');
  try {
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' });
    if (key.asymmetricKeyDetails?.namedCurve !== 'prime256v1' || !createVerify('SHA256').update(`skynet|${path}|${acc}|${hw.at}`).verify(key, hw.sig, 'base64')) throw no;
  } catch { throw no; }
  return { acc, no, id: createHash('sha256').update(der).digest('hex').slice(0, 32) };
}
