const $ = (q) => document.querySelector(q), $$ = (q) => [...document.querySelectorAll(q)];
const EN = document.documentElement.lang === 'en', t = (uk, en) => (EN ? en : uk);
const ROOT = new URL('./', import.meta.url).href; // the English page lives one folder down
// Копія сайту на *.vercel.app (чи *.pages.dev) тримає лише сторінки; великі файли й ключ беруться з GitHub.
const FILES = /\.(vercel\.app|pages\.dev)$/.test(location.hostname) ? 'https://oko794314-cmyk.github.io/skynet-releases/' : ROOT;
const press = (list, b) => list.forEach((x) => x.setAttribute('aria-pressed', x === b));
const bg = (el, name) => { el.style.backgroundImage = `url(${ROOT}app/scenes/${name}.svg)`; };
$$('[data-bg]:not([data-bg=dyuny])').forEach((el) => bg(el, el.dataset.bg));

/* background: the whole page and the app window change together */
const SCENES = EN ? { hory: 'Mountains', lis: 'Forest', more: 'Sea', siayvo: 'Aurora', misto: 'City', nich: 'Night', dyuny: 'Dunes', snih: 'Snow' } : { hory: 'Гори', lis: 'Ліс', more: 'Море', siayvo: 'Сяйво', misto: 'Місто', nich: 'Ніч', dyuny: 'Дюни', snih: 'Сніг' };
const SHOTS = ROOT + (EN ? 'img/en/' : 'img/');
let scene = 'hory';
const paint = () => { const i = document.createElement('i'); bg(i, scene); $('#sky').append(i); while ($('#sky').children.length > 2) $('#sky').firstChild.remove(); };
paint();
$('#scenes').innerHTML = Object.entries(SCENES).map(([k, n]) => `<button type="button" data-k="${k}" aria-pressed="${k === scene}" style="background-image:url(${ROOT}app/scenes/${k}.svg)" aria-label="${n}" title="${n}"></button>`).join('');
$('#scenes').onclick = async (e) => {
  const b = e.target.closest('button'); if (!b || b.dataset.k === scene) return;
  scene = b.dataset.k; press($$('#scenes button'), b);
  const next = new Image(); next.src = `${SHOTS}home-${scene}.webp`;
  const mine = scene;
  await next.decode().catch(() => {});
  if (mine !== scene) return; // another one was picked while this loaded
  $('#shot').src = next.src; document.body.dataset.scene = scene; paint();
  pet?.emote('happy', 1.5);
};

/* one phrase, the agent's steps */
const STEPS = [
  [['Знаходжу файл', 'лекція.pdf у Завантаженнях'], ['Читаю', 'усі сторінки, від початку до кінця'], ['Готово', 'короткий переказ уже в чаті']],
  [['Дивлюся, що лежить', 'вісімнадцять файлів абияк'], ['Розкладаю по теках', 'документи, фото, відео, встановлення'], ['Готово', 'не сподобалось? Поверну все назад']],
  [['Вмикаю музику', 'тихо, на 35'], ['Роблю світло теплішим', 'очам легше ввечері'], ['Показую план', 'що ще лишилося на сьогодні']],
  [['Пишу чернетку', '«Олеже, буду на 15 хвилин пізніше»'], ['Показую тобі', 'можна виправити'], ['Чекаю твого «так»', 'без нього нічого не надішлю', 1]],
];
const STEPS_EN = [
  [['Finding the file', 'lecture.pdf in Downloads'], ['Reading', 'every page, start to finish'], ['Done', 'a short summary is in the chat']],
  [['Looking around', 'eighteen files all over the place'], ['Sorting into folders', 'documents, photos, videos, installers'], ['Done', 'not happy? I can put it all back']],
  [['Putting on music', 'quietly, at 35'], ['Warming the light', 'easier on the eyes at night'], ['Showing the plan', 'what is still left today']],
  [['Writing a draft', '“Oleh, I will be 15 minutes late”'], ['Showing it to you', 'you can fix it'], ['Waiting for your “yes”', 'nothing is sent without it', 1]],
];
$('#phrases').onclick = (e) => {
  const b = e.target.closest('button'), all = $$('#phrases button'); if (!b) return;
  press(all, b);
  $('#steps').innerHTML = (EN ? STEPS_EN : STEPS)[all.indexOf(b)].map(([t, s, wait], i) => `<li style="--i:${i}" ${wait ? 'class="wait"' : ''}><b>${t}</b><span>${s}</span></li>`).join('');
};

/* permissions you can try */
const RULES = [
  ['Читати файли', 2, ['Файли не відкриваю.', 'Хочу прочитати «лекція.pdf». Можна?', 'Прочитав «лекція.pdf», ось головне.']],
  ['Писати чернетки', 2, ['Чернеток не пишу.', 'Скласти відповідь Олегу?', 'Чернетка для Олега готова.']],
  ['Надсилати', 1, ['Нічого не надсилаю, навіть якщо попросиш.', 'Лист для Олега готовий. Надіслати?']],
  ['Видаляти', 0, ['Нічого не видаляю.', 'Видалити 3 старі файли? Покажу які.']],
];
const RULES_EN = [
  ['Read files', 2, ['I do not open files.', 'I want to read “lecture.pdf”. May I?', 'Read “lecture.pdf”, here is the gist.']],
  ['Write drafts', 2, ['I do not write drafts.', 'Should I draft a reply to Oleh?', 'The draft for Oleh is ready.']],
  ['Send', 1, ['I send nothing, even if you ask.', 'The letter to Oleh is ready. Send it?']],
  ['Delete', 0, ['I delete nothing.', 'Delete 3 old files? I will show which.']],
];
const rules = EN ? RULES_EN : RULES;
$('#rules').innerHTML = rules.map(([n, v, a], r) => `<div class="rule"><span>${n}</span><div class="seg" role="group" aria-label="${n}">${t(['Ні', 'Питай', 'Сам'], ['No', 'Ask', 'Auto']).slice(0, a.length).map((t, i) => `<button type="button" data-r="${r}" data-i="${i}" aria-pressed="${i === v}">${t}</button>`).join('')}</div></div>`).join('');
$('#reply').textContent = rules[2][2][1];
$('#rules').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; press([...b.parentNode.children], b); $('#reply').textContent = rules[b.dataset.r][2][b.dataset.i]; };

/* the advert: put a file into site/video and name it here; phones get the upright one */
const VIDEO = { wide: EN ? 'video/overview.mp4' : 'video/ohliad.mp4', tall: EN ? 'video/overview-tall.mp4' : 'video/ohliad-tall.mp4' };
const small = matchMedia('(max-width:640px)');

/* a phone gets its own layout: four screens with a bar at the bottom instead of one long page */
const onPhone = document.documentElement.classList.contains('ph');
const TAB_OF = { start: 'home', top: 'home', features: 'can', trust: 'can', phone: 'can', can: 'can', video: 'video', news: 'video', get: 'get', team: 'get', demo: 'home' };
function tab(name, id) {
  if (!onPhone) return;
  document.documentElement.dataset.tab = name;
  $$('.tabs button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === name));
  const at = id === 'news' && document.getElementById(id);
  if (at) at.scrollIntoView(); else scrollTo({ top: 0, behavior: 'instant' });
}
$$('.tabs button').forEach((b) => b.addEventListener('click', () => { history.replaceState(null, '', `#${b.dataset.tab}`); tab(b.dataset.tab); }));
addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href^="#"]');
  if (!onPhone || !a || a.dataset.file) return; // a file link downloads, handled further down
  const id = a.getAttribute('href').slice(1);
  if (!TAB_OF[id]) return;
  e.preventDefault();
  tab(TAB_OF[id], id);
});
tab(TAB_OF[location.hash.slice(1)] || 'home', location.hash.slice(1));
function screen() {
  const tall = small.matches, file = VIDEO[tall ? 'tall' : 'wide'] || VIDEO.wide || VIDEO.tall;
  const poster = file ? ROOT + file.replace('.mp4', '.jpg') : SHOTS + (tall ? 'phone-home.webp' : 'music.webp');
  $('#screen').classList.toggle('wide', !!file && (!tall || !VIDEO.tall));
  $('#screen').innerHTML = file
    ? `<video controls playsinline preload="none" poster="${poster}" src="${ROOT}${file}"></video>`
    : `<img loading="lazy" src="${ROOT}app/scenes/${tall ? 'siayvo' : 'nich'}.svg" alt=""><p><b>▶</b>${t('Ролик скоро буде тут', 'The video is coming soon')}</p>`;
}
screen();
small.addEventListener('change', screen);
$$('.tile').forEach((a) => a.addEventListener('click', (e) => { if (small.matches) e.preventDefault(); })); // no live demo on a phone

/* download: the public repository holds only the installers */
const REPO = 'oko794314-cmyk/skynet-releases';
const GET = {
  pc: { file: 'Skynet-Setup.exe', name: t('для Windows', 'for Windows'), short: 'Windows', how: t(
    [['Запусти файл', 'Windows може не впізнати новий додаток: «Докладніше», потім «Виконати однаково».'], ['Створи акаунт', 'Пошта й пароль, більше нічого.'], ['Встав ключ моделі', '<a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Безкоштовний від Google</a> підійде.']],
    [['Run the file', 'Windows may not recognise a new app: press “More info”, then “Run anyway”.'], ['Create an account', 'Email and password, nothing else.'], ['Add a model key', 'A <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">free one from Google</a> will do.']]) },
  phone: { file: 'Skynet.apk', name: t('для Android', 'for Android'), short: 'Android', how: t(
    [['Відкрий файл', 'Телефон спитає, чи можна ставити додатки з браузера. Дозволь один раз.'], ['Увійди у свій акаунт', 'Той самий, що й на комп’ютері.'], ['Скажи, що зробити', 'Або пиши своєму комп’ютеру з вкладки «ПК».']],
    [['Open the file', 'The phone asks whether the browser may install apps. Allow it once.'], ['Sign in', 'The same account as on the computer.'], ['Say what to do', 'Or write to your computer from the “PC” tab.']]) },
};
/* the release moment: 1 January 2027, 00:00 in Kyiv; nothing downloads before it */
const LAUNCH = Date.parse('2027-01-01T00:00:00+02:00');
const early = () => Date.now() < LAUNCH;
// what the latest release holds: nothing to set by hand, the buttons wake up when the files are uploaded
let files = {}, state = 'wait'; // wait | ready | none (no release yet) | busy (GitHub limits us) | blind (no answer)
let os = /Android/.test(navigator.userAgent) ? 'phone' : 'pc';
let pack = null, busy = false; // the installers lying on the site itself, encrypted until the release moment
const mb = (n) => Math.round(n / 1e6);
function offer() {
  const o = GET[os], open = !early(), own = (file) => pack?.files[file];
  const note = (file) => (own(file) ? t(`Версія ${own(file).version || pack.version}, ${mb(own(file).size)} МБ`, `Version ${own(file).version || pack.version}, ${mb(own(file).size)} MB`) : files[file]);
  const has = open && (note(o.file) || state === 'busy');
  $$('#os button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.os === os));
  $('#install').innerHTML = o.how.map(([t, p]) => `<li><b>${t}</b><span>${p}</span></li>`).join('');
  const link = (file) => (own(file) ? '#get' : `https://github.com/${REPO}/releases/latest/download/${file}`);
  $$('[data-download]').forEach((a) => {
    a.textContent = open ? t(`Завантажити ${o.name}`, `Download ${o.name}`) : t('Реліз 1 січня о 00:00', 'Out on 1 January, 00:00');
    a.href = has ? link(o.file) : '#get';
    a.dataset.file = has && own(o.file) ? o.file : '';
  });
  // both files are always offered here, whatever this device is; the chosen one is highlighted
  $$('[data-get]').forEach((a) => {
    const kind = a.dataset.get, g = GET[kind], here = open && (note(g.file) || state === 'busy');
    a.textContent = here ? t(`Завантажити ${g.name}`, `Download ${g.name}`) : !open ? t(`${g.short}: з 1 січня`, `${g.short}: from 1 January`) : state === 'wait' ? t('Перевіряю файли…', 'Checking the files…') : t(`${g.short}: ось-ось`, `${g.short}: any minute`);
    a.classList.toggle('main', !!here && kind === os);
    a.dataset.file = here && own(g.file) ? g.file : '';
    if (here) { a.href = link(g.file); a.removeAttribute('aria-disabled'); } else { a.removeAttribute('href'); a.setAttribute('aria-disabled', 'true'); }
  });
  $('#qr').hidden = !(open && (note(GET.phone.file) || state === 'busy'));
  if (busy) return; // the line under the buttons shows the download
  if (state === 'blind' && !pack) $('#file').innerHTML = `<a href="https://github.com/${REPO}/releases" target="_blank" rel="noopener">${t('Усі файли на GitHub', 'All files on GitHub')}</a>`;
  else $('#file').textContent = (open && note(o.file)) || '';
}
/* a file from the site: fetch the parts, open them with the released key, hand the result to the browser */
const raw = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
async function save(name) {
  if (busy) return;
  busy = true;
  const line = $('#file'), { size, parts } = pack.files[name], out = [];
  let got = 0;
  try {
    for (const part of parts) {
      const r = await fetch(`${FILES}dl/${part}`);
      if (!r.ok) throw new Error(r.status);
      const reader = r.body.getReader(), bits = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bits.push(value); got += value.length;
        line.textContent = t(`Завантажую: ${Math.min(99, Math.round(got / size * 100))}%. Не закривай сторінку.`, `Downloading: ${Math.min(99, Math.round(got / size * 100))}%. Keep this page open.`);
      }
      const all = await new Blob(bits).arrayBuffer();
      out.push(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, pack.key, all.slice(12)));
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(out, { type: name.endsWith('.apk') ? 'application/vnd.android.package-archive' : 'application/octet-stream' }));
    a.download = name; document.body.append(a); a.click(); a.remove();
    line.textContent = t('Готово, файл у завантаженнях.', 'Done, the file is in your downloads.');
  } catch (e) {
    console.warn('download failed:', e.message);
    line.textContent = t('Не вийшло завантажити. Натисни ще раз.', 'The download failed. Press again.');
  }
  busy = false;
}
addEventListener('click', (e) => {
  const a = e.target.closest?.('a[data-file]');
  if (!a?.dataset.file) return;
  e.preventDefault();
  tab('get');
  $('#file').scrollIntoView({ behavior: 'smooth', block: 'center' });
  save(a.dataset.file);
});
// the key appears on the site at the release moment; until then there is nothing that could open the files
async function unlock() {
  const get = async (name) => { const r = await fetch(`${FILES}dl/${name}?t=${Date.now()}`, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return r.json(); };
  try {
    const [list, key] = await Promise.all([get('index.json'), get('key.json')]);
    if (list.id !== key.id) throw new Error('old key');
    pack = { ...list, key: await crypto.subtle.importKey('raw', raw(key.k), 'AES-GCM', false, ['decrypt']) };
    offer();
  } catch { setTimeout(unlock, 15000); }
}
$$('[data-os]').forEach((b) => b.addEventListener('click', () => { os = b.dataset.os; offer(); }));
offer();
// before the release there is nothing to ask for; afterwards look again every minute until the files are there
function look() {
  fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store' }).then(async (r) => {
    if (r.status === 404) state = 'none';
    else if (!r.ok) state = 'busy';
    else {
      const d = await r.json();
      for (const f of d.assets) files[f.name] = t(`Версія ${d.tag_name.replace(/^v/, '')}, ${Math.round(f.size / 1e6)} МБ`, `Version ${d.tag_name.replace(/^v/, '')}, ${Math.round(f.size / 1e6)} MB`);
      state = 'ready';
    }
  }).catch(() => { state = 'blind'; }).finally(() => { offer(); if (state === 'none') setTimeout(look, 60000); });
}
function tick() {
  const left = Math.max(0, Math.ceil((LAUNCH - Date.now()) / 1000));
  $$('[data-countdown]').forEach((c) => {
    c.hidden = !left;
    c.querySelector('[data-d]').textContent = Math.floor(left / 86400);
    for (const [k, v] of [['h', left / 3600 % 24], ['m', left / 60 % 60], ['s', left % 60]]) c.querySelector(`[data-${k}]`).textContent = String(Math.floor(v)).padStart(2, '0');
  });
  if (left) setTimeout(tick, 1000 - Date.now() % 1000);
  else { offer(); look(); unlock(); }
}
tick();

/* the live app */
let frame, ready = false, want = 'home';
addEventListener('message', (e) => { if (e.source === frame?.contentWindow && e.data === 'skynet-ready') { ready = true; tell(); } });
const tell = () => frame.contentWindow.postMessage({ open: want }, '*');
function openApp(tab) {
  if (small.matches) return;
  want = tab;
  if (frame) { if (ready) tell(); return; }
  frame = document.createElement('iframe');
  frame.src = `${ROOT}app/demo.html${EN ? '?lang=en' : ''}`; frame.title = t('SkyNet, демо', 'SkyNet demo'); frame.allow = 'fullscreen';
  $('#stage').append(frame);
}
$('#run').onclick = () => openApp('home');
$$('[data-open]').forEach((a) => a.addEventListener('click', () => openApp(a.dataset.open)));

/* the 3D mascot replaces its picture once it has loaded; without WebGL the picture stays */
let pet;
if (!matchMedia('(prefers-reduced-motion:reduce)').matches && !navigator.connection?.saveData) addEventListener('load', () => setTimeout(async () => {
  try {
    const { createMascot } = await import(`${ROOT}mascot/mascot.js`), box = $('#pet'), img = box.firstElementChild;
    pet = createMascot(box, { state: 'wave', quality: 'low', maxFps: 30, pixelRatio: 1.5 });
    img.hidden = true; img.style.display = 'none';
    setTimeout(() => pet.play('idle'), 3500);
    const MOODS = ['love', 'happy', 'wink', 'laugh', 'surprised']; let n = 0;
    box.onclick = () => pet.emote(MOODS[n++ % MOODS.length], 2.5);
  } catch (e) { console.warn('mascot stays a picture:', e.message); }
}, 300));
