// «Додати програму»: one dialog for Home and for «Програми». The list of this computer, a site, or a path to a file.
import { $, icon, esc, toast, sheet } from '../core/lib.js';
import { apps } from '../core/apps.js';
import { host, api } from '../core/host.js';

const site = (s) => { try { const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); return /\s/.test(s) || !/^[^.]+(\.[^.]+)*\.[a-zа-яіїє]{2,}$/i.test(u.hostname) && !/^xn--|\.xn--/.test(u.hostname) ? null : u; } catch { return null; } };
const siteName = (u) => u.hostname.replace(/^www\./, '').split('.')[0].replace(/^./, (c) => c.toUpperCase());
const isPath = (s) => /\.(exe|lnk|url)"?$/i.test(s) && /[\\/]/.test(s);

export function addApp(done = () => {}) {
  sheet('Додати програму', async (b, close) => {
    const put = (a) => { const old = apps.add(a); close(); toast(old ? `${a.n} уже є у твоїх програмах` : `${a.n} додано`); done(); };
    if (!host.real) {
      b.innerHTML = '<form><input class="field" name="n" maxlength="20" required aria-label="Назва" placeholder="Назва, наприклад YouTube"><input class="field" name="u" inputmode="url" required aria-label="Адреса сайту" placeholder="youtube.com"><button class="btn main">Додати</button></form><p class="sub2">На ноутбуці тут буде список усіх твоїх програм.</p>';
      $('form', b).onsubmit = (e) => { e.preventDefault(); const u = site(e.target.u.value.trim()); if (!u) return toast('Перевір адресу сайту'); put({ n: e.target.n.value.trim(), url: u.href }); };
      return;
    }
    b.innerHTML = `<input class="field" type="search" aria-label="Пошук програми" placeholder="${host.phone ? 'Назва програми' : 'Назва, сайт або шлях до файлу .exe'}"><div class="found">Шукаю програми</div>`;
    const box = $('.found', b), inp = $('input', b);
    let all = null, fail = '';
    const draw = () => {
      const s = inp.value.trim(), q = s.toLowerCase(), u = host.phone ? null : site(s), have = new Set(apps.all().map((a) => a.core));
      const hit = (all || []).filter((x) => x.name.toLowerCase().includes(q)).sort((x, y) => y.name.toLowerCase().startsWith(q) - x.name.toLowerCase().startsWith(q) || x.name.localeCompare(y.name, 'uk'));
      const own = isPath(s) && !host.phone ? `<button type="button" class="pick" data-path>${icon('folder', 20)}<span>Додати цей файл</span></button>` : u ? `<button type="button" class="pick" data-site>${icon('link', 20)}<span>Додати сайт ${esc(u.hostname)}</span></button>` : '';
      const found = hit.slice(0, 60).map((x) => `<button type="button" class="pick" data-id="${esc(x.id)}">${icon('app-window', 20)}<span data-own>${esc(x.name)}</span>${have.has(x.id) ? icon('check', 18) : ''}</button>`)
        .join('');
      box.innerHTML = (found ? found + own : own) + (hit.length > 60 ? '<p class="muted">Напиши назву, щоб знайти решту</p>' : '') || (all ? `<p class="muted">Такої програми немає${host.phone ? '' : '. Встав адресу сайту або шлях до файлу .exe'}</p>` : esc(fail) || 'Шукаю програми');
    };
    const path = async () => {
      try { const { name } = await api('/system/apps/custom', 'POST', { path: inp.value.trim() }), x = (await apps.installed()).find((y) => y.id === `allowed:${name}`); put({ n: name, id: x?.id || `allowed:${name}` }); } catch (e) { toast(e.message); }
    };
    inp.oninput = draw;
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); if (inp.value.trim()) $('.pick', box)?.click(); } };
    box.onclick = (e) => {
      const p = e.target.closest('.pick'); if (!p) return;
      if ('path' in p.dataset) return path();
      if ('site' in p.dataset) { const u = site(inp.value.trim()); return put({ n: siteName(u), url: u.href }); }
      const x = all.find((y) => y.id === p.dataset.id); if (x) put({ n: x.name, id: x.id });
    };
    inp.focus();
    try { all = await apps.installed(); } catch (e) { fail = e.message; }
    draw();
  });
}
