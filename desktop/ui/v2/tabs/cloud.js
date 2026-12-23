// The working part of «Акаунт»: sign up and sign in, devices (at most three), Skynet Defense,
// password and recovery codes, and what the models have cost. Everything here is the core's.
import { $, $$, icon, esc, on, toast, sheet, plural, dayKey } from '../core/lib.js';
import { btn } from '../core/page.js';
import { api } from '../core/host.js';
import { session, call, v1, refresh, entered, watch } from '../core/session.js';
import { cloud, syncNow, takeAll } from '../core/cloud-sync.js';

const KIND = { pc: 'monitor', laptop: 'laptop', phone: 'smartphone' };
const EVENT = { created: 'Створено акаунт', device_added: 'Додано пристрій', device_removed: 'Прибрано пристрій', logout: 'Вихід', bad_code: 'Невірний код', approved: 'Підтверджено вхід', denied: 'Відхилено вхід', password_changed: 'Змінено пароль', recovery_used: 'Вхід запасним кодом', recovery_new: 'Нові запасні коди' };
const input = (name, label, extra = '') => `<label class="lab">${label}<input class="field" name="${name}" ${extra}></label>`;
const pass = (name = 'password', label = 'Пароль', fresh = false) => input(name, label, `type="password" autocomplete="${fresh ? 'new-password' : 'current-password'}" required${fresh ? ' minlength="10"' : ''}`);
const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} млн` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} тис` : String(n));

function onSubmit(root, run) {
  const f = $('form', root), err = $('.err', root);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = $('button.main', f); if (b.disabled) return;
    err.textContent = ''; b.disabled = true;
    try { await run(Object.fromEntries(new FormData(f))); } catch (x) { err.textContent = x.message; }
    b.disabled = false;
  };
}
/** A question that needs the password once more. */
function again(title, text, label, run) {
  sheet(title, (b, close) => {
    b.innerHTML = `<p>${esc(text)}</p><form>${pass()}<p class="err" role="alert"></p><button class="btn main">${esc(label)}</button></form>`;
    onSubmit(b, async (v) => { await run(v); close(); });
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
  let mode = 'new', spare = false, hold = null, turn = 0, alive = true, shown = '';
  const signed = (d) => { hold = null; turn++; entered(d); if (d.recovery) codes(d.recovery); };

  async function letter(d) { // the account appears after the link in the letter is opened
    const mine = ++turn; hold = d; gate();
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
  function limit(e, retry) {
    sheet('Уже три пристрої', (b, close) => {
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
        if (d.need_recovery) { mode = 'in'; return gate('Немає довірених пристроїв. Увійди поштою, паролем і запасним кодом'); }
        return d.pending ? void waitFor(d) : signed(d);
      }
    } catch (e) { gate(e.message); }
  }
  function server() {
    sheet('Де живе акаунт', (b, close) => {
      b.innerHTML = `<p>${session.server ? `Зараз на сервері ${esc(session.server)}.` : 'Зараз у базі на цьому комп’ютері.'} Якщо є спільний сервер Скайнета, впиши його адресу. Порожнє поле поверне на цей комп’ютер.</p>
        <form>${input('url', 'Адреса сервера', `value="${esc(session.server)}" placeholder="https://…"`)}<p class="err"></p><button class="btn main">Зберегти</button></form>`;
      onSubmit(b, async (v) => { await call('server', v, 'PUT'); close(); await refresh(); });
    });
  }

  function gate(error = '') {
    const g = $('.gate', box); if (!g || session.signed) return;
    const tabs = `<div class="seg">${[['new', 'Створити'], ['in', 'Увійти'], ['link', 'З іншого пристрою']].map(([k, n]) => `<button type="button" data-m="${k}" aria-pressed="${mode === k}">${n}</button>`).join('')}</div>`;
    const google_ = session.info.google ? `<button type="button" class="btn" data-acc="google">${icon('globe', 17)}Увійти через Google</button>` : '';
    let title = '', fields = '', ok = '', extra = '';
    if (hold?.ticket) { title = `<p>${esc(hold.email)} підтверджено. Придумай пароль.</p>`; fields = input('name', 'Ім’я', `maxlength="40" value="${esc(localName())}"`) + pass('password', 'Пароль, від 10 символів', true); ok = 'Готово'; }
    else if (hold?.letter) { title = `<p>Я надіслав лист на ${esc(hold.email)}. Відкрий посилання в ньому, і я впущу тебе сам. Листа немає? Глянь у «Спам».</p>`; extra = '<button type="button" class="btn" data-acc="cancel">Скасувати</button>'; }
    else if (hold?.spare) { title = '<p>Немає жодного довіреного пристрою. Введи запасний код.</p>'; fields = input('recovery', 'Запасний код', 'autocomplete="off" required'); ok = 'Увійти'; }
    else if (hold) {
      title = `<p>Підтвердь на іншому пристрої: там вибери це число.</p><b class="bignum">${+hold.number}</b>`;
      fields = hold.body ? input('code', 'Або код із пристрою', 'autocomplete="one-time-code" required') : ''; ok = hold.body ? 'Увійти з кодом' : '';
      extra = `<button type="button" class="btn" data-acc="cancel">Скасувати</button>${hold.body ? '<button type="button" class="btn" data-acc="spare">Пристрою немає під рукою</button>' : ''}`;
    } else if (mode === 'new') { fields = input('name', 'Ім’я', `maxlength="40" value="${esc(localName())}"`) + input('email', 'Пошта', 'type="email" autocomplete="email" required') + pass('password', 'Пароль, від 10 символів', true) + '<span data-mail></span>'; ok = 'Створити акаунт'; extra = google_; }
    else if (mode === 'link') { fields = input('link', 'Код або посилання з іншого пристрою', 'autocomplete="off" required'); ok = 'Під’єднати'; }
    else if (mode === 'lost' && session.info.letter) { title = '<p>Надішлю лист, у ньому поставиш новий пароль. Потім увійди з ним: вхід підтвердиш на іншому пристрої або запасним кодом.</p>'; fields = input('email', 'Пошта', 'type="email" autocomplete="email" required'); ok = 'Надіслати лист'; }
    else if (mode === 'lost') { const by = session.info.mail && !spare; fields = input('email', 'Пошта', 'type="email" required') + (by ? '<span data-mail></span>' : input('recovery', 'Запасний код', 'autocomplete="off" required')) + pass('password', 'Новий пароль, від 10 символів', true); ok = 'Повернути акаунт'; extra = session.info.mail ? `<button type="button" class="btn" data-acc="how">${by ? 'Маю запасний код' : 'Код на пошту'}</button>` : ''; }
    else { fields = input('email', 'Пошта', 'type="email" autocomplete="email" required') + pass(); ok = 'Увійти'; extra = `${google_}<button type="button" class="btn" data-acc="lost">Забув пароль</button>`; }
    g.innerHTML = `${hold ? '' : tabs}${title}<form>${fields}<p class="err" role="alert">${esc(error)}</p><div class="chips-row">${ok ? `<button class="btn main">${ok}</button>` : ''}${extra}</div></form>
      ${hold ? '' : `<button type="button" class="link" data-acc="server">${session.info.firebase ? 'Акаунт у хмарі Firebase' : session.server ? `Сервер: ${esc(session.server.replace('https://', ''))}` : 'Акаунт зберігається на цьому комп’ютері. Змінити'}</button>`}`;
    onSubmit(g, async (v) => {
      if (hold?.ticket) return signed(await v1('google/finish', { ...v, ticket: hold.ticket }));
      if (hold) return enter({ ...hold.body, ...v });
      if (mode === 'in') return enter(v);
      if (mode === 'link') {
        const m = v.link.trim().match(/^(https:\/\/[^/\s]+)\/d#([\w-]+)$/);
        if (m && m[1] !== session.server) { await call('server', { url: m[1] }, 'PUT'); await refresh(); }
        return void waitFor(await v1('claim', { code: m ? m[2] : v.link.trim() }));
      }
      if (session.info.letter) { // Firebase: a letter with a link instead of a code
        if (mode === 'lost') { await v1('mail-code', { email: v.email }); mode = 'in'; gate(); return toast('Лист надіслано. Постав новий пароль і повертайся'); }
        return void letter(await v1('register', v));
      }
      const slot = $('[data-mail]', g);
      if (session.info.mail && slot && !slot.firstChild) { // the server can send letters: first check the address is theirs
        await v1('mail-code', { email: v.email });
        toast('Код уже летить на пошту');
        slot.innerHTML = input('mail_code', 'Код із листа', 'inputmode="numeric" maxlength="6" required');
        $('input', slot).focus(); return;
      }
      if (mode !== 'lost') return signed(await v1('register', v));
      const body = { email: v.email, password: v.password };
      let d;
      try { d = await v1('reset', v); } catch (e) { // the password is new already, only a place for this device is missing
        if (e.code === 'device_limit') return limit(e, async (id) => signed(await v1('login', { ...body, replace: id })));
        throw e;
      }
      if (d.pending) return void waitFor({ ...d, body });
      if (d.need_recovery) { hold = { spare: true, body }; return gate(); }
      signed(d);
    });
  }

  async function addDevice() {
    let t = 0, stopApproved = () => {};
    sheet('Додати пристрій', (b, close) => {
      b.closest('dialog').addEventListener('close', () => { clearTimeout(t); stopApproved(); v1('invite', undefined, 'DELETE').catch(() => {}); });
      stopApproved = on('approved', close);
      const show = async () => {
        try {
          const v = await v1('invite', {}), link = v.url || (session.server ? `${session.server}/d#${v.code}` : '');
          if (!b.isConnected) return;
          b.innerHTML = `${v.qr ? `<img class="qr-code" alt="QR для підключення" src="data:image/svg+xml,${encodeURIComponent(v.qr)}">` : ''}<p>Наведи камеру телефона на QR або введи цей код на іншому комп’ютері. Він живе дві хвилини.</p><pre class="codes">${esc(link || v.code)}</pre>${btn('Скопіювати', 'copy', 'data-x="copy"')}`;
          b.onclick = (e) => { if (e.target.closest('[data-x=copy]')) navigator.clipboard?.writeText(link || v.code).then(() => toast('Скопійовано'), () => toast('Не вдалося скопіювати')); };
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
  async function events() {
    try {
      const rows = await v1('events');
      sheet('Останні події', (b) => { b.innerHTML = rows.slice(0, 40).map((r) => `<div class="row"><span>${EVENT[r.kind] || esc(r.kind)}<small>${esc(r.note || '')} ${new Date(r.at * 1000).toLocaleString('uk', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></span></div>`).join('') || '<p class="muted">Поки порожньо</p>'; });
    } catch (e) { toast(e.message); }
  }

  function inside() {
    const me = session.me; if (!me) return '';
    const until = me.plan.active ? `до ${new Date(me.plan.until * 1000).toLocaleDateString('uk')}` : 'без тарифу';
    return `<div class="box" data-of="acc"><h3>Акаунт</h3><div class="row">${icon('user-round', 22)}<span>${esc(me.email)}<small>${esc(me.plan.title)}, ${until}</small></span></div>
        </div>
      <div class="box saved" data-of="acc"><h3>Збережено в акаунті</h3><div class="saved-in"></div></div>
      <div class="box defense" data-of="guard"><h3>Skynet Defense</h3><div class="df"><b class="bignum code">······</b><i><u></u></i></div><p class="muted">Код для входу на новому пристрої. Діє один раз і оновлюється сам.</p></div>
      <div class="box" data-of="guard"><h3>Вхід в акаунт</h3><div class="chips-row">${btn('Змінити пароль', 'key-round', 'data-acc="password"')}${btn('Запасні коди', 'shield', 'data-acc="codes"')}${btn('Події', 'history', 'data-acc="events"')}</div>
        <p class="muted">Запасних кодів лишилось: ${me.recovery_left}</p></div>
      <div class="box devices" data-of="devices"><h3>Пристрої: ${me.devices.length} з ${me.max_devices}</h3>${me.devices.map((d) => `<div class="row">${icon(KIND[d.kind] || 'monitor', 22)}<span>${esc(d.name)}<small>${d.current ? 'цей пристрій' : `був ${new Date(d.seen * 1000).toLocaleDateString('uk')}`}</small></span>${d.current ? '' : `<button type="button" class="round" data-rm="${esc(d.id)}" aria-label="Прибрати ${esc(d.name)}">${icon('x', 17)}</button>`}</div>`).join('')}${btn('Додати пристрій', 'qr-code', 'data-acc="add"', true)}</div>
      <div class="chips-row" data-of="acc">${btn('Вийти з акаунта', 'log-out', 'data-acc="out"')}${btn('Видалити акаунт', 'trash-2', 'data-acc="del"')}</div>`;
  }
  function saved() {
    const out = $('.saved-in', box); if (!out) return;
    const n = (k, ...w) => `${k} ${plural(k, ...w)}`;
    const text = cloud.error ? `Не вийшло: ${cloud.error}. Спробую ще раз сам` : !cloud.at ? 'Зберігаю…' : `${n(cloud.chats, 'чат', 'чати', 'чатів')}, ${n(cloud.notes, 'нотатка', 'нотатки', 'нотаток')}, ${[cloud.tasks && n(cloud.tasks, 'справа', 'справи', 'справ'), cloud.flows && n(cloud.flows, 'сценарій', 'сценарії', 'сценаріїв'), cloud.facts && n(cloud.facts, 'факт про тебе', 'факти про тебе', 'фактів про тебе')].filter(Boolean).map((x) => `${x}, `).join('')}вигляд і налаштування`;
    out.innerHTML = `<div class="row">${icon(cloud.error ? 'cloud-sun' : 'check', 22)}<span>${esc(text)}<small>${cloud.at ? `востаннє о ${new Date(cloud.at).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })}` : ''}</small></span></div>
      ${cloud.big ? `<p class="muted">Завеликі для акаунта, лишились тільки тут: ${cloud.big}</p>` : ''}${cloud.unfit ? `<p class="muted">Сценарії, яким на цьому комп’ютері бракує програми чи клавіші: ${cloud.unfit}</p>` : ''}
      <div class="chips-row">${btn('Зберегти зараз', 'rotate-ccw', 'data-acc="sync"')}${cloud.skipped ? btn(`Додати з попереднього акаунта: ${cloud.skipped}`, 'plus', 'data-acc="take"') : ''}</div>`;
  }
  function ring() {
    const d = session.defense, c = $('.code', box), bar = $('.df u', box);
    if (!d || !c) return;
    if (c.textContent === d.code) return;
    c.textContent = d.code;
    bar.style.animation = 'none'; void bar.offsetWidth; // the bar starts where the code really is
    bar.style.animation = `drain ${d.step}s linear ${-(d.step - d.left + (performance.now() - d.at) / 1000)}s forwards`;
  }
  function draw() {
    if (!alive) return;
    const state = !session.ready ? 'wait' : session.signed ? `in${JSON.stringify([session.me?.devices, session.me?.recovery_left, session.me?.plan])}` : `out${session.info.google}${session.info.mail}${session.info.letter}${session.server}`;
    if (state !== shown && !(state.startsWith('out') && shown.startsWith('out') && box.querySelector('input:focus'))) {
      shown = state;
      $('.who-box', box).innerHTML = !session.ready ? '<div class="box"><p class="muted">Питаю ядро про акаунт…</p></div>' : session.signed ? inside() : '<div class="box gate" data-of="guard devices acc"></div>';
      if (session.ready && !session.signed) gate(session.problem);
    }
    ring(); saved();
  }
  async function costs() {
    const out = $('.costs', box);
    try {
      const u = await api('/account/usage');
      const sum = (d) => (d ? d.input + d.output : 0), at = (back) => dayKey(new Date(Date.now() - back * 864e5));
      const last = (n) => Array.from({ length: n }, (_, i) => sum(u.days[at(i)])).reduce((a, b) => a + b, 0);
      const top = u.models[0] ? u.models[0].input + u.models[0].output : 1;
      out.innerHTML = `<h3>Токени моделей</h3><div class="stats">${[['сьогодні', 1], ['тиждень', 7], ['місяць', 30]].map(([n, k]) => `<div><b>${short(last(k))}</b><small>${n}</small></div>`).join('')}</div>
        ${u.models.slice(0, 5).map((m) => `<div class="model-row"><span>${esc(m.model)}</span><b>${short(m.input + m.output)}</b><i style="width:${Math.max(3, Math.round((m.input + m.output) / top * 100))}%"></i></div>`).join('') || '<p class="muted">Скайнет ще не витрачав токенів.</p>'}`;
    } catch (e) { out.innerHTML = `<h3>Токени моделей</h3><p class="muted">${esc(e.message)}</p>`; }
  }

  box.innerHTML = '<div class="who-box"></div><div class="box costs" data-of="acc"></div>';
  box.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.m) { mode = d.m; gate(); }
    else if (d.rm) { const x = session.me.devices.find((v) => v.id === d.rm); again(`Прибрати «${x.name}»?`, 'Він одразу вийде з акаунта.', 'Прибрати', async (v) => { await v1(`devices/${d.rm}/remove`, v); await refresh(); }); }
    else if (d.acc === 'lost') { mode = 'lost'; spare = false; gate(); }
    else if (d.acc === 'how') { spare = !spare; gate(); }
    else if (d.acc === 'cancel') { hold = null; turn++; gate(); }
    else if (d.acc === 'spare') { turn++; hold = { spare: true, body: hold.body }; gate(); }
    else if (d.acc === 'google') google();
    else if (d.acc === 'server') server();
    else if (d.acc === 'sync') syncNow();
    else if (d.acc === 'take') takeAll();
    else if (d.acc === 'add') addDevice();
    else if (d.acc === 'events') events();
    else if (d.acc === 'codes') again('Нові запасні коди', 'Старі коди перестануть діяти.', 'Створити', async (v) => { codes((await v1('recovery', v)).recovery); await refresh(); });
    else if (d.acc === 'password') sheet('Новий пароль', (s, close) => {
      s.innerHTML = `<p>Інші пристрої вийдуть з акаунта.</p><form>${pass('old', 'Теперішній пароль')}${pass('new', 'Новий пароль, від 10 символів', true)}<p class="err"></p><button class="btn main">Змінити</button></form>`;
      onSubmit(s, async (v) => { await v1('password', v); close(); toast('Пароль змінено'); await refresh(); });
    });
    else if (d.acc === 'out') sheet('Вийти з акаунта?', (s, close) => {
      s.innerHTML = `<p>Розмови на цьому комп’ютері лишаться.</p>${btn('Вийти', 'log-out', 'data-x', true)}`;
      $('[data-x]', s).onclick = async () => { try { await v1('logout', {}); } catch (x) { toast(x.message); } close(); shown = ''; await refresh(); };
    });
    else if (d.acc === 'del') again('Видалити акаунт назавжди?', 'Зникнуть пристрої, тариф і все, що збережено в акаунті. Те, що є на цьому комп’ютері, лишиться.', 'Видалити', async (v) => { await v1('delete', v); await refresh(); });
  };
  const offs = [on('session', draw), on('defense', () => { if (alive) ring(); }), on('synced', () => { if (alive) saved(); })];
  watch(true);
  draw(); costs(); refresh();
  return () => { alive = false; turn++; watch(false); offs.forEach((f) => f()); box.onclick = null; };
}
