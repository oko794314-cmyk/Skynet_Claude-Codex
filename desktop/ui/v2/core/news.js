// «Новини»: a list the app takes from a public file, so new ones appear without an update.
// The file is news.json in the releases repository; the copy shipped with the app is shown when it cannot be read.
import { emit, store, esc, icon, sheet } from './lib.js';
import { ICONS } from './icons.js';
import { inEnglish } from './i18n.js';

const URL_NEWS = 'https://raw.githubusercontent.com/oko794314-cmyk/skynet-releases/main/news.json';
const https = (u) => (/^https:\/\/[^\s"'<>`\\]+$/.test(u || '') ? u : '');
const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

/** Only what the window can show safely; anything else in the file is left out. */
export const clean = (list, english = inEnglish()) => (Array.isArray(list) ? list : []).slice(0, 20).map((x) => (english && x?.en ? { ...x, ...x.en } : x)).map((x) => ({
  id: text(x?.id, 60), date: /^\d{4}-\d{2}-\d{2}$/.test(x?.date) ? x.date : '', tag: text(x?.tag, 20), title: text(x?.title, 90), text: text(x?.text, 2000),
  icon: Object.hasOwn(ICONS, x?.icon) ? x.icon : 'sparkles', image: https(x?.image), link: https(x?.link),
})).filter((x) => x.id && x.title);

export const news = { list: [], get unread() { return !!this.list.length && store.get('news-seen', '') !== this.list[0].id; } };

let asked = 0;
export async function loadNews() {
  if (Date.now() - asked < 3600e3 && news.list.length) return news.list;
  asked = Date.now();
  const read = async (url) => { const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(); return clean(await r.json()); };
  let list = [];
  try { list = await read(URL_NEWS); } catch { /* not published yet, or no internet */ }
  if (!list.length) { try { list = await read(new URL('../news.json', import.meta.url)); } catch { /* shows nothing */ } }
  news.list = list;
  emit('news');
  return list;
}

const when = (d) => (d ? new Date(`${d}T12:00`).toLocaleDateString('uk', { day: 'numeric', month: 'long' }) : '');
const sign = (n) => `<i class="nw-ic">${icon(n.icon, 20)}</i>`;

function open(n) {
  sheet(n.title, (b) => {
    b.innerHTML = `<div class="nw-full"><small>${n.tag ? `<em>${esc(n.tag)}</em>` : ''}${esc(when(n.date))}</small>${n.image ? `<img src="${esc(n.image)}" alt="">` : ''}<p>${esc(n.text)}</p>${n.link ? `<a class="btn main" href="${esc(n.link)}" target="_blank" rel="noopener">${icon('globe', 16)}<span>Докладніше</span></a>` : ''}</div>`;
  });
}

const FEW = 3;
/** Draws the list into the box and counts it as seen. What the person has not seen before keeps its dot this once. */
export function showNews(box) {
  const seen = store.get('news-seen', '');
  let all = false;
  const draw = () => {
    if (!box.isConnected) return;
    const at = news.list.findIndex((n) => n.id === seen), fresh = at < 0 ? news.list.length : at;
    box.hidden = !news.list.length;
    box.innerHTML = `<h3>Що нового в Skynet</h3><div class="nw">${news.list.slice(0, all ? 20 : FEW).map((n, i) => `<button type="button" class="nw-row" data-news="${i}" style="--i:${i}">${sign(n)}<span><small>${n.tag ? `<em>${esc(n.tag)}</em>` : ''}${esc(when(n.date))}${i < fresh ? '<u title="Нове для тебе"></u>' : ''}</small><b>${esc(n.title)}</b><p>${esc(n.text)}</p></span></button>`).join('')}</div>${!all && news.list.length > FEW ? `<button type="button" class="btn" data-all>Усі новини: ${news.list.length}</button>` : ''}`;
    if (news.unread) { store.set('news-seen', news.list[0].id); emit('news'); }
  };
  box.onclick = (e) => {
    const c = e.target.closest('[data-news]');
    if (c) { e.stopPropagation(); open(news.list[+c.dataset.news]); }
    if (e.target.closest('[data-all]')) { e.stopPropagation(); all = true; draw(); }
  };
  draw();
  loadNews().then(draw);
}
