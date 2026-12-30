// The words of an answer: tables, lists, links and code, drawn from what the model writes (Markdown).
// Everything is escaped first; a picture inside the text stays a link, so an answer cannot load anything by itself.
import { esc, icon, toast } from '../core/lib.js';
import { host, api } from '../core/host.js';
import { openUrl } from '../core/actions.js';

const link = (url, text) => `<a href="${url}" data-c="url" title="${url}">${text}</a>`;
/** Inside one line. The text comes escaped; code and links are set aside first, so that nothing is marked up inside them. */
function inline(raw) {
  const kept = [], keep = (h) => `\u0000${kept.push(h) - 1}\u0000`;
  let t = esc(raw.replaceAll('\u0000', ''))
    .replace(/`([^`]+)`/g, (_, c) => keep(`<code>${c}</code>`))
    .replace(/!?\[([^\]]+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)(?:\s+&quot;[^)]*&quot;)?\)/g, (_, text, url) => keep(link(url, text)))
    .replace(/https?:\/\/[^\s<]+/g, (url) => {
      let tail = url.match(/(?:&(?:quot|#39|gt|lt);|[.,;:!?])+$/)?.[0] || '', u = tail ? url.slice(0, -tail.length) : url;
      while (u.endsWith(')') && u.split(')').length > u.split('(').length) { u = u.slice(0, -1); tail = `)${tail}`; }
      const name = u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
      return keep(link(u, name.length > 42 ? `${name.slice(0, 40).replace(/&[^;]*$/, '')}…` : name)) + tail;
    })
    .replace(/\*\*(?=\S)(.+?)\*\*/g, '<b>$1</b>').replace(/~~(?=\S)(.+?)~~/g, '<s>$1</s>')
    .replace(/(^|[\s(«])\*(?=[^\s*])([^*]+?)\*(?=[\s).,;:!?»]|$)/g, '$1<i>$2</i>');
  for (let i = 0; i < 3 && t.includes('\u0000'); i++) t = t.replace(/\u0000(\d+)\u0000/g, (_, n) => kept[n]);
  return t;
}

const cells = (row) => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, ' '));
const RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/, ITEM = /^(\s*)([-*•]|\d{1,3}[.)])\s+(.*)$/;
const plain = (t) => t.replace(/!?\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*`]+/g, '');
const number = (t) => { const m = plain(t).replace(/[\s\u00a0\u202f]/g, '').match(/^[^\d-]{0,3}(-?\d+(?:[.,]\d+)*)[^\d]{0,8}$/); return m ? parseFloat(m[1].replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.')) : NaN; };

function table(head, rows, title) {
  const n = head.length, all = rows.map((r) => Array.from({ length: n }, (_, i) => r[i] ?? ''));
  const nums = head.map((_, i) => i > 0 && all.some((r) => r[i]) && all.every((r) => !r[i] || /^[-–—]$/.test(r[i]) || !Number.isNaN(number(r[i]))));
  return `<figure class="tbl" data-title="${esc(title)}"><div class="tbl-in"><table><thead><tr>${head.map((h, i) => `<th${nums[i] ? ' class="num"' : ''}><button type="button" data-c="sort" data-i="${i}">${inline(h)}${icon('chevron-down', 13, 2.4)}</button></th>`).join('')}</tr></thead><tbody>${all.map((r) => `<tr>${r.map((c, i) => `<td${nums[i] ? ' class="num"' : ''}>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <figcaption><button type="button" data-c="tcopy">${icon('copy', 15)}Копіювати</button>${host.phone ? '' : `<button type="button" data-c="excel">${icon('file-spreadsheet', 15)}В Excel</button>`}</figcaption></figure>`;
}
function list(lines) {
  let out = ''; const open = [];
  for (const l of lines) {
    const [, pad, mark, text] = l.match(ITEM), deep = pad.replace(/\t/g, '  ').length, tag = /\d/.test(mark) ? 'ol' : 'ul';
    while (open.length && deep < open.at(-1).deep) out += `</li></${open.pop().tag}>`;
    if (!open.length || deep > open.at(-1).deep + 1) { open.push({ deep, tag }); out += `<${tag}${tag === 'ol' && parseInt(mark) !== 1 ? ` start="${parseInt(mark)}"` : ''}><li>`; } else out += '</li><li>';
    out += inline(text);
  }
  while (open.length) out += `</li></${open.pop().tag}>`;
  return out;
}

/** The answer as a list of blocks, so that while it is being written only the last one is drawn again. */
export function blocks(text) {
  const lines = String(text).replace(/\r/g, '').split('\n'), out = [];
  let title = '';
  for (let i = 0; i < lines.length;) {
    const l = lines[i], fence = l.match(/^\s*```\s*([\w+#.-]*)/);
    if (!l.trim()) { i++; continue; }
    if (fence) {
      const code = []; i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
      i++;
      out.push(`<figure class="code"><figcaption><span>${esc(fence[1] || 'код')}</span><button type="button" data-c="ccopy">${icon('copy', 15)}Копіювати</button></figcaption><pre><code>${esc(code.join('\n'))}</code></pre></figure>`);
    } else if (l.includes('|') && RULE.test(lines[i + 1] || '') && lines[i + 1].includes('-') && cells(l).length === cells(lines[i + 1]).length) {
      const head = cells(l), rows = []; i += 2;
      while (i < lines.length && lines[i].includes('|')) rows.push(cells(lines[i++]));
      out.push(table(head, rows, title));
    } else if (/^\s*#{1,6}\s+/.test(l)) { title = plain(l.replace(/^\s*#+\s+/, '')); out.push(`<h4>${inline(l.replace(/^\s*#+\s+/, '').replace(/\s+#+$/, ''))}</h4>`); i++; }
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push('<hr>'); i++; }
    else if (ITEM.test(l)) {
      const items = [];
      while (i < lines.length && lines[i].trim()) { if (ITEM.test(lines[i])) items.push(lines[i]); else if (/^\s/.test(lines[i])) items[items.length - 1] += ` ${lines[i].trim()}`; else break; i++; if (!lines[i]?.trim() && ITEM.test(lines[i + 1] || '')) i++; }
      out.push(list(items));
    } else if (/^\s*>/.test(l)) {
      const q = []; while (i < lines.length && /^\s*>/.test(lines[i])) q.push(inline(lines[i++].replace(/^\s*>\s?/, '')));
      out.push(`<blockquote>${q.join('<br>')}</blockquote>`);
    } else {
      const p = [l]; i++;
      while (i < lines.length && lines[i].trim() && !/^\s*(```|#{1,6}\s|>)/.test(lines[i]) && !ITEM.test(lines[i]) && !(lines[i].includes('|') && RULE.test(lines[i + 1] || ''))) p.push(lines[i++]);
      if (plain(l).length < 70) title = plain(l).replace(/[:.]\s*$/, '');
      out.push(`<p>${p.map(inline).join('<br>')}</p>`);
    }
  }
  return out;
}
const drawn = new WeakMap();
export function write(el, text) {
  const next = blocks(text), was = drawn.get(el) || [];
  next.forEach((h, i) => {
    if (was[i] === h) return;
    const t = document.createElement('template'); t.innerHTML = h;
    if (el.children[i]) { const x = el.children[i].querySelector('.tbl-in')?.scrollLeft; el.children[i].replaceWith(t.content); if (x) el.children[i].querySelector('.tbl-in')?.scrollTo(x, 0); } else el.append(t.content);
  });
  while (el.children.length > next.length) el.lastElementChild.remove();
  drawn.set(el, next);
}
/** The same words where there is room for a few lines only (the line over all programs). */
export const flat = (text) => String(text).split('\n').filter((l) => !(l.includes('-') && l.includes('|') && RULE.test(l)) && !/^\s*```/.test(l))
  .map((l) => (/^\s*\|.*\|\s*$/.test(l) ? cells(l).join('  ·  ') : l.replace(/^\s*#+\s+/, '')).replace(/!?\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/`/g, '')).join('\n');

/* ---------- what the buttons of an answer do ---------- */
const copy = (text) => navigator.clipboard?.writeText(text).then(() => toast('Скопійовано'), () => toast('Не вдалося скопіювати'));
const read = (t) => [...t.rows].map((r) => [...r.cells].map((c) => c.innerText.trim()));
/** True when the click was on something inside the text. */
export function act(c, e) {
  const at = e.target.closest('[data-c]'), box = e.target.closest('.tbl'), t = box?.querySelector('table');
  if (c === 'url') { e.preventDefault(); openUrl(at.getAttribute('href')); }
  else if (c === 'ccopy') copy(at.closest('.code').querySelector('code').textContent);
  else if (c === 'tcopy') {
    const text = read(t).map((r) => r.join('\t')).join('\n'), html = t.cloneNode(true);
    html.querySelectorAll('svg').forEach((x) => x.remove()); html.querySelectorAll('button').forEach((x) => x.replaceWith(x.textContent));
    if (host.phone || !globalThis.ClipboardItem || !navigator.clipboard?.write) copy(text); // Word and Excel take the table, a chat takes the text
    else navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html.outerHTML], { type: 'text/html' }) })]).then(() => toast('Таблицю скопійовано'), () => copy(text));
  } else if (c === 'excel') {
    if (!host.real) { toast('Excel відкриється в додатку на комп’ютері'); return true; }
    const [headers, ...rows] = read(t); at.disabled = true;
    api('/chat/table', 'POST', { title: (box.dataset.title || 'Таблиця').slice(0, 60), headers, rows }).then((f) => toast(`Відкриваю «${f.name}»`), (err) => toast(err.message)).finally(() => { at.disabled = false; });
  } else if (c === 'sort') {
    const i = +at.dataset.i, th = at.parentNode, up = th.getAttribute('aria-sort') !== 'ascending', body = t.tBodies[0], of = (r) => r.cells[i].innerText.trim();
    const num = th.classList.contains('num'), rows = [...body.rows].sort((a, b) => {
      const x = of(a), y = of(b); if (!num) return x.localeCompare(y, 'uk', { numeric: true }) * (up ? 1 : -1);
      const m = number(x), n = number(y); return Number.isNaN(m) ? 1 : Number.isNaN(n) ? -1 : (m - n) * (up ? 1 : -1);
    });
    t.querySelectorAll('th').forEach((x) => x.removeAttribute('aria-sort')); th.setAttribute('aria-sort', up ? 'ascending' : 'descending');
    body.append(...rows);
  } else return false;
  return true;
}
