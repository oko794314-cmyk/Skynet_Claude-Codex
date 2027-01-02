// The working part of «Акаунт»: sign up and sign in, devices (at most three), Skynet Defense,
// password and recovery codes, and what the models have cost. Everything here is the core's.
import { $, $$, icon, esc, on, toast, sheet, plural, dayKey, store } from '../core/lib.js';
import { btn } from '../core/page.js';
import { api, host } from '../core/host.js';
import { session, call, v1, refresh, entered, watch, known, forget } from '../core/session.js';
import { cloud, syncNow, takeAll } from '../core/cloud-sync.js';
import { mountPeek } from './peek.js';
import { guard, easy } from '../core/guard.js';
import { mountPlans } from './plans.js';

const HERE = host.phone ? 'телефоні' : 'комп’ютері';
const KIND = { pc: 'monitor', laptop: 'laptop', phone: 'smartphone' };
export const EVENT = { created: 'Створено акаунт', device_added: 'Додано пристрій', device_removed: 'Прибрано пристрій', logout: 'Вихід', bad_code: 'Невірний код', approved: 'Підтверджено вхід', denied: 'Відхилено вхід', password_changed: 'Змінено пароль', recovery_used: 'Вхід запасним кодом', recovery_new: 'Нові запасні коди' };
const input = (name, label, extra = '') => { const f = `<input class="field" name="${name}" ${extra}>`; return `<label class="lab">${label}${extra.startsWith('data-eye') ? `<span class="pw">${f}<button type="button" aria-label="Показати пароль">${icon('eye', 19)}</button></span>` : f}</label>`; };
document.addEventListener('click', (e) => { // the eye beside a password, on the page and in every sheet
  const b = e.target.closest('.pw button'); if (!b) return;
  const f = b.previousElementSibling, open = f.type === 'password';
  f.type = open ? 'text' : 'password'; b.classList.toggle('on', open); b.setAttribute('aria-label', open ? 'Сховати пароль' : 'Показати пароль');
});
const pass = (name = 'password', label = 'Пароль', fresh = false) => input(name, label, `data-eye type="password" autocomplete="${fresh ? 'new-password' : 'current-password'}" required${fresh ? ' minlength="8"' : ''}`);

function onSubmit(root, run, failed) {
  const f = $('form', root), err = $('.err', root);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = $('button.main', f); if (b.disabled) return;
    err.textContent = ''; b.disabled = true;
    try { await run(Object.fromEntries(new FormData(f))); } catch (x) { err.textContent = x.message; failed?.(x); }
    b.disabled = false;
  };
}
/** A question that needs the password once more. */
export async function addDevice() {
  let t = 0, stopApproved = () => {};
  sheet('Додати пристрій', (b, close) => {
    b.closest('dialog').addEventListener('close', () => { clearTimeout(t); stopApproved(); v1('invite', undefined, 'DELETE').catch(() => {}); });
    stopApproved = on('approved', close);
    const show = async () => {
      try {
        const v = await v1('invite', {}), link = v.url || (session.server ? `${session.server}/d#${v.code}` : ''), word = session.info.firebase ? v.code : link || v.code; // our own cloud needs no address
        if (!b.isConnected) return;
        b.innerHTML = `${v.qr && !host.phone ? `<img class="qr-code" alt="QR для підключення" src="data:image/svg+xml,${encodeURIComponent(v.qr)}">` : ''}<p>${host.phone ? 'На комп’ютері відкрий Акаунт, «Увійти кодом», і впиши цей код.' : 'Наведи камеру телефона на QR або впиши цей код на новому пристрої.'} Він живе дві хвилини.</p><pre class="codes">${esc(word)}</pre>${btn('Скопіювати', 'copy', 'data-x="copy"')}`;
        b.onclick = (e) => { if (e.target.closest('[data-x=copy]')) navigator.clipboard?.writeText(word).then(() => toast('Скопійовано'), () => toast('Не вдалося скопіювати')); };
        t = setTimeout(() => { b.innerHTML = `<p>Код згорів.</p>${btn('Новий код', 'rotate-ccw', 'data-x="new"', true)}`; b.onclick = (e) => { if (e.target.closest('[data-x=new]')) show(); }; }, 118000);
      } catch (e) { b.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    };
    if (session.server || session.shared) return show();
    b.innerHTML = `<p>Акаунт живе на цьому комп’ютері. Щоб телефон його побачив, Скайнет відкриє захищену адресу в інтернеті, поки комп’ютер увімкнений.</p>${btn('Відкрити доступ і показати QR', 'qr-code', 'data-x="share"', true)}<p class="err"></p>`;
    b.onclick = async (e) => {
      const x = e.target.closest('[data-x=share]'); if (!x) return;
      x.disabled = true;
      try { session.shared = (await call('share', { on: true })).url; show(); }
      catch (err) { x.disabled = false; $('.err', b).textContent = err.message; }
    };
  });
}
/** Asks for the password before something serious. With `what`, another device of the account (or the finger) may answer instead. */
export function again(title, text, label, run, what = '', device = '') {
  sheet(title, (b, close) => {
    const other = what && session.info.firebase, many = (session.me?.devices?.length || 0) > 1;
    b.innerHTML = `<p>${esc(text)}</p><form>${pass()}<p class="err" role="alert"></p><button class="btn main">${esc(label)}</button></form>
      <div class="chips-row">${other && host.phone ? btn('Пальцем', 'lock', 'data-no-pass="bio"') : ''}${other && many ? btn('На іншому пристрої', 'shield', 'data-no-pass="other"') : ''}${session.info.firebase ? btn('Забув пароль', 'mail', 'data-no-pass="forgot"') : ''}</div>`;
    onSubmit(b, async (v) => { await run(v); close(); });
    const err = $('.err', b);
    $$('[data-no-pass]', b).forEach((x) => { x.onclick = async () => {
      const how = x.dataset.noPass;
      if (how === 'forgot') { close(); forgot(); return; }
      x.disabled = true; err.textContent = '';
      try {
        if (how === 'bio') { await run({ bio: true }); close(); return; }
        const ask = await v1('confirm', { what, device });
        b.innerHTML = `<p>Відкрий Скайнет на іншому своєму пристрої й потягни щит на це число.</p><b class="bignum">${+ask.number}</b><p class="err" role="alert"></p>`;
        for (let i = 0; i < 80 && b.isConnected; i++) {
          await new Promise((r) => setTimeout(r, 1500));
          const { status } = await v1(`confirm/${ask.id}`);
          if (status === 'pending') continue;
          if (status !== 'approved') throw new Error(status === 'denied' ? 'На іншому пристрої не підтвердили' : 'Час вийшов. Спробуй ще раз');
          if (!b.isConnected) return; // closed meanwhile: then nothing is done
          await run({ approval: ask.id }); close(); return;
        }
      } catch (e) { const at = $('.err', b); if (at) at.textContent = e.message; x.disabled = false; }
    }; });
  });
}
/** Came in with a code from another device, without the password. */
export function noPassword() {
  sheet('Ти зайшов без пароля', (b, close) => {
    b.innerHTML = `<p>Якщо пам’ятаєш пароль, нічого робити не треба. Якщо забув, постав новий листом.</p><div class="chips-row">${btn('Пам’ятаю', 'check', 'data-x', true)}${btn('Забув пароль', 'mail', 'data-forgot')}</div>`;
    $('[data-x]', b).onclick = close;
    $('[data-forgot]', b).onclick = () => { close(); forgot(); };
  });
}
/** The password is gone: a letter sets a new one, and this device, which holds the key, takes it over. Nothing is lost. */
export function forgot() {
  sheet('Новий пароль листом', (b, close) => {
    b.innerHTML = `<p>Надішлю лист на твою пошту. Постав у ньому новий пароль і впиши його тут. Дані не пропадуть: ключ до них є на цьому пристрої.</p>${btn('Надіслати лист', 'mail', 'data-send', true)}
      <form>${pass('password', 'Новий пароль із листа')}<p class="err" role="alert"></p><button class="btn main">Готово</button></form>`;
    $('[data-send]', b).onclick = async (e) => {
      const x = e.currentTarget; x.disabled = true;
      try { await v1('forgot', {}); toast('Лист надіслано. Глянь також у «Спам»'); } catch (err) { $('.err', b).textContent = err.message; x.disabled = false; }
    };
    onSubmit(b, async (v) => { await v1('password/new', v); close(); toast('Новий пароль запам’ятав'); });
  });
}
function codes(list) {
  sheet('Збережи запасні коди', (b, close) => {
    b.innerHTML = `<p>Вони повернуть акаунт, якщо забудеш пароль або загубиш пристрої. Більше їх не покажу.</p><pre class="codes">${list.map(esc).join('\n')}</pre>
      <div class="chips-row">${btn('Скопіювати', 'copy', 'data-x="copy"', true)}${btn('Я зберіг', 'check', 'data-x="ok"')}</div>`;
    b.onclick = (e) => {
      const x = e.target.closest('[data-x]')?.dataset.x;
      if (x === 'copy') navigator.clipboard?.writeText(`Запасні коди Скайнета\n${list.join('\n')}`).then(() => toast('Скопійовано'), () => toast('Не вдалося скопіювати'));
      if (x === 'ok') close();
    };
  });
}

export function mountCloud(box, localName) {
  let stopPlans = () => {}, far = false, mode = 'new', spare = false, hold = null, turn = 0, alive = true, shown = '', bare = 0;
  let peek = null, clock = 0, shutAt = 0, who = null; // who: the remembered account that was picked, '' = another one
  let make = store.get('make', false); // the switch above the form: signing in until the person says «Створення», so nobody makes a second account by accident
  const signed = async (d) => { if (hold?.invite && session.info.firebase) setTimeout(noPassword, 1500); who = null; mode = 'new'; guard.right(); await peek?.happy(); hold = null; turn++; entered(d); Promise.resolve(d.recovery).then((list) => list && codes(list), () => refresh()); }; // on a phone the codes come a little later

  async function letter(d) { // the account appears after the link in the letter is opened
    const mine = ++turn; hold = d; make = false; gate();
    while (alive && mine === turn) {
      await new Promise((r) => setTimeout(r, 3000));
      if (mine !== turn || !alive) return;
      try {
        const s = await v1('wait', { id: d.id, secret: d.secret });
        if (mine !== turn) return;
        if (s.status === 'approved') return signed(s);
        if (s.status !== 'pending') { hold = null; turn++; mode = 'in'; return gate('Час вийшов. Увійди, і я надішлю новий лист'); }
      } catch (e) { if (e.code && e.code !== 'offline') { hold = null; turn++; mode = 'in'; return gate(e.message); } }
    }
  }
  async function waitFor(d) { // the new device shows a number and waits for «yes» from a trusted one
    const mine = ++turn; hold = d; gate();
    while (alive && mine === turn) {
      await new Promise((r) => setTimeout(r, 1500));
      if (mine !== turn || !alive) return;
      try {
        const s = await v1('wait', { id: d.id, secret: d.secret });
        if (mine !== turn) return;
        if (s.status === 'approved') return signed(s);
        if (s.status !== 'pending') { hold = null; turn++; return gate(s.status === 'denied' ? 'На іншому пристрої відповіли «ні»' : 'Час вийшов. Спробуй ще раз'); }
      } catch (e) { if (e.code === 'login' || e.code === 'device_limit') { hold = null; turn++; return gate(e.message); } }
    }
  }
  async function byLetter(body) { // the only device is lost: a letter to the person's address stands in for it
    const mine = ++turn, there = () => mine === turn && alive;
    let d = await v1('by-letter', { ...body, send: true });
    if (d.letter_sent) { hold = { letter: true, email: body.email, body }; gate(); }
    for (let i = 0; d.letter_sent && i < 180; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      if (!there()) return;
      try { d = await v1('by-letter', body); } catch (e) { if (e.code !== 'offline') { hold = null; turn++; return gate(e.message); } }
    }
    if (!there()) return;
    if (d.me) return signed(d);
    hold = d.letter_sent ? null : { spare: true, body }; turn++; gate(d.letter_sent ? 'Час вийшов. Увійди ще раз' : ''); // confirmed, but the data is closed with an older password
  }
  function limit(e, retry) {
    sheet(e.devices.length < 3 ? 'У «Про» один пристрій' : 'Уже три пристрої', (b, close) => {
      b.innerHTML = `<p>Обери, який прибрати замість нього.</p>${e.devices.map((x) => `<button type="button" class="row pick" data-id="${esc(x.id)}">${icon(KIND[x.kind] || 'monitor', 20)}<span>${esc(x.name)}</span></button>`).join('')}<p class="err"></p>`;
      b.onclick = async (ev) => { const id = ev.target.closest('[data-id]')?.dataset.id; if (!id) return; try { await retry(id); close(); } catch (x) { $('.err', b).textContent = x.message; } };
    });
  }
  async function enter(body) {
    try {
      const d = await v1('login', body);
      if (d.letter) return void letter(d);
      if (d.pending) return void waitFor({ ...d, body });
      if (d.need_recovery) { hold = { spare: true, body }; return gate(); }
      signed(d);
    } catch (e) { if (e.code === 'device_limit') return limit(e, async (id) => signed(await v1('login', { ...body, replace: id }))); throw e; }
  }
  /** A new account. An address that already has one signs in when the password is its own. */
  async function create(v) {
    if (easy(v.password, v.email)) throw Object.assign(new Error('Такий пароль підберуть за секунду. Придумай інший'), { code: 'easy' });
    let d;
    try { d = await v1('register', { name: localName() || v.email.split('@')[0], ...v }); }
    catch (e) {
      if (e.code !== 'exists') throw e;
      try { return await enter(v); } catch (x) { throw x.code === 'wrong' ? Object.assign(new Error('Акаунт із цією поштою вже є. Перемкни на «Вхід»'), { code: 'wrong' }) : x; }
    }
    return d.letter ? void letter(d) : signed(d);
  }
  async function google() {
    const mine = ++turn, err = $('.gate .err', box);
    try {
      await call('google/start', {});
      err.textContent = 'Заверши вхід у браузері…';
      for (;;) {
        await new Promise((r) => setTimeout(r, 1500));
        if (mine !== turn || !alive) return;
        const s = await call('google/status');
        if (!s.result) { if (!s.waiting) throw new Error('Час вийшов. Спробуй ще раз'); continue; }
        const d = s.result;
        if (d.error) throw new Error(d.error.message);
        if (d.need_password) { hold = d; return gate(); }
        if (d.need_recovery) { mode = 'in'; make = false; return gate('Немає довірених пристроїв. Увійди поштою, паролем і запасним кодом'); }
        return d.pending ? void waitFor(d) : signed(d);
      }
    } catch (e) { gate(e.message); }
  }
  function gate(error = '') {
    const g = $('.gate', box); if (!g || session.signed) return;
    if (!peek) peek = mountPeek(box);
    const google_ = session.info.google ? `<button type="button" class="btn" data-acc="google">${icon('globe', 17)}Увійти через Google</button>` : '';
    if (host.phone && !session.server && !hold) { // the phone has no account base of its own
      g.innerHTML = `<p>Акаунт створено на комп’ютері? Наведи камеру на QR з його бейджа.</p><p class="err" role="alert">${esc(error)}</p><div class="chips-row">${btn('Сканувати QR', 'qr-code', 'data-go="defense"', true)}</div>`;
      g.prepend(peek.box); return;
    }
    const quick = !!session.info.letter; // Firebase: one form both makes an account and signs in
    if (quick && mode === 'new') mode = 'in';
    let title = '', fields = '', ok = '', extra = '';
    const sw = quick && !hold && mode === 'in', creating = sw && make && !session.moved;
    const past = known(), picking = !creating && !hold && mode === (quick ? 'in' : 'new') && who === null && past.length > 0, me = who ? past.find((a) => a.email === who) : null;
    if (hold?.ticket) { title = `<p>Акаунта з поштою ${esc(hold.email)} ще немає. Щоб створити його, придумай пароль.</p>`; extra = '<button type="button" class="btn" data-acc="cancel">Назад</button>'; fields = input('name', 'Ім’я', `maxlength="40" value="${esc(localName())}"`) + pass('password', 'Пароль, від 8 символів', true); ok = 'Готово'; }
    else if (hold?.letter) { title = `<p>Я надіслав лист на ${esc(hold.email)}. Відкрий посилання в ньому, і я впущу тебе сам. Листа немає? Глянь у «Спам».</p>`; extra = '<button type="button" class="btn" data-acc="cancel">Скасувати</button>'; }
    else if (hold?.spare) { title = `<p>${hold.busy ? 'Введи запасний код, який я показав, коли ти створював акаунт.' : 'Твої дані закриті, а цей пристрій їх ще не відкривав. Введи запасний код або почни з чистого акаунта.'}</p>`; fields = input('recovery', 'Запасний код', 'autocomplete="off" required'); ok = 'Увійти'; extra = `${quick && !hold.busy ? '<button type="button" class="btn" data-acc="restart">Почати заново</button>' : ''}<button type="button" class="btn" data-acc="cancel">Назад</button>`; }
    else if (hold) {
      title = `<p>${hold.invite ? 'На пристрої з кодом натисни «Так, це я» і вибери це число.' : 'Відкрий Скайнет на пристрої, де ти вже в акаунті, натисни «Так, це я» і вибери це число.'}</p><b class="bignum">${+hold.number}</b>`;
      fields = hold.body ? input('code', 'Або код із бейджа на тому пристрої', 'autocomplete="one-time-code" autocapitalize="characters" required') : ''; ok = hold.body ? 'Увійти з кодом' : '';
      extra = `<button type="button" class="btn" data-acc="cancel">Скасувати</button>${hold.alone && !hold.sure ? '<button type="button" class="btn" data-acc="letter">Підтвердити поштою</button>' : ''}${hold.body ? '<button type="button" class="btn" data-acc="spare">Пристрою немає під рукою</button>' : ''}`;
    } else if (picking) {
      title = '<h3>Увійти</h3>';
      fields = past.map((a, i) => `<div class="row acc"><button type="button" class="pick" data-who="${i}"><i${a.photo ? ` style="background-image:url('${esc(a.photo)}')"` : ''}>${a.photo ? '' : esc((a.name || a.email)[0].toUpperCase())}</i><span><b>${esc(a.name || a.email)}</b><small>${esc(a.email)}</small></span></button><button type="button" class="round" data-forget="${i}" aria-label="Забути ${esc(a.email)}">${icon('x', 15)}</button></div>`).join('');
      extra = `<button type="button" class="btn" data-acc="another">${icon('plus', 17)}Інший акаунт</button>`;
    } else if (!creating && me && mode === (quick ? 'in' : 'new')) {
      title = `<h3>${esc(me.name || me.email)}</h3><p class="muted">${esc(me.email)}</p>`; fields = `<input type="hidden" name="email" value="${esc(me.email)}">${pass()}`; ok = 'Увійти';
      extra = `${past.length ? '<button type="button" class="btn" data-acc="list">Інший акаунт</button>' : ''}`;
    } else if (creating || mode === 'new') { title = `<h3>Створи акаунт</h3><p class="muted">Пошта й пароль. Потім зможеш додати ${host.phone ? 'комп’ютер' : 'телефон чи другий комп’ютер'}.</p>`; fields = input('email', 'Пошта', 'type="email" autocomplete="email" required') + pass('password', 'Пароль, від 8 символів', true) + '<span data-mail></span>'; ok = 'Створити'; extra = google_; }
    else if (mode === 'link') { title = '<h3>Увійти кодом</h3><p class="muted">На пристрої, де ти вже в акаунті, відкрий Акаунт і наведи на QR на бейджі. Там код.</p>'; fields = input('link', 'Код', `autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" ${quick && host.phone ? 'maxlength="9"' : ''} required`); ok = 'Під’єднати'; }
    else if (mode === 'lost' && session.info.letter) { title = '<p>Надішлю лист, у ньому поставиш новий пароль. Потім увійди з ним.</p>'; fields = input('email', 'Пошта', 'type="email" autocomplete="email" required'); ok = 'Надіслати лист'; }
    else if (mode === 'lost') { const by = session.info.mail && !spare; fields = input('email', 'Пошта', 'type="email" required') + (by ? '<span data-mail></span>' : input('recovery', 'Запасний код', 'autocomplete="off" required')) + pass('password', 'Новий пароль, від 8 символів', true); ok = 'Повернути акаунт'; extra = session.info.mail ? `<button type="button" class="btn" data-acc="how">${by ? 'Маю запасний код' : 'Код на пошту'}</button>` : ''; }
    else if (quick) { title = '<p class="muted">Пошта й пароль від твого акаунта.</p>'; fields = input('email', 'Пошта', 'type="email" autocomplete="email" required') + pass(); ok = 'Увійти'; extra = google_; }
    else { title = '<h3>Увійти</h3>'; fields = input('email', 'Пошта', 'type="email" autocomplete="email" required') + pass(); ok = 'Увійти'; extra = `${google_}<button type="button" class="btn" data-acc="lost">Забув пароль</button>`; }
    const other = (quick ? [['in', 'Пошта й пароль'], ['link', 'Увійти кодом з бейджа'], ['lost', 'Забув пароль']] : [['new', 'Створити акаунт'], ['in', 'Вже маю акаунт'], ['link', 'Увійти кодом з бейджа']]).filter(([k]) => k !== mode && !(host.phone && !quick && k === 'link')).map(([k, n]) => `<button type="button" class="link" data-m="${k}">${n}</button>`).join('')
      + (host.phone ? '<button type="button" class="link" data-go="defense">Сканувати QR</button>' : '');
    const moved = session.moved && !hold ? '<p class="muted">Тепер акаунт один на комп’ютері й телефоні. Увійди ще раз тією самою поштою, все з цього комп’ютера лишиться.</p>' : '';
    const tumbler = sw ? `<div class="seg" role="group">${[['', 'Вхід'], ['1', 'Створення']].map(([v, n]) => `<button type="button" data-make="${v}" aria-pressed="${creating === !!v}">${n}</button>`).join('')}</div>` : '';
    g.innerHTML = `${moved}${tumbler}${title}<form>${fields}<p class="err" role="alert">${esc(error)}</p><div class="chips-row">${ok ? `<button class="btn main">${ok}</button>` : ''}${extra}</div></form>
      ${hold ? '' : `<div class="others">${other}</div>`}`;
    g.prepend(peek.box);
    const code = $('[name=link]', g);
    if (code) code.oninput = () => { if (!/[:/]/.test(code.value)) { const t = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); code.value = t.length > 4 ? `${t.slice(0, 4)}-${t.slice(4)}` : t; } };
    held();
    onSubmit(g, async (v) => {
      if (hold?.ticket) return signed(await v1('google/finish', { ...v, ticket: hold.ticket }));
      if (hold) {
        const word = String(v.code || '').replace(/[^A-Za-z0-9]/g, '');
        if (word.length === 8) return void waitFor({ ...await v1('claim', { code: word.toUpperCase() }), invite: true }); // the code from the badge, not the one of Defense
        return enter({ ...hold.body, ...v });
      }
      if (who && mode === (quick ? 'in' : 'new')) return enter(v); // a remembered account: it only signs in
      if (mode === 'in' && creating) return create(v);
      if (mode === 'in') {
        try { return await enter(v); } catch (x) { throw quick && x.code === 'wrong' ? Object.assign(new Error('Пошта або пароль не ті. Якщо акаунта ще немає, перемкни на «Створення»'), { code: 'wrong' }) : x; }
      }
      if (mode === 'link') {
        const m = v.link.trim().match(/^(https:\/\/[^/\s]+)\/d#([\w-]+)$/);
        if (m && m[1] !== session.server) { await call('server', { url: m[1] }, 'PUT'); await refresh(); }
        return void waitFor({ ...await v1('claim', { code: (m ? m[2] : v.link).trim().toUpperCase() }), invite: true });
      }
      if (session.info.letter) { // Firebase: a letter with a link instead of a code
        await v1('mail-code', { email: v.email }); mode = 'in'; gate(); return toast('Лист надіслано. Глянь і в «Спам»');
      }
      const slot = $('[data-mail]', g);
      if (session.info.mail && slot && !slot.firstChild) { // the server can send letters: first check the address is theirs
        await v1('mail-code', { email: v.email });
        toast('Код уже летить на пошту');
        slot.innerHTML = input('mail_code', 'Код із листа', 'inputmode="numeric" maxlength="6" required');
        $('input', slot).focus(); return;
      }
      if (mode !== 'lost') return signed(await v1('register', { name: localName() || v.email.split('@')[0], ...v }));
      const body = { email: v.email, password: v.password };
      let d;
      try { d = await v1('reset', v); } catch (e) { // the password is new already, only a place for this device is missing
        if (e.code === 'device_limit') return limit(e, async (id) => signed(await v1('login', { ...body, replace: id })));
        throw e;
      }
      if (d.pending) return void waitFor({ ...d, body });
      if (d.need_recovery) { hold = { spare: true, body }; return gate(); }
      signed(d);
    }, (e) => { peek.sad(); guard.wrong(e.code); setTimeout(held); });
  }
  /** After several wrong passwords in a row the button rests, each time longer. Firebase counts on its own side too. */
  function held() {
    clearTimeout(clock);
    const b = $('.gate form button.main', box), left = guard.left(); if (!b) return;
    b.dataset.name ||= b.textContent;
    b.disabled = left > 0; b.textContent = left ? `Спробуй за ${left < 60 ? `${left} с` : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}` : b.dataset.name;
    if (left) clock = setTimeout(held, 1000);
  }

  async function events() {
    try {
      const rows = await v1('events');
      sheet('Останні події', (b) => { b.innerHTML = rows.slice(0, 40).map((r) => `<div class="row"><span>${EVENT[r.kind] || esc(r.kind)}<small>${esc(r.note || '')} ${new Date(r.at * 1000).toLocaleString('uk', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></span></div>`).join('') || '<p class="muted">Поки порожньо</p>'; });
    } catch (e) { toast(e.message); }
  }

  /** The private part: closed until the password is typed, and closed again after five minutes or when the tab is left. */
  function secrets() {
    const me = session.me, at = $('.secret-in', box); if (!at || !me) return;
    at.innerHTML = Date.now() < bare ? `<div class="row"><span><small>ID акаунта</small><b class="mono">${esc(me.id)}</b></span><button type="button" class="round" data-copy="${esc(me.id)}" aria-label="Скопіювати ID">${icon('copy', 17)}</button></div>
      <div class="row"><span><small>Акаунт створено</small><b>${me.created ? new Date(me.created * 1000).toLocaleDateString('uk', { day: 'numeric', month: 'long', year: 'numeric' }) : 'невідомо'}${me.google ? ', вхід через Google' : ''}</b></span></div>
      <div class="row"><span><small>Запасні коди</small><b>лишилось ${me.recovery_left}</b></span>${btn('Створити нові', '', 'data-acc="codes"')}</div>
      <div class="row"><span><small>Код для входу</small><b>якщо новий пристрій просить цифри</b></span>${btn('Показати', '', 'data-acc="code"')}</div>
      <div class="row"><span><small>Історія входів</small><b>хто й коли заходив</b></span>${btn('Відкрити', '', 'data-acc="events"')}</div>
      ${btn('Сховати', 'eye-off', 'data-acc="hide"')}`
      : `<div class="row">${icon('lock', 20)}<span>ID акаунта, запасні коди, історія входів<small>Відкриваються твоїм паролем</small></span>${btn('Відкрити', '', 'data-acc="bare"')}</div>`;
  }
  function inside() {
    const me = session.me; if (!me) return '';
    return `<div class="tariff-spot"></div>
      <div class="box devices"><h3>Твої пристрої: ${me.devices.length} з ${me.max_devices}</h3>${me.devices.map((d) => `<div class="row">${icon(KIND[d.kind] || 'monitor', 22)}<span>${esc(d.name)}<small>${d.current ? 'цей пристрій' : `був ${new Date(d.seen * 1000).toLocaleDateString('uk')}`}</small></span>${d.current ? '' : `<button type="button" class="round" data-rm="${esc(d.id)}" aria-label="Прибрати ${esc(d.name)}">${icon('x', 17)}</button>`}</div>`).join('')}
        ${btn('Додати пристрій', 'plus', 'data-acc="add"', true)}
        <p class="muted">${icon('shield', 15)} Skynet Defense увімкнено: новий пристрій зайде лише з твого «так».</p>
      ${!host.phone && session.info.firebase ? `<div class="row far">${icon('smartphone', 24)}<span><b>Керування з телефона</b><small>Телефон бачить екран, дає завдання й керує мишкою. Комп’ютер не засинає, поки це ввімкнено</small></span><label class="sw"><input type="checkbox" data-far aria-label="Керування з телефона" ${far ? 'checked' : ''}><i></i></label></div>` : ''}</div>
      <div class="box private"><h3>Особисті дані</h3><div class="row"><span><small>Пошта</small><b>${esc(me.email)}</b></span></div><div class="row"><span><small>Пароль</small><b aria-label="прихований">••••••••</b></span>${btn('Змінити', '', 'data-acc="password"')}</div><div class="secret-in"></div></div>
      <div class="box saved"><h3>Збережено в акаунті</h3><div class="saved-in"></div></div>`;
  }
  /** The last thing on the page, apart from the rest: what cannot be pressed by accident. */
  const leaving = () => `<div class="box leave"><div class="row"><span><b>Вийти з акаунта</b><small>Усе, що є на цьому ${HERE}, лишиться</small></span>${btn('Вийти', 'log-out', 'data-acc="out"')}</div>
      <div class="row"><span><b>Видалити акаунт</b><small>Назавжди: пристрої, тариф і все збережене</small></span>${btn('Видалити', 'trash-2', 'data-acc="del"')}</div></div>`;
  function saved() {
    const out = $('.saved-in', box); if (!out) return;
    const n = (k, ...w) => `${k} ${plural(k, ...w)}`;
    const text = cloud.off ? 'У тарифі «Про» синхронізації немає' : cloud.error ? `Не вийшло: ${cloud.error}. Спробую ще раз сам` : !cloud.at ? 'Зберігаю…' : `${n(cloud.chats, 'чат', 'чати', 'чатів')}, ${n(cloud.notes, 'нотатка', 'нотатки', 'нотаток')}, ${[cloud.tasks && n(cloud.tasks, 'справа', 'справи', 'справ'), cloud.flows && n(cloud.flows, 'сценарій', 'сценарії', 'сценаріїв'), cloud.facts && n(cloud.facts, 'факт про тебе', 'факти про тебе', 'фактів про тебе')].filter(Boolean).map((x) => `${x}, `).join('')}вигляд і налаштування`;
    out.innerHTML = `<div class="row">${icon(cloud.error ? 'cloud-sun' : 'check', 22)}<span>${esc(text)}<small>${cloud.at ? `востаннє о ${new Date(cloud.at).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })}` : ''}</small></span></div>
      ${cloud.big ? `<p class="muted">Завеликі для акаунта, лишились тільки тут: ${cloud.big}</p>` : ''}${cloud.unfit ? `<p class="muted">Сценарії, яким на цьому комп’ютері бракує програми чи клавіші: ${cloud.unfit}</p>` : ''}
      <div class="chips-row">${btn('Зберегти зараз', 'rotate-ccw', 'data-acc="sync"')}${cloud.skipped ? btn(`Додати з попереднього акаунта: ${cloud.skipped}`, 'plus', 'data-acc="take"') : ''}</div>`;
  }
  function ring() {
    const d = session.defense, c = $('dialog[open] .df .code'), bar = $('dialog[open] .df u');
    if (!d || !c) return;
    if (c.textContent === d.code) return;
    c.textContent = d.code;
    bar.style.animation = 'none'; void bar.offsetWidth; // the bar starts where the code really is
    bar.style.animation = `drain ${d.step}s linear ${-(d.step - d.left + (performance.now() - d.at) / 1000)}s forwards`;
  }
  function draw() {
    if (!alive) return;
    const state = !session.ready ? 'wait' : session.signed ? `in${JSON.stringify([session.me?.devices, session.me?.recovery_left, session.me?.plan, session.me?.email, session.info.firebase])}` : `out${session.info.google}${session.info.mail}${session.info.letter}${session.server}${session.moved}`;
    if (state !== shown && !(state.startsWith('out') && shown.startsWith('out') && box.querySelector('input:focus'))) {
      shown = state;
      $('.who-box', box).innerHTML = !session.ready ? '<div class="box"><p class="muted">Хвилинку…</p></div>' : session.signed ? inside() : '<div class="box gate"></div>';
      const end = $('.leave-box', box); if (end) end.innerHTML = session.signed && session.me ? leaving() : '';
      if (!session.signed) bare = 0;
      secrets();
      stopPlans(); stopPlans = $('.tariff-spot', box) ? mountPlans($('.tariff-spot', box)) : () => {};
      if (session.ready && !session.signed) gate(session.problem);
    }
    ring(); saved();
  }
  if (!$('.who-box', box)) box.innerHTML = '<div class="who-box"></div>';
  // may the phone run this computer: the switch lives in the core (accounts/far.py)
  const farDraw = (d) => { far = d.on; const c = $('[data-far]', box); if (c) c.checked = far; };
  if (host.real && !host.phone) call('far').then(farDraw, () => {});
  box.onchange = async (e) => { if (!('far' in e.target.dataset)) return; try { farDraw(await call('far', { on: e.target.checked }, 'PUT')); toast(far ? 'Тепер телефон може керувати цим ПК' : 'Телефон більше не керує цим ПК'); } catch (x) { e.target.checked = far; toast(x.message); } };
  box.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.m) { mode = d.m; who = ''; make = false; gate(); }
    else if (d.make !== undefined) { make = !!d.make; who = null; gate(); }
    else if (d.rm) { const x = session.me.devices.find((v) => v.id === d.rm); again(`Прибрати «${x.name}»?`, 'Він одразу вийде з акаунта.', 'Прибрати', async (v) => { await v1(`devices/${d.rm}/remove`, v); await refresh(); }, 'remove', d.rm); }
    else if (d.copy) navigator.clipboard?.writeText(d.copy).then(() => toast('Скопійовано'), () => toast('Не вдалося скопіювати'));
    else if (d.acc === 'bare') again('Відкрити особисті дані', 'Впиши пароль від акаунта. За п’ять хвилин усе закриється само.', 'Відкрити', async (v) => { await v1('unlock', v); bare = Date.now() + 300e3; secrets(); clearTimeout(shutAt); shutAt = setTimeout(secrets, 300.5e3); }, 'unlock');
    else if (d.acc === 'hide') { bare = 0; secrets(); }
    else if (d.acc === 'lost') { mode = 'lost'; spare = false; gate(); }
    else if (d.acc === 'how') { spare = !spare; gate(); }
    else if (d.acc === 'cancel') { hold = null; turn++; gate(); }
    else if (d.acc === 'spare') { turn++; hold = { spare: true, busy: true, body: hold.body }; gate(); }
    else if (d.acc === 'letter') { b.disabled = true; byLetter(hold.body).catch((x) => { b.disabled = false; $('.gate .err', box).textContent = x.message; }); }
    else if (d.acc === 'restart') { const { body } = hold; sheet('Почати заново?', (s, close) => { s.innerHTML = `<p>Пошта й пароль лишаться. Те, що було збережено в цьому акаунті, зникне назавжди. Дані на твоїх пристроях лишаться.</p>${btn('Почати заново', 'rotate-ccw', 'data-x', true)}<p class="err"></p>`; $('[data-x]', s).onclick = async (ev) => { ev.currentTarget.disabled = true; try { const r = await v1('restart', { ...body, name: localName() || body.email.split('@')[0] }); close(); signed(r); } catch (x) { $('.err', s).textContent = x.message; $('[data-x]', s).disabled = false; } }; }); }
    else if (d.acc === 'google') google();
    else if (d.who !== undefined) { who = known()[+d.who].email; gate(); $('.gate [name=password]', box)?.focus(); }
    else if (d.forget !== undefined) { forget(known()[+d.forget].email); gate(); }
    else if (d.acc === 'another') { who = ''; gate(); }
    else if (d.acc === 'list') { who = null; gate(); }
    else if (d.acc === 'sync') syncNow();
    else if (d.acc === 'take') takeAll();
    else if (d.acc === 'add') addDevice();
    else if (d.acc === 'events') events();
    else if (d.acc === 'code') { sheet('Код для входу', (s) => { s.innerHTML = '<p>Якщо новий пристрій просить код, а запитання тут не спливло, введи там ці цифри.</p><div class="defense"><div class="df"><b class="bignum code">······</b><i><u></u></i></div></div>'; }); ring(); }
    else if (d.acc === 'codes') again('Нові запасні коди', 'Старі коди перестануть діяти.', 'Створити', async (v) => { codes((await v1('recovery', v)).recovery); await refresh(); }, 'recovery');
    else if (d.acc === 'password') sheet('Новий пароль', (s, close) => {
      s.innerHTML = `<p>Інші пристрої вийдуть з акаунта.</p><form>${pass('old', 'Теперішній пароль')}${pass('new', 'Новий пароль, від 8 символів', true)}<p class="err"></p><button class="btn main">Змінити</button></form>${session.info.firebase ? btn('Забув теперішній', 'mail', 'data-forgot') : ''}`;
      const lost = $('[data-forgot]', s); if (lost) lost.onclick = () => { close(); forgot(); };
      onSubmit(s, async (v) => { await v1('password', v); close(); toast('Пароль змінено'); await refresh(); });
    });
    else if (d.acc === 'out') sheet('Вийти з акаунта?', (s, close) => {
      s.innerHTML = `<p>Розмови на цьому ${HERE} лишаться.</p>${btn('Вийти', 'log-out', 'data-x', true)}`;
      $('[data-x]', s).onclick = async () => { try { await v1('logout', {}); } catch (x) { toast(x.message); } close(); shown = ''; await refresh(); };
    });
    else if (d.acc === 'del') again('Видалити акаунт назавжди?', `Зникнуть пристрої, тариф і все, що збережено в акаунті. Те, що є на цьому ${HERE}, лишиться.`, 'Видалити', async (v) => { await v1('delete', v); await refresh(); });
  };
  const offs = [on('session', draw), on('defense', () => { if (alive) ring(); }), on('synced', () => { if (alive) saved(); })];
  watch(true);
  draw(); refresh();
  return () => { alive = false; turn++; peek?.off(); clearTimeout(clock); clearTimeout(shutAt); watch(false); stopPlans(); offs.forEach((f) => f()); box.onclick = box.onchange = null; };
}

/** What every start asks until the person is in: sign in or make an account. «Пізніше» puts it off until the next start. */
export function join() {
  if (!host.real) return;
  let off = () => {};
  const open = () => {
    if (!session.ready || (host.phone && session.info.firebase === undefined)) return; // the phone learns a moment later whether it has a cloud
    off();
    if (session.signed || (host.phone && !session.info.firebase)) return;
    sheet('Твій акаунт Skynet', (b, close) => {
      b.innerHTML = `<div class="join"></div>${btn('Пізніше', 'x', 'data-later')}`;
      const stop = mountCloud($('.join', b), () => store.get('profile', {}).name || ''), done = on('session', () => { if (session.signed) close(); });
      $('[data-later]', b).onclick = close;
      b.closest('dialog').addEventListener('close', () => { stop(); done(); });
    });
  };
  off = on('session', open);
  refresh();
}
