// The account and Skynet Defense. The core keeps the key; this file asks «who am I», keeps the
// rolling code fresh and, when somebody signs in on another device, asks the person on top of any tab.
import { $, $$, esc, on, emit, toast, store, sheet } from './lib.js';
import { host, api } from './host.js';

export const session = { ready: false, signed: false, me: null, server: '', shared: '', info: {}, device: null, problem: '', defense: null, moved: false };

/** The accounts somebody has been in on this device: only the address, the name and the picture, never a password. */
export const known = () => store.get('accounts', []);
export const forget = (email) => store.set('accounts', known().filter((a) => a.email !== email));
function remember() {
  const me = session.signed && session.me;
  if (!me?.email) return;
  const mine = store.get('profile', {}), one = { email: me.email, name: me.profile?.name || '', photo: me.profile?.avatar || (mine.acc === me.id ? mine.photo : '') || '' };
  const list = [one, ...known().filter((a) => a.email !== one.email)].slice(0, 4);
  if (JSON.stringify(list) !== JSON.stringify(known())) store.set('accounts', list);
}
const tell = () => emit('session');

export async function call(path, body, method) {
  try { return await api(`/account/${path}`, method || (body ? 'POST' : 'GET'), body); }
  catch (e) {
    if (e.code === 'signed_out' && session.signed) refresh();
    if (!e.status) throw new Error('Немає зв’язку з ядром Скайнета');
    throw e;
  }
}
export async function v1(path, body, method) {
  const r = await call(`v1/${path}`, body, method);
  if (path === 'delete') emit('account-deleted');
  return r;
}

export async function refresh() {
  try {
    const d = await call('session'), was = session.signed;
    Object.assign(session, { ready: true, signed: d.signed_in, me: d.me || (d.signed_in ? session.me : null), server: d.server, shared: d.shared, device: d.device, problem: d.problem || '', moved: !!d.moved });
    if (d.removed && was) toast('Цей пристрій прибрали з акаунта');
    if (!session.signed) session.defense = null;
  } catch (e) { session.ready = true; session.problem = e.message; }
  adopt();
  tell();
  if (session.signed) beat();
  call('info').then((i) => { session.info = i; tell(); }).catch(() => {});
}
export function entered(d) { session.signed = true; session.moved = !!d.moved; session.me = d.me; session.problem = ''; adopt(); tell(); beat(); }

/** The profile saved in the account wins over the one on this computer, except for a change it has not received yet. */
function adopt() {
  remember();
  const p = session.signed && session.me?.profile;
  if (!p?.name) return;
  const mine = store.get('profile', {}), own = mine.acc === session.me.id, met = !!mine.acc && !session.moved; // met: this profile has been in an account, so an empty picture there means «taken off»
  const late = own ? store.get('profile-late', []) : [];
  if (!own) store.set('profile-late', []); // what was meant for another account stays there
  const theirs = { name: p.name, photo: p.avatar || (met ? '' : mine.photo || ''), banner: (p.banner?.kind === 'image' && p.banner.value) || (met ? '' : mine.banner || '') };
  late.forEach((k) => delete theirs[k]);
  if (session.moved) for (const [k, has] of [['photo', p.avatar], ['banner', p.banner?.value]]) if (!has && mine[k] && !late.includes(k)) late.push(k); // the new account has no picture yet
  if (late.length) pushProfile(late);
  if (own && Object.keys(theirs).every((k) => theirs[k] === (mine[k] || ''))) return;
  store.set('profile', { ...mine, ...theirs, acc: session.me.id }); emit('profile');
}
let sending = false;
/** Sends the named parts to the account. What did not get through is remembered and goes with the next look at it. */
export async function pushProfile(keys = ['name', 'photo', 'banner']) {
  if (!session.signed) return;
  store.set('profile-late', [...new Set([...store.get('profile-late', []), ...keys])]);
  if (sending) return;
  sending = true;
  try {
    for (let late; (late = store.get('profile-late', [])).length;) {
      const p = store.get('profile', {}), body = {};
      if (late.includes('name')) body.name = p.name || '';
      if (late.includes('photo')) body.avatar = p.photo || '';
      if (late.includes('banner')) body.banner = p.banner ? { kind: 'image', value: p.banner } : null;
      const r = await v1('me', body, 'PATCH'), now = store.get('profile', {});
      if (session.me) session.me.profile = r;
      store.set('profile-late', store.get('profile-late', []).filter((k) => !late.includes(k) || now[k] !== p[k])); // changed again meanwhile: once more
    }
  } catch (e) {
    if (e.code === 'picture') store.set('profile-late', []); // it will not take this one later either
    toast(e.message);
  }
  sending = false;
}

/* ---------- somebody is signing in ---------- */
const open = new Map();
/** The phone shows the same question in its own way: numbers and a slider (mobile/web/phone/defense.js). */
export const asking = { with: null };
export const decide = async (id, ok, number) => {
  const a = await v1(`defense/${id}`, { ok, number });
  open.delete(id);
  if (a.status === 'approved') { emit('approved'); setTimeout(refresh, 2500); }
  return a;
};
function ask(r) {
  if (asking.with) { open.set(r.id, asking.with(r)); return; }
  let number = null, shut;
  open.set(r.id, () => shut());
  shut = sheet('Це ти входиш?', (b, close) => {
    b.innerHTML = `<p><b>${esc(r.device)}</b></p><p>Яке число видно на його екрані?</p>
      <div class="chips-row nums">${r.choices.map((n) => `<button type="button" class="btn" data-n="${n}" aria-pressed="false">${n}</button>`).join('')}</div>
      <div class="slide"><span>Потягни, щоб впустити →</span><input type="range" min="0" max="100" value="0" aria-label="Потягни до кінця, щоб впустити" disabled></div>
      <p class="err" role="alert"></p><div class="chips-row"><button type="button" class="btn" data-no>Це не я</button></div>`;
    const drag = $('input', b);
    const send = async (ok) => {
      try {
        const a = await decide(r.id, ok, number);
        close();
        toast(a.status === 'approved' ? 'Пристрій впущено' : a.wrong_number ? 'Число не те, вхід відхилено' : 'Не впустили. Якщо це чужий вхід, зміни пароль');
      } catch (e) { $('.err', b).textContent = e.message; drag.disabled = false; drag.value = 0; }
    };
    drag.onchange = () => { if (!drag.disabled) drag.value = 0; };
    drag.oninput = () => { if (drag.disabled || +drag.value < 96) return; drag.disabled = true; drag.value = 100; send(true); };
    b.onclick = (e) => {
      const x = e.target.closest('button'); if (!x) return;
      if (x.dataset.n) { number = +x.dataset.n; drag.disabled = false; drag.value = 0; $$('[data-n]', b).forEach((n) => n.setAttribute('aria-pressed', n === x)); }
      else send(false);
    };
  });
}

let timer = 0, beating = false, watching = false;
/** The account tab asks for a faster beat while it is on screen. */
export function watch(yes) { watching = yes; if (yes) beat(); }
async function beat() {
  clearTimeout(timer);
  if (!session.signed || beating) return;
  beating = true;
  try {
    const d = await v1(document.hidden || !document.hasFocus() ? 'defense?away=1' : 'defense'); // away: the core shows a Windows notification
    session.defense = { ...d, at: performance.now() }; session.problem = '';
    const ids = d.requests.map((r) => r.id);
    open.forEach((close, id) => { if (!ids.includes(id)) { open.delete(id); close(); } });
    if (!open.size && d.requests[0]) ask(d.requests[0]);
    emit('defense');
  } catch (e) { session.problem = e.message; }
  beating = false;
  clearTimeout(timer);
  if (session.signed) timer = setTimeout(beat, session.problem ? 15000 : watching ? 2500 : document.hidden ? 12000 : 6000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && session.signed) refresh(); });
on('host', () => { if (host.real) refresh(); });
