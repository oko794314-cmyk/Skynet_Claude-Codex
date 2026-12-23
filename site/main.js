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

/* the live app */
let frame, ready = false, want = 'home';
addEventListener('message', (e) => { if (e.source === frame?.contentWindow && e.data === 'skynet-ready') { ready = true; tell(); } });
const tell = () => frame.contentWindow.postMessage({ open: want }, '*');
function openApp(tab) {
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
if (!matchMedia('(prefers-reduced-motion:reduce)').matches) (async () => {
  try {
    const { createMascot } = await import('./mascot/mascot.js'), box = $('#pet'), img = box.firstElementChild;
    pet = createMascot(box, { state: 'wave', quality: 'low', maxFps: 30, pixelRatio: 1.5 });
    img.hidden = true; img.style.display = 'none';
    setTimeout(() => pet.play('idle'), 3500);
    const MOODS = ['love', 'happy', 'wink', 'laugh', 'surprised']; let n = 0;
    box.onclick = () => pet.emote(MOODS[n++ % MOODS.length], 2.5);
  } catch (e) { console.warn('Маскот лишився картинкою:', e.message); }
})();
