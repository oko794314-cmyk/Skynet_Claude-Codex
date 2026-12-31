// The words of an answer in the chat (core/markdown.js) and what the buttons inside them do.
import { toast } from '../core/lib.js';
import { host, api } from '../core/host.js';
import { openUrl } from '../core/actions.js';
import { number, show } from '../core/markdown.js';

export { blocks, write, flat } from '../core/markdown.js';
show.excel = !host.phone;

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
