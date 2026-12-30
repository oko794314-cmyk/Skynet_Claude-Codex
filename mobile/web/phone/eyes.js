// What the agent sees on a page: its words from top to bottom, with a mark before everything that can be opened, pressed or filled in.
// `look` is sent into the page as text, so it may not use anything from outside itself. The marks go on through the whole task:
// the model names «a12», and the address behind it is taken from the page, not from the model.
export function look(from, room) {
  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|IFRAME|CANVAS|VIDEO|AUDIO|OBJECT|HEAD)$/i, BLOCK = /^(P|DIV|LI|TR|H[1-6]|SECTION|ARTICLE|TABLE|UL|OL|DL|DT|DD|FORM|HEADER|FOOTER|NAV|MAIN|ASIDE|FIGURE|BR|HR|PRE|BLOCKQUOTE)$/;
  const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim(), out = [], links = {}, pics = {};
  let n = from, size = 0;
  const put = (t) => { if (t && size < room) { out.push(t); size += t.length; } };
  const said = (el) => clean(el.getAttribute('aria-label') || el.innerText || el.title || el.querySelector('img')?.alt || el.value);
  document.querySelectorAll('[data-sk]').forEach((el) => el.removeAttribute('data-sk'));
  const mark = (el, letter) => { const id = `${letter}${++n}`; el.setAttribute('data-sk', id); return id; };
  (function walk(node) {
    if (size >= room) return;
    if (node.nodeType === 3) { put(clean(node.nodeValue) && `${clean(node.nodeValue)} `); return; }
    if (node.nodeType !== 1 || SKIP.test(node.tagName)) return;
    if (!node.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) && getComputedStyle(node).display !== 'contents') return;
    const tag = node.tagName, block = BLOCK.test(tag);
    if (block) put('\n');
    if (/^H[1-3]$/.test(tag)) put('## ');
    if (tag === 'IMG') {
      const r = node.getBoundingClientRect(), src = node.currentSrc || node.src || node.dataset.src || '';
      if (r.width > 90 && r.height > 60 && /^https:/.test(src)) { const id = `p${++n}`; pics[id] = src; put(`[${id} фото${node.alt ? `: ${clean(node.alt).slice(0, 60)}` : ''}] `); }
      return;
    }
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || node.isContentEditable) {
      if (node.type === 'hidden') return;
      const name = clean(node.labels?.[0]?.innerText || node.getAttribute('aria-label') || node.placeholder || node.name).slice(0, 60), box = /checkbox|radio/.test(node.type), push = /submit|button|image|reset/.test(node.type);
      const id = mark(node, push ? 'b' : 'f');
      put(push ? `[${id}: ${said(node) || 'кнопка'}] ` : `[${id} поле «${name}»${box ? (node.checked ? ' увімкнено' : ' вимкнено') : node.type === 'password' ? '' : node.value ? ` = ${clean(node.value).slice(0, 80)}` : ''}${tag === 'SELECT' ? `; можна: ${[...node.options].slice(0, 25).map((o) => clean(o.text)).join(' | ')}` : ''}] `);
      return;
    }
    if (tag === 'A' && /^https?:/.test(node.href)) { const id = mark(node, 'a'); links[id] = node.href; put(`[${id}] `); }
    else if (tag === 'BUTTON' || tag === 'SUMMARY' || /^(button|link|tab|option|menuitem|checkbox|switch)$/.test(node.getAttribute('role') || '')) { put(`[${mark(node, 'b')}: ${said(node).slice(0, 80) || 'кнопка'}] `); if (tag === 'BUTTON' || !node.children.length) return; }
    for (const c of (node.shadowRoot || node).childNodes) walk(c);
    if (block) put('\n');
  })(document.body);
  const text = out.join('').replace(/[ \t]*\n\s*/g, '\n').trim();
  return { title: clean(document.title), url: location.href, text, links, pics, last: n, more: size >= room };
}
/** What stands behind a mark, so that the phone can decide whether the person must be asked first. */
export function about(id) {
  const el = document.querySelector(`[data-sk="${id}"]`); if (!el) return null;
  const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim(), f = el.form || el.closest('form'), all = f ? [...f.elements] : [];
  const label = clean(el.getAttribute('aria-label') || el.innerText || el.value || el.title || el.name).slice(0, 100);
  const hush = (x) => x.type === 'password' || /^cc-/.test(x.autocomplete) || /card.?num|cardnumber|cvv|cvc|пароль|password/i.test(`${x.name} ${x.id} ${x.placeholder}`);
  return { label, tag: el.tagName, type: el.type || '', href: el.href || '', secret: hush(el), role: el.getAttribute('role') || '',
    form: f && { search: f.method === 'get' && !all.some(hush) || f.getAttribute('role') === 'search', secret: all.some(hush), submits: el.type === 'submit' || el.type === 'image' || (el.tagName === 'BUTTON' && !el.getAttribute('type')),
      filled: all.filter((x) => /^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName) && !/hidden|submit|button|checkbox|radio/.test(x.type) && x.value && !hush(x)).slice(0, 8).map((x) => [clean(x.labels?.[0]?.innerText || x.getAttribute('aria-label') || x.placeholder || x.name).slice(0, 40), clean(x.value).slice(0, 400)]) },
    // a chat on a site is often not a form: the text waits in a field beside the button
    near: [...document.querySelectorAll('textarea,[contenteditable=true]')].map((x) => clean(x.value || x.innerText)).filter(Boolean).slice(0, 2).map((t) => t.slice(0, 600)) };
}
export function press(id) {
  const el = document.querySelector(`[data-sk="${id}"]`); if (!el) return false;
  if (el.tagName === 'A') el.removeAttribute('target');
  el.scrollIntoView({ block: 'center' }); el.focus?.(); el.click(); return true;
}
export function fill(id, value) {
  const el = document.querySelector(`[data-sk="${id}"]`); if (!el) return '';
  el.scrollIntoView({ block: 'center' }); el.focus();
  if (el.tagName === 'SELECT') {
    const o = [...el.options].find((x) => x.text.trim().toLowerCase() === value.trim().toLowerCase()) || [...el.options].find((x) => x.text.toLowerCase().includes(value.trim().toLowerCase()));
    if (!o) return ''; el.value = o.value;
  } else if (el.isContentEditable) { el.textContent = ''; document.execCommand('insertText', false, value); return el.innerText; }
  else { const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value); } // pages made with React listen to this one
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  return el.tagName === 'SELECT' ? el.selectedOptions[0]?.text : el.value;
}
export function enter(id) {
  const el = document.querySelector(`[data-sk="${id}"]`); if (!el) return false;
  const key = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
  if (el.dispatchEvent(new KeyboardEvent('keydown', key)) && el.form) el.form.requestSubmit(); el.dispatchEvent(new KeyboardEvent('keyup', key)); return true;
}
