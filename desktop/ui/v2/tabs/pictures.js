// Pictures of the chat: the person's photos and what the agent shows, with marks «натисни сюди» over them.
// A message keeps only the name of a picture; the picture itself lies on the computer (or in the phone).
import { esc, icon, calm, shrinkImage } from '../core/lib.js';
import { host, apiBlob, upload } from '../core/host.js';

const have = new Map(); // name -> promise of an address for <img>
export const source = (name) => {
  if (/^(data:image\/|blob:)/.test(name)) return Promise.resolve(name);
  if (!have.has(name)) { const p = apiBlob(`/attachments/picture?name=${encodeURIComponent(name)}`); have.set(name, p); p.catch(() => have.delete(name)); }
  return have.get(name);
};
const IMAGE = /\.(jpe?g|png|webp|gif|bmp)$/i;
/** Takes the files of a message to where the model can reach them: {files: what the chat remembers, paths}. */
export async function take(list, failed) {
  const files = [], paths = [];
  for (const f of list) {
    const photo = f.type.startsWith('image/') || IMAGE.test(f.name), meta = { name: f.name, size: f.size };
    try {
      if (host.real) {
        const r = await upload(f);
        paths.push(r.path);
        if (photo && (host.phone || IMAGE.test(r.name || ''))) meta.pic = host.phone ? r.path : r.name;
      } else if (photo) meta.pic = await shrinkImage(f, 900); // a browser without the app: only to look at
    } catch (e) { if (host.real) { failed(e.message); continue; } }
    files.push(meta);
  }
  return { files, paths };
}
const size = (n) => n > 1e6 ? `${(n / 1e6).toFixed(1)} МБ` : `${Math.max(1, Math.round(n / 1e3))} КБ`;
const chip = (f) => `<div class="att">${icon(f.pic ? 'image' : 'file-text', 20)}<span><b>${esc(f.name)}</b><small>${size(f.size)}</small></span></div>`;
export function attached(files = []) {
  const pics = files.filter((f) => f.pic), rest = files.filter((f) => !f.pic);
  return `${pics.length ? `<div class="sent n${Math.min(pics.length, 3)}">${pics.map((f) => `<button type="button" class="sent-pic" data-c="zoom" data-name="${esc(f.name)}" data-size="${f.size}" aria-label="Відкрити ${esc(f.name)}"><img data-pic="${esc(f.pic)}" alt="${esc(f.name)}"></button>`).join('')}</div>` : ''}${rest.map(chip).join('')}`;
}
/** Fills the pictures just drawn. One that is no longer here (another device, a deleted file) says so quietly. */
export function fill(root) {
  root.querySelectorAll('img[data-pic]').forEach((img) => {
    const name = img.dataset.pic; img.removeAttribute('data-pic');
    source(name).then((url) => { img.src = url; }, () => {
      const b = img.closest('.sent-pic'), stage = img.closest('.sp-in'), row = img.closest('.lk-pic');
      if (b) b.outerHTML = chip({ name: b.dataset.name, size: +b.dataset.size, pic: 1 });
      else if (row) row.innerHTML = icon('globe', 20);
      else if (stage) stage.outerHTML = `<p class="sp-gone">${icon('image', 18)}Картинка лежить на іншому пристрої</p>`;
    });
  });
}

/* ---------- a picture with marks ---------- */
const pct = (v) => `${(v * 100).toFixed(2)}%`;
const hand = '<svg class="tap" viewBox="0 0 32 32" aria-hidden="true"><circle cx="9" cy="8" r="6"/><path d="M9 7l5.2 17.6 3.2-6.7 6.9-2.6z"/></svg>';
/** The nearest free side for the words, so that they never lie on the button itself. */
const side = (m) => (m.y + m.h < .82 ? 'below' : m.y > .16 ? 'above' : 'inside') + (m.x + m.w / 2 > .62 ? ' left' : m.x + m.w / 2 < .38 ? ' right' : '');
export const stage = (c, on = 0) => `<div class="sp-in" style="--ar:${c.w}/${c.h};--r:${(c.w / c.h).toFixed(3)}"><img data-pic="${esc(c.file)}" width="${c.w}" height="${c.h}" alt="${esc(c.title || 'Картинка')}">${(c.marks || []).map((m, i) => `<button type="button" class="sp-mark ${side(m)}" data-c="mark" data-i="${i}" aria-pressed="${i === on}" aria-label="${i + 1}. ${esc(m.note)}" style="left:${pct(m.x)};top:${pct(m.y)};width:${pct(m.w)};height:${pct(m.h)}"><b>${i + 1}</b>${m.note && c.marks.length === 1 ? `<span>${esc(m.note)}</span>` : ''}</button>`).join('')}${c.marks?.length ? `<i class="sp-hand" style="${at(c.marks[on])}">${hand}</i>` : ''}</div>`;
function at(m) { return `left:${pct(m.x + m.w / 2)};top:${pct(m.y + m.h / 2)}`; }
/** Goes to one step: the hand moves there and taps. `root` holds a stage and, beside it, the list of steps. */
export function step(root, c, i) {
  root.querySelectorAll('[data-c=mark]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.i === i));
  const h = root.querySelector('.sp-hand'); if (!h) return;
  h.style.cssText = at(c.marks[i]);
  if (!calm()) h.firstElementChild.animate([{ scale: 1 }, { scale: .8, offset: .75 }, { scale: 1 }], { duration: 700, easing: 'ease-out' });
}
const SAID = { screen: ['monitor', 'Твій екран зараз'], photo: ['image', 'Твоє фото'], file: ['image', 'З комп’ютера'], link: ['globe', ''] };
export function picture(c) {
  const [ic, from] = SAID[c.from] || SAID.photo, many = c.marks?.length > 1;
  return `<section class="sp"><header>${icon(ic, 17)}<b>${esc(c.title || from || c.site)}</b>${c.url ? `<button type="button" data-c="pic-url">${esc(c.site)}</button>` : ''}<button type="button" class="round" data-c="big" aria-label="Збільшити">${icon('maximize', 17)}</button></header>
    ${stage(c)}${many ? `<ol class="taps">${c.marks.map((m, i) => `<li><button type="button" data-c="mark" data-i="${i}" aria-pressed="${!i}"><b>${i + 1}</b><span>${esc(m.note || 'Сюди')}</span></button></li>`).join('')}</ol>` : ''}</section>`;
}

/* ---------- the whole screen ---------- */
export function zoom(from, c) {
  const d = document.createElement('dialog');
  d.className = c ? 'pi-zoom marked' : 'pi-zoom';
  d.innerHTML = c ? stage(c, Math.max(0, [...from.querySelectorAll('.sp-mark')].findIndex((b) => b.getAttribute('aria-pressed') === 'true'))) : `<img src="${from.src}" alt="${esc(from.alt)}">`;
  document.body.append(d); fill(d); d.showModal();
  const big = d.firstElementChild;
  if (!calm()) { const go = () => { const a = from.getBoundingClientRect(), b = big.getBoundingClientRect(); if (b.width) big.animate([{ transform: `translate(${a.left + a.width / 2 - b.left - b.width / 2}px,${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${a.width / b.width})` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,1.1,.35,1)' }); }; c ? go() : big.decode().then(go, () => {}); }
  const shut = () => { d.classList.add('out'); setTimeout(() => d.remove(), calm() ? 0 : 180); };
  d.onclick = (e) => { const m = e.target.closest('.sp-mark'); if (m) step(d, c, +m.dataset.i); else shut(); };
  d.oncancel = (e) => { e.preventDefault(); shut(); };
}
