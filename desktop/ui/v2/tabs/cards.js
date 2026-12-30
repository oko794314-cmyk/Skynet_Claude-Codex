// Cards inside an answer: things that are better seen than read. The agent sends the data, the look is here,
// so a chat written on the phone looks the same on the computer.
import { esc, icon } from '../core/lib.js';
import { btn } from '../core/page.js';
import { picture } from './pictures.js';

const facts = (x) => `<div class="of-facts">${x.facts.map((f) => `<span>${esc(f)}</span>`).join('')}</div>`;
const pic = (x) => (/^https:\/\//.test(x.pic) ? `<img class="of-pic" src="${esc(x.pic)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '');
const go = (x, i) => `data-c="link" data-i="${i}" aria-label="Відкрити: ${esc(x.name)}"`;
const sum = (t) => { const d = String(t).replace(/(\d)[\s\u00a0.,'](?=\d{3}(\D|$))/g, '$1'), n = parseFloat(d.replace(',', '.').match(/\d+(\.\d+)?/)?.[0]); return { n, unit: d.replace(/[\d.,\s\u00a0]+/g, '').toLowerCase() }; };
/** Where the best price stands among those on the card. Only when there are enough of them, all in one currency. */
function scale(items) {
  const all = items.map((x) => sum(x.price)), me = all[0]; if (all.length < 3 || all.some((x) => !(x.n > 0) || x.unit !== me.unit)) return '';
  const nums = all.map((x) => x.n), mean = nums.reduce((a, b) => a + b, 0) / nums.length, lo = Math.min(...nums) * .94, hi = Math.max(...nums) * 1.06, at = (v) => Math.round((v - lo) / (hi - lo) * 100);
  const unit = String(items[0].price).replace(/[\d.,\s\u00a0]+/g, ' ').trim(), nice = (v) => `${Math.round(v).toLocaleString('uk')} ${unit}`, off = Math.round(mean - me.n);
  return `<div class="of-scale"><i style="left:${at(mean)}%"></i><b style="left:${at(me.n)}%"></b></div><div class="of-mean"><span class="${off > 0 ? 'good' : ''}">${off ? `на ${nice(Math.abs(off))} ${off > 0 ? 'дешевше' : 'дорожче'}` : 'середня ціна'}</span><span>середня з показаних ${nice(mean)}</span></div>`;
}
function offers(c) {
  const [best, ...rest] = c.items, price = scale(c.items);
  return `<section class="offers">${c.title ? `<h3>${esc(c.title)}</h3>` : ''}
    <article class="of-best">${pic(best)}<small class="of-tag">${/дешевше/.test(price) || !price ? 'Найвигідніше' : 'Раджу цю'}</small><div><header><strong>${esc(best.price || best.name)}</strong><small>${esc(best.site)}</small></header>${best.price ? `<b>${esc(best.name)}</b>` : ''}${facts(best)}${price}
      ${c.why ? `<p>${esc(c.why)}</p>` : ''}<footer><button type="button" class="btn main" ${go(best, 0)}>Відкрити</button><button type="button" class="btn" data-c="more" data-i="0">Написати</button></footer></div></article>
    ${rest.map((x, i) => `<button type="button" class="of-row" ${go(x, i + 1)}>${pic(x) || `<i class="of-pic">${icon('globe', 20)}</i>`}<span><strong>${esc(x.price || x.name)}</strong>${x.price ? `<b>${esc(x.name)}</b>` : ''}<small>${esc(x.note || x.facts.slice(0, 3).join(', '))}</small></span>${icon('chevron-right', 20)}</button>`).join('')}</section>`;
}
/** The site the agent is on right now, as it looks. */
export const view = (v) => `<section class="look"><header>${icon('globe', 20)}<span><b>Дивлюсь сайт</b><small>${v.n > 1 ? `уже ${v.n}-й` : 'перший'}</small></span></header><div class="pages${v.n > 1 ? ' many' : ''}"><i></i><i></i><figure><figcaption>${icon('lock', 13)}${esc(v.host)}</figcaption><img src="data:image/jpeg;base64,${v.jpeg}" alt="Сторінка ${esc(v.host)}"></figure></div></section>`;
/** Links the agent has opened itself: what the page is, with its own picture. */
const links = (c) => `<section class="lks">${c.title ? `<h3>${esc(c.title)}</h3>` : ''}${c.items.map((x, i) => `<button type="button" class="lk" data-c="link" data-i="${i}" title="${esc(x.url)}" aria-label="Відкрити: ${esc(x.title)}"><i class="lk-pic">${x.file ? `<img data-pic="${esc(x.file)}" alt="">` : icon('globe', 20)}</i><span><small>${esc(x.site)}</small><b>${esc(x.title)}</b>${x.note ? `<em>${esc(x.note)}</em>` : ''}</span>${icon('arrow-up-right', 18)}</button>`).join('')}</section>`;
const KIND = { xlsx: ['file-spreadsheet', 'Таблиця'], docx: ['file-text', 'Документ'], pptx: ['presentation', 'Презентація'] };
const made = (c) => { const [ic, what] = KIND[c.name.split('.').pop().toLowerCase()] || ['file', 'Файл']; return `<section class="sfile"><i>${icon(ic, 24)}</i><span><b>${esc(c.name)}</b><small>${what} · ${c.size > 1e6 ? `${(c.size / 1e6).toFixed(1)} МБ` : `${Math.max(1, Math.round(c.size / 1e3))} КБ`}</small></span>${btn('Відкрити', 'arrow-up-right', 'data-c="open-file"')}</section>`; };
const LOOK = { offers, links, picture, file: made };
export const card = (c) => ((c.kind === 'offers' || c.kind === 'links') && !c.items?.length ? '' : LOOK[c.kind]?.(c) || '');
/** What the model remembers of a card in the next turns. */
export const told = (c) => (c.kind === 'picture' ? `\n[Показана картинка${c.title ? ` «${c.title}»` : ''}${c.marks?.length ? `, мітки: ${c.marks.map((m, i) => `${i + 1}. ${m.note}`).join('; ')}` : ''}]`
  : c.kind === 'file' ? `\n[Зроблено файл: ${c.path}]` : c.kind === 'links' ? `\n[Показані посилання: ${c.items.map((x, i) => `${i + 1}. ${x.title}, ${x.url}`).join('; ')}]` : c.items ? `\n[Показана картка «${c.title}»: ${c.items.map((x, i) => `${i + 1}. ${x.name}, ${x.price}, ${x.facts.join(', ')}, ${x.url}`).join('; ')}]` : '');

/* ---------- questions with a face of their own ---------- */
const face = (name) => `<i class="who">${esc(name.replace(/[^\p{L}\d ]/gu, '').split(' ').filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase() || '?')}</i>`;
const GATE = '<svg class="gate-art" viewBox="0 0 380 150" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="ga" x2="0" y2="1"><stop stop-color="#3b2519"/><stop offset="1" stop-color="#8a4f2b"/></linearGradient><pattern id="gs" width="52" height="20" patternUnits="userSpaceOnUse"><rect width="26" height="20" fill="#fff4e4"/><rect x="26" width="26" height="20" fill="#e5654c"/></pattern></defs><rect width="380" height="150" fill="url(#ga)"/><circle cx="268" cy="100" r="34" fill="#f8c79f"/><path d="M0 118q70-26 160-6t220 0v38H0z" fill="#2a1c15"/><g class="arm"><rect x="78" y="96" width="250" height="13" rx="5" fill="url(#gs)"/></g><rect x="62" y="84" width="34" height="62" rx="11" fill="#2b2724" stroke="#4d443c"/><circle cx="79" cy="102" r="8" fill="#f0b486"/><circle cx="79" cy="126" r="6" fill="#a9cf9a"/></svg>';
const slide = (text) => `<div class="slide"><span>${text}</span><input type="range" min="0" max="100" value="0" data-pay aria-label="${text}"></div>`;
const ASK = {
  call: (a) => `<div class="allow box ringing">${/шлагбаум|ворота|гараж|barrier|gate/i.test(a.args.name) ? GATE : ''}<header>${face(a.args.name)}<span><b>${esc(a.args.name)}</b>${a.args.number !== a.args.name ? `<small>${esc(a.args.number)}</small>` : ''}</span></header>${a.wait
    ? `<div class="going" style="--w:${a.wait}ms"><i></i><span>Зараз подзвоню</span></div><div class="chips-row">${btn('Скасувати', 'x', 'data-c="no"')}${btn('Дзвонити', 'phone', 'data-c="yes"', true)}</div>`
    : `${slide('Проведи, щоб подзвонити')}<div class="chips-row">${btn('Скасувати', 'x', 'data-c="no"')}</div>`}</div>${a.args.like?.length ? `<div class="like"><small>Ще схожі</small>${a.args.like.map((n) => `<button type="button" class="chip" data-c="other" data-name="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}`,
  message: (a) => `<div class="allow box writing" data-way="${a.args.way}"><header>${face(a.args.name)}<span><b>${esc(a.args.name)}</b></span></header>${a.args.ways?.length > 1 ? `<div class="seg ways"><button type="button" data-c="way" data-way="telegram" aria-pressed="${a.args.way !== 'sms'}">${icon('send', 16)}Telegram</button><button type="button" data-c="way" data-way="sms" aria-pressed="${a.args.way === 'sms'}">${icon('message-square', 16)}SMS</button></div>` : ''}<textarea rows="2" data-edit aria-label="Текст повідомлення">${esc(a.args.text)}</textarea>
    <div class="chips-row"><button type="button" class="chip" data-c="redo" data-how="коротше">${icon('scissors', 15)}Коротше</button><button type="button" class="chip" data-c="redo" data-how="тепліше, привітніше">${icon('heart', 15)}Тепліше</button><button type="button" class="chip" data-c="no">${icon('x', 15)}Ні</button></div>${btn('Надіслати', 'send', 'data-c="yes"', true)}<small>Відкрию чат із цим текстом, там лишиться один дотик</small></div>`,
  hand: (a) => `<div class="allow box"><b>${esc(a.label)}</b><p>${esc(a.args.site)} відкриється тут, у Скайнеті. Коли закінчиш, натисни «Готово».</p><div class="chips-row">${btn('Відкрити сайт', 'globe', 'data-c="yes"', true)}${btn('Не треба', 'x', 'data-c="no"')}</div></div>`,
};
export const question = (a) => ASK[a.tool]?.(a) || '';
