const $ = (q) => document.querySelector(q), $$ = (q) => [...document.querySelectorAll(q)];
const press = (list, b) => list.forEach((x) => x.setAttribute('aria-pressed', x === b));
const bg = (el, name) => { el.style.backgroundImage = `url(app/scenes/${name}.svg)`; };
$$('[data-bg]:not([data-bg=dyuny])').forEach((el) => bg(el, el.dataset.bg));

/* background: the whole page and the app window change together */
const SCENES = { hory: 'Гори', lis: 'Ліс', more: 'Море', siayvo: 'Сяйво', misto: 'Місто', nich: 'Ніч', dyuny: 'Дюни', snih: 'Сніг' };
let scene = 'hory';
const paint = () => { const i = document.createElement('i'); bg(i, scene); $('#sky').append(i); while ($('#sky').children.length > 2) $('#sky').firstChild.remove(); };
paint();
$('#scenes').innerHTML = Object.entries(SCENES).map(([k, n]) => `<button type="button" data-k="${k}" aria-pressed="${k === scene}" style="background-image:url(app/scenes/${k}.svg)" aria-label="${n}" title="${n}"></button>`).join('');
$('#scenes').onclick = async (e) => {
  const b = e.target.closest('button'); if (!b || b.dataset.k === scene) return;
  scene = b.dataset.k; press($$('#scenes button'), b);
  const next = new Image(); next.src = `img/home-${scene}.webp`;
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
$('#phrases').onclick = (e) => {
  const b = e.target.closest('button'), all = $$('#phrases button'); if (!b) return;
  press(all, b);
  $('#steps').innerHTML = STEPS[all.indexOf(b)].map(([t, s, wait], i) => `<li style="--i:${i}" ${wait ? 'class="wait"' : ''}><b>${t}</b><span>${s}</span></li>`).join('');
};

/* permissions you can try */
const RULES = [
  ['Читати файли', 2, ['Файли не відкриваю.', 'Хочу прочитати «лекція.pdf». Можна?', 'Прочитав «лекція.pdf», ось головне.']],
  ['Писати чернетки', 2, ['Чернеток не пишу.', 'Скласти відповідь Олегу?', 'Чернетка для Олега готова.']],
  ['Надсилати', 1, ['Нічого не надсилаю, навіть якщо попросиш.', 'Лист для Олега готовий. Надіслати?']],
  ['Видаляти', 0, ['Нічого не видаляю.', 'Видалити 3 старі файли? Покажу які.']],
];
$('#rules').innerHTML = RULES.map(([n, v, a], r) => `<div class="rule"><span>${n}</span><div class="seg" role="group" aria-label="${n}">${['Ні', 'Питай', 'Сам'].slice(0, a.length).map((t, i) => `<button type="button" data-r="${r}" data-i="${i}" aria-pressed="${i === v}">${t}</button>`).join('')}</div></div>`).join('');
$('#reply').textContent = RULES[2][2][1];
$('#rules').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; press([...b.parentNode.children], b); $('#reply').textContent = RULES[b.dataset.r][2][b.dataset.i]; };

/* the advert: put a file into site/video and name it here; phones get the upright one */
const VIDEO = { wide: '', tall: '' };
const small = matchMedia('(max-width:640px)');
function screen() {
  const tall = small.matches, file = VIDEO[tall ? 'tall' : 'wide'] || VIDEO.wide || VIDEO.tall;
  const poster = tall ? 'img/phone-home.webp' : 'img/music.webp';
  $('#screen').innerHTML = file
    ? `<video controls playsinline preload="none" poster="${poster}" src="${file}"></video>`
    : `<img loading="lazy" src="app/scenes/${tall ? 'siayvo' : 'nich'}.svg" alt=""><p><b>▶</b>Ролик скоро буде тут</p>`;
}
screen();
small.addEventListener('change', screen);
$$('.tile').forEach((a) => a.addEventListener('click', (e) => { if (small.matches) e.preventDefault(); })); // no live demo on a phone

/* download: the public repository holds only the installers */
const REPO = 'oko794314-cmyk/skynet-releases';
const GET = {
  pc: { file: 'Skynet-Setup.exe', name: 'для Windows', how: [['Запусти файл', 'Windows може не впізнати новий додаток: «Докладніше», потім «Виконати однаково».'], ['Створи акаунт', 'Пошта й пароль, більше нічого.'], ['Встав ключ моделі', '<a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Безкоштовний від Google</a> підійде.']] },
  phone: { file: 'Skynet.apk', name: 'для Android', how: [['Відкрий файл', 'Телефон спитає, чи можна ставити додатки з браузера. Дозволь один раз.'], ['Увійди у свій акаунт', 'Той самий, що й на комп’ютері.'], ['Скажи, що зробити', 'Або пиши своєму комп’ютеру з вкладки «ПК».']] },
};
// what the latest release holds: nothing to set by hand, the buttons wake up when the files are uploaded
let files = {}, state = 'wait'; // wait | ready | none (no release yet) | busy (GitHub limits us) | blind (no answer)
let os = /Android/.test(navigator.userAgent) ? 'phone' : 'pc';
function offer() {
  const o = GET[os], has = files[o.file] || state === 'busy';
  $$('#os button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.os === os));
  $('#install').innerHTML = o.how.map(([t, p]) => `<li><b>${t}</b><span>${p}</span></li>`).join('');
  const link = (file) => `https://github.com/${REPO}/releases/latest/download/${file}`;
  $$('[data-download]').forEach((a) => {
    a.textContent = `Завантажити ${o.name}`;
    a.href = has ? link(o.file) : '#get';
  });
  // both files are always offered here, whatever this device is; the chosen one is highlighted
  $$('[data-get]').forEach((a) => {
    const kind = a.dataset.get, g = GET[kind], here = files[g.file] || state === 'busy';
    a.textContent = here ? `Завантажити ${g.name}` : state === 'wait' ? 'Перевіряю файли…' : `${g.name.replace('для ', '')}: у день релізу`;
    a.classList.toggle('main', !!here && kind === os);
    if (here) { a.href = link(g.file); a.removeAttribute('aria-disabled'); } else { a.removeAttribute('href'); a.setAttribute('aria-disabled', 'true'); }
  });
  $('#qr').hidden = !(files[GET.phone.file] || state === 'busy');
  if (state === 'blind') $('#file').innerHTML = `<a href="https://github.com/${REPO}/releases" target="_blank" rel="noopener">Усі файли на GitHub</a>`;
  else $('#file').textContent = files[o.file] || '';
}
$$('[data-os]').forEach((b) => b.addEventListener('click', () => { os = b.dataset.os; offer(); }));
offer();
fetch(`https://api.github.com/repos/${REPO}/releases/latest`).then(async (r) => {
  if (r.status === 404) state = 'none';
  else if (!r.ok) state = 'busy';
  else {
    const d = await r.json();
    for (const f of d.assets) files[f.name] = `Версія ${d.tag_name.replace(/^v/, '')}, ${Math.round(f.size / 1e6)} МБ`;
    state = 'ready';
  }
}).catch(() => { state = 'blind'; }).finally(offer);

/* the live app */
let frame, ready = false, want = 'home';
addEventListener('message', (e) => { if (e.source === frame?.contentWindow && e.data === 'skynet-ready') { ready = true; tell(); } });
const tell = () => frame.contentWindow.postMessage({ open: want }, '*');
function openApp(tab) {
  if (small.matches) return;
  want = tab;
  if (frame) { if (ready) tell(); return; }
  frame = document.createElement('iframe');
  frame.src = 'app/demo.html'; frame.title = 'SkyNet, демо'; frame.allow = 'fullscreen';
  $('#stage').append(frame);
}
$('#run').onclick = () => openApp('home');
$$('[data-open]').forEach((a) => a.addEventListener('click', () => openApp(a.dataset.open)));

/* the 3D mascot replaces its picture once it has loaded; without WebGL the picture stays */
let pet;
if (!matchMedia('(prefers-reduced-motion:reduce)').matches && !navigator.connection?.saveData) addEventListener('load', () => setTimeout(async () => {
  try {
    const { createMascot } = await import('./mascot/mascot.js'), box = $('#pet'), img = box.firstElementChild;
    pet = createMascot(box, { state: 'wave', quality: 'low', maxFps: 30, pixelRatio: 1.5 });
    img.hidden = true; img.style.display = 'none';
    setTimeout(() => pet.play('idle'), 3500);
    const MOODS = ['love', 'happy', 'wink', 'laugh', 'surprised']; let n = 0;
    box.onclick = () => pet.emote(MOODS[n++ % MOODS.length], 2.5);
  } catch (e) { console.warn('Маскот лишився картинкою:', e.message); }
}, 300));
