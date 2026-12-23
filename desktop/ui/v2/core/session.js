// The account and Skynet Defense. The core keeps the key; this file asks «who am I», keeps the
// rolling code fresh and, when somebody signs in on another device, asks the person on top of any tab.
import { $, $$, esc, on, emit, toast, store, sheet } from './lib.js';
import { host, api } from './host.js';

export const session = { ready: false, signed: false, me: null, server: '', shared: '', info: {}, device: null, problem: '', defense: null };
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
    Object.assign(session, { ready: true, signed: d.signed_in, me: d.me || (d.signed_in ? session.me : null), server: d.server, shared: d.shared, device: d.device, problem: d.problem || '' });
    if (d.removed && was) toast('Цей пристрій прибрали з акаунта');
    if (!session.signed) session.defense = null;
  } catch (e) { session.ready = true; session.problem = e.message; }
  adopt();
  tell();
  if (session.signed) beat();
  call('info').then((i) => { session.info = i; tell(); }).catch(() => {});
}
export function entered(d) { session.signed = true; session.me = d.me; session.problem = ''; adopt(); tell(); beat(); }

/** The profile saved in the account wins over the one on this computer, when it is filled in. */
function adopt() {
  const p = session.signed && session.me?.profile;
  if (!p?.name) return;
  const mine = store.get('profile', {}), next = { ...mine, name: p.name, photo: p.avatar || mine.photo || '' };
  if (next.name === mine.name && next.photo === mine.photo) return;
  store.set('profile', next); emit('profile');
}
export function pushProfile() {
  if (!session.signed) return;
  const p = store.get('profile', {});
  v1('me', { name: p.name || '', avatar: p.photo || '' }, 'PATCH').then((r) => { if (session.me) session.me.profile = r; }).catch((e) => toast(e.message));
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
  shut = sheet(r.why === 'invite' ? 'Під’єднати пристрій?' : 'Хтось входить у твій акаунт', (b, close) => {
    b.innerHTML = `<p><b>${esc(r.device)}</b></p><p>Яке число видно на його екрані?</p>
      <div class="chips-row nums">${r.choices.map((n) => `<button type="button" class="btn" data-n="${n}" aria-pressed="false">${n}</button>`).join('')}</div>
      <p class="err" role="alert"></p><div class="chips-row"><button type="button" class="btn main" data-yes disabled>Впустити</button><button type="button" class="btn" data-no>Це не я</button></div>`;
    const send = async (ok) => {
      try {
        const a = await decide(r.id, ok, number);
        close();
        toast(a.status === 'approved' ? 'Пристрій впущено' : a.wrong_number ? 'Число не те, вхід відхилено' : 'Не впустили. Якщо це чужий вхід, зміни пароль');
      } catch (e) { $('.err', b).textContent = e.message; }
    };
    b.onclick = (e) => {
      const x = e.target.closest('button'); if (!x) return;
      if (x.dataset.n) { number = +x.dataset.n; $('[data-yes]', b).disabled = false; $$('[data-n]', b).forEach((n) => n.setAttribute('aria-pressed', n === x)); }
      else send('yes' in x.dataset);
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
