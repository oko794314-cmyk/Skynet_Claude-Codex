// Plugins as a plain, good-looking directory: find, «Встановити», done. Tapping a row opens what it can do.
// The person's own ones (an MCP server, a pasted config, an instruction) are added with «Свій плагін».
import { $, icon, esc, store, toast, sheet, plural } from '../core/lib.js';
import { head, mascot } from '../core/page.js';
import { host, api } from '../core/host.js';
import { log } from '../core/log.js';
import { openUrl } from '../core/actions.js';
import { DEMO } from '../core/plugins-demo.js';
import { BRANDS } from '../core/brands.js';
import { sendToChat } from './chat.js';

const TRUST = [['read', 'Читати', 'дивитись і шукати'], ['write', 'Змінювати', 'чернетки, нові записи, вкладки'], ['send', 'Надсилати й видаляти', 'без твого «так» не можна']];
const WORD = { no: 'Ні', ask: 'Питай', auto: 'Сам' };
const ORDER = ['Комп’ютер', 'Спілкування', 'Ігри й розваги', 'Робота й навчання', 'Творчість', 'Пошук і знання', 'Дім і подорожі', 'Для розробки', 'Мої'];
const GLYPH = { 'Комп’ютер': 'monitor', 'Спілкування': 'message-square', 'Ігри й розваги': 'gamepad-2', 'Робота й навчання': 'graduation-cap', 'Творчість': 'palette', 'Пошук і знання': 'search', 'Дім і подорожі': 'house', 'Для розробки': 'code', 'Мої': 'user-round' };
// What most people look for stands first in its group.
const TOP = ['chrome', 'mail', 'telegram', 'discord', 'whatsapp', 'instagram', 'viber', 'youtube', 'steam', 'minecraft', 'cs2', 'spotify', 'roblox', 'twitch', 'dota2', 'word', 'excel', 'powerpoint', 'googledocs', 'notion', 'calendar', 'obsidian', 'trello', 'tiktok', 'photoshop', 'capcut', 'figma', 'obs', 'blender', 'davinci', 'elevenlabs', 'github', 'vscode', 'git', 'docker', 'supabase', 'stripe', 'gitlab', 'postgres'];
const MARKET = 'mcp'; // the search in the public list of MCP servers
const steps = (l) => `<ol class="pl-steps">${l.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`;

export function mount(main) {
  let all = [], alive = true, show = 'all', cat = '', sheetDraw = null, timer = 0;
  let found = { q: '', rows: null, busy: false, error: '' };
  const busy = new Set(), signIn = new Set(); // signIn: just installed by the person, so the sign-in page may open by itself
  const local = () => store.get('plugins', { chrome: true, spotify: true });
  const sample = () => { const s = local(); return DEMO.map((p) => ({ ...p, installed: p.id in s, enabled: !!s[p.id], status: s[p.id] && p.kind !== 'skill' ? 'ready' : '', trust: p.trust && { ...p.trust, ...store.get('trust', {})[p.id] } })); };
  const get = (id) => all.find((x) => x.id === id);
  main.innerHTML = `<div class="page plugins">${head('Плагіни', 'Встанови, і Скайнет уміє більше.')}
    <div class="pl-wall"></div>
    <div class="pl-bar"><label class="pl-find">${icon('search', 18)}<input type="search" class="seek" placeholder="Знайти плагін" aria-label="Знайти плагін"></label><div class="seg pl-seg" role="tablist"></div><button type="button" class="btn pl-own">${icon('plus', 18, 2.2)}Свій плагін</button></div>
    <div class="pl-cats" role="group" aria-label="Розділи"></div><div class="pl-list"></div></div>`;
  const listEl = $('.pl-list', main), seg = $('.pl-seg', main), q = $('.seek', main), wall = $('.pl-wall', main), cats = $('.pl-cats', main);
  const mark = (p) => (p.own ? null : BRANDS[p.id]); // the program's own logo; without one a plain icon or a letter
  const tint = (p) => { const b = mark(p)?.b || ''; return /^#(?!fff|f7)/.test(b) ? b : esc(p.color || '#f0b486'); };
  function tile(p, big) {
    const m = mark(p), cls = `pl-ic ${big ? 'lg' : ''}`;
    if (m) return `<i class="${cls} logo" style="--b:${m.b}${m.c ? `;color:${m.c}` : ''}"><svg viewBox="${m.v}" fill="currentColor" aria-hidden="true">${m.s}</svg></i>`;
    return `<i class="${cls}" style="--c:${esc(p.color || '#f0b486')}">${p.icon ? icon(p.icon, big ? 34 : 24) : `<b>${esc((p.letter || p.name[0]).toUpperCase())}</b>`}</i>`;
  }
  /** What the person will need, before they press anything. */
  function need(p) {
    if (p.installed) return '';
    const [ic, word] = p.login ? ['log-out', 'Потрібен вхід'] : p.secrets?.some((s) => !s.optional && !s.default) ? ['key-round', 'Потрібен ключ'] : p.steps?.length ? ['list-checks', 'Кілька кроків'] : ['zap', 'Одразу готовий'];
    return `<span class="pl-need">${icon(ic, 14, 2)}${word}</span>`;
  }
  const wait = (word) => `<span class="pl-btn wait" role="status"><i></i>${word}</span>`;
  const state = (cls, ic, word) => `<span class="pl-state ${cls}">${icon(ic, 16, 2.4)}${word}</span>`;
  function action(p) {
    if (busy.has(p.id)) return wait('Ставлю');
    if (!p.installed) return `<button type="button" class="pl-btn" data-i="${esc(p.id)}">Встановити</button>`;
    if (!p.enabled) return state('off', 'pause', 'Вимкнено');
    if (p.status === 'connecting') return wait('Під’єдную');
    if (p.status === 'login') return `<button type="button" class="pl-btn" data-login="${esc(p.id)}">Увійти</button>`;
    if (p.status === 'error') return state('bad', 'triangle-alert', 'Не готовий');
    return state('', 'check', 'Працює');
  }
  const row = (p, i) => `<article class="pl ${p.installed ? 'has' : ''}" style="--i:${Math.min(i, 14)};--c:${tint(p)}"><button type="button" class="pl-open" data-o="${esc(p.id)}" aria-label="Що вміє ${esc(p.name)}"></button>${tile(p)}<div><h3>${esc(p.name)}</h3><p>${esc(p.installed && p.enabled && p.status === 'error' ? p.error : p.description || '')}</p></div><footer>${need(p)}${action(p)}</footer></article>`;
  /** Two slow rows of logos: what Skynet can work with, at a glance. Drawn once, so a refresh does not restart it. */
  function drawWall() {
    const logos = all.filter(mark), half = Math.ceil(logos.length / 2);
    if (!logos.length || wall.dataset.n === String(logos.length)) return;
    wall.dataset.n = logos.length;
    const line = (l) => { const s = l.map((p) => `<button type="button" tabindex="-1" data-o="${esc(p.id)}" title="${esc(p.name)}">${tile(p)}</button>`).join(''); return `<div><span>${s}</span><span aria-hidden="true">${s}</span></div>`; };
    wall.innerHTML = line(logos.filter((_, k) => k % 2 === 0).slice(0, half)) + line(logos.filter((_, k) => k % 2));
  }
  function market(s) {
    if (!host.real || s.length < 2 || show === 'mine') return '';
    const here = found.q === s;
    return `<section><h2>Каталог MCP-серверів</h2><div class="pl-group">${here && found.rows?.length ? found.rows.map((r) => `<article class="pl"><i class="pl-ic" style="--c:#cbbfae"><b>${esc(r.name[0].toUpperCase())}</b></i><div><h3>${esc(r.name)}</h3><p>${esc(r.description)}</p><small>${esc(r.source)}</small></div>${r.have ? state('', 'check', 'Додано') : `<button type="button" class="pl-btn" data-found="${esc(r.id)}">Додати</button>`}</article>`).join('')
      : here && found.busy ? `<p class="pl-note" role="status">Шукаю…</p>` : here && found.rows ? '<p class="pl-note">Там такого немає. Спробуй англійською.</p>'
        : here && found.error ? `<p class="pl-note">${esc(found.error)}</p>` : `<button type="button" class="pl-more" data-market>${icon('globe', 20)}<span>Шукати «${esc(s)}» серед тисяч MCP-серверів</span>${icon('chevron-right', 18)}</button>`}</div>
      ${here && found.rows?.length ? '<p class="pl-warn">Ці сервери пишуть різні люди, ми їх не перевіряли. Додавай лише ті, чиєму автору довіряєш.</p>' : ''}</section>`;
  }
  function draw(anim) {
    const s = q.value.toLowerCase().trim(), mine = all.filter((p) => p.installed);
    seg.innerHTML = [['all', 'Усі'], ['mine', `Мої · ${mine.length}`]].map(([k, n]) => `<button type="button" role="tab" data-show="${k}" aria-pressed="${show === k}" aria-selected="${show === k}">${n}</button>`).join('');
    const hit = (show === 'mine' ? mine : all).filter((p) => !s || `${p.name} ${p.description} ${p.category} ${(p.ideas || []).join(' ')}`.toLowerCase().includes(s));
    const at = (g) => (ORDER.indexOf(g) + 1) || 99, group = (p) => p.category || 'Мої', place = (p) => (TOP.indexOf(p.id) + 1) || 99;
    const groups = [...new Set(hit.map(group))].sort((a, b) => at(a) - at(b));
    if (cat && !groups.includes(cat)) cat = '';
    drawWall();
    wall.hidden = !!s || show === 'mine' || !!cat;
    const chips = groups.length > 1 ? [['', 'layout', 'Усі', hit.length], ...groups.map((g) => [g, GLYPH[g] || 'puzzle', g, hit.filter((p) => group(p) === g).length])] : [];
    cats.innerHTML = chips.map(([k, ic, n, c]) => `<button type="button" data-cat="${esc(k)}" aria-pressed="${cat === k}">${icon(ic, 17)}${esc(n)}<em>${c}</em></button>`).join('');
    const short = !s && !cat && show === 'all', few = Math.max(6, 2 * Math.floor((listEl.clientWidth + 12) / 262)); // two full rows, the rest opens with «Усі»
    let i = 0;
    listEl.className = `pl-list ${anim ? 'enter' : ''}`;
    listEl.innerHTML = groups.filter((g) => !cat || g === cat).map((g) => {
      const rows = hit.filter((p) => group(p) === g).sort((a, b) => !!b.installed - !!a.installed || place(a) - place(b)), cut = short && rows.length > few;
      return `<section><h2>${esc(g)}${cut ? `<button type="button" data-cat="${esc(g)}">Усі ${rows.length}${icon('chevron-right', 16)}</button>` : ''}</h2><div class="pl-group">${(cut ? rows.slice(0, few) : rows).map((p) => row(p, i++)).join('')}</div></section>`;
    }).join('') + market(s)
      || `<div class="empty-state">${mascot(140)}<p>${s ? 'Такого плагіна не знайшов.' : 'Ще нічого не встановлено.'}</p></div>`;
    sheetDraw?.();
  }
  async function load(anim) {
    if (host.real) { try { all = await api('/plugins'); } catch (e) { if (!all.length) toast(e.message); } } else all = sample();
    if (!alive) return;
    draw(anim);
    clearTimeout(timer);
    for (const p of all) if (p.status === 'login' && signIn.delete(p.id)) login(p.id);
    if (host.real) timer = setTimeout(load, all.some((p) => p.status === 'connecting') ? 1300 : 8000); // the extension or OBS may appear any moment
  }

  /* ---------- keys and steps before the first start ---------- */
  function setup(p, again) {
    const fields = p.secrets || [], must = fields.filter((s) => !s.optional && !s.set);
    const todo = p.steps?.length && !p.login && p.id !== 'chrome'; // shown before, not after a failed start
    if (!again && !must.length && !p.own && !todo) return Promise.resolve({});
    return new Promise((res) => {
      let v = null;
      sheet(again ? `Ключі ${p.name}` : p.name, (b, close) => {
        const field = (s) => `<label class="lab">${esc(s.label || s.name)}<input class="field" type="${s.secret === false ? 'text' : 'password'}" name="${esc(s.name)}" autocomplete="off" spellcheck="false" value="${s.secret === false && !s.set ? esc(s.default) : ''}" placeholder="${s.set ? 'збережено, лиши порожнім' : s.default ? esc(s.default) : ''}" ${s.optional || s.set || s.default ? '' : 'required'}></label>${s.url ? `<button type="button" class="pl-link" data-url="${esc(s.url)}">${icon('link', 15)}Де це взяти</button>` : ''}`;
        const first = fields.filter((s) => !s.optional), rest = fields.filter((s) => s.optional);
        b.innerHTML = `<form class="pl-form">${p.own && p.mcp ? `<p>Скайнет запустить:</p><code class="pl-code">${esc(p.mcp.runs)}</code><p class="pl-warn">Це чужа програма${p.source ? ` (${esc(p.source)})` : ''}, ми її не перевіряли. Продовжуй, якщо довіряєш автору.</p>` : ''}
          ${p.steps?.length ? steps(p.steps) : ''}${first.map(field).join('')}${rest.length ? (first.length ? `<details><summary>Не обов’язково</summary>${rest.map(field).join('')}</details>` : rest.map(field).join('')) : ''}
          ${fields.length ? `<p class="muted">${icon('lock', 14)} Ключі лежать зашифровано на цьому комп’ютері. Модель їх не бачить.</p>` : ''}<button class="btn main">${again ? 'Зберегти' : 'Встановити'}</button></form>`;
        b.onclick = (e) => { const u = e.target.closest('[data-url]'); if (u) openUrl(u.dataset.url); };
        $('form', b).onsubmit = (e) => { e.preventDefault(); v = Object.fromEntries([...new FormData(e.target)].filter(([, x]) => x.trim())); close(); };
        b.closest('dialog').addEventListener('close', () => res(v));
      });
    });
  }
  async function change(id, what, again) {
    const p = get(id);
    if (!p || busy.has(id)) return;
    try {
      if (what === 'add') {
        const secrets = await setup(p, again);
        if (!secrets) { if (p.own && !p.installed && host.real) { await api(`/plugins/${id}`, 'DELETE'); await load(); } return; } // changed their mind: nothing is left behind
        busy.add(id); draw();
        if (host.real) { signIn.add(id); await api(`/plugins/${id}/install`, 'POST', { secrets }); }
        else { await new Promise((r) => setTimeout(r, 1100)); store.set('plugins', { ...local(), [id]: true }); } // so the person sees it happen
        log.add('plug', again ? `Оновив ключі ${p.name}` : `Встановив ${p.name}`);
        toast(again ? 'Збережено' : `${p.name} встановлено`);
        if (id === 'chrome' && !again && host.real) setTimeout(() => details(id), 200); // it still needs the extension
      } else if (what === 'remove') {
        if (host.real) await api(`/plugins/${id}`, 'DELETE'); else { const s = local(); delete s[id]; store.set('plugins', s); }
        log.add('plug', `Видалив плагін ${p.name}`);
        toast(`${p.name} видалено`, p.own || p.secrets?.some((s) => s.set) ? undefined : { label: 'Повернути', run: () => change(id, 'add') });
      } else {
        if (host.real) await api(`/plugins/${id}/enabled`, 'PUT', { enabled: !p.enabled }); else store.set('plugins', { ...local(), [id]: !p.enabled });
        log.add('plug', `${p.name}: ${p.enabled ? 'вимкнув' : 'увімкнув'}`);
      }
    } catch (e) { toast(e.message); }
    busy.delete(id);
    await load();
  }
  async function login(id) {
    toast('Відкриваю сторінку входу в браузері');
    try { const p = await api(`/plugins/${id}/connect`, 'POST', { login: true }); all = all.map((x) => (x.id === id ? p : x)); } catch (e) { toast(e.message); }
    load();
  }

  /* ---------- one plugin ---------- */
  function details(id) {
    if (!get(id)) return;
    sheet(get(id).name, (b, close) => {
      let sure = false, last = '';
      const paint = sheetDraw = () => {
        const p = get(id);
        if (!p) return close();
        const on = p.installed && p.enabled, ready = on && (p.kind === 'skill' || p.status === 'ready'), tools = p.tools || [];
        const bad = on && p.status === 'error', open = $('details.pl-tools', b)?.open;
        const html = `<div class="pl-top" style="--c:${tint(p)}">${tile(p, true)}<div><p>${esc(p.description || '')}</p>${need(p)}</div></div>
          ${p.installed ? `<label class="row"><span>Увімкнено<small>${esc(ready && p.info ? p.info : 'вимкнений плагін агент не бачить')}</small></span><input type="checkbox" class="tog" data-t="${esc(id)}" ${p.enabled ? 'checked' : ''}></label>` : ''}
          ${bad ? `<div class="pl-bad" role="status">${icon('triangle-alert', 18)}<span>${esc(p.error)}</span></div>` : ''}
          ${p.steps?.length && !ready ? steps(p.steps) : ''}
          ${on && p.kind !== 'skill' && p.status !== 'ready' ? `<div class="pl-acts">${p.status === 'connecting' ? wait('Під’єдную') : ''}${p.status === 'login' ? `<button type="button" class="btn main" data-login="${esc(id)}">Увійти</button>` : ''}${id === 'chrome' ? `<button type="button" class="btn main" data-x="folder">${icon('folder', 17)}Відкрити теку розширення</button><button type="button" class="btn" data-x="copy">${icon('copy', 17)}Скопіювати адресу</button>` : ''}${bad ? `<button type="button" class="btn" data-x="retry">${icon('refresh-cw', 17)}Спробувати ще</button>` : ''}</div>` : ''}
          ${p.ideas?.length ? `<h3>Що можна попросити</h3><div class="pl-ideas">${p.ideas.map((i) => `<button type="button" data-say="${esc(i)}" ${ready ? '' : 'disabled'}>${icon('sparkles', 16)}<span>${esc(i)}</span></button>`).join('')}</div>` : ''}
          ${p.trust ? `<h3>Скільки довіряєш</h3>${TRUST.map(([k, n, small]) => `<div class="row"><span>${n}<small>${small}</small></span><div class="seg">${(k === 'send' ? ['no', 'ask'] : ['no', 'ask', 'auto']).map((v) => `<button type="button" data-tr="${k}" data-v="${v}" aria-pressed="${p.trust[k] === v}" ${p.installed ? '' : 'disabled'}>${WORD[v]}</button>`).join('')}</div></div>`).join('')}`
    : '<p class="muted">Це навичка: агент знає, як працювати з програмою. Дозволи ті самі, що в «Налаштуваннях».</p>'}
          ${tools.length ? `<details class="pl-tools" ${open ? 'open' : ''}><summary>${tools.length} ${plural(tools.length, 'дія', 'дії', 'дій')}</summary><ul>${tools.map((t) => `<li><span>${esc(t.title || t.name)}</span><em>${{ read: 'читає', write: 'змінює', send: 'питає завжди' }[t.kind]}</em></li>`).join('')}</ul></details>` : ''}
          ${p.own && p.mcp ? `<code class="pl-code">${esc(p.mcp.runs)}</code>` : ''}
          <div class="pl-acts">${p.installed ? `${p.secrets?.length && host.real ? `<button type="button" class="btn" data-x="keys">${icon('key-round', 17)}Ключі</button>` : ''}<button type="button" class="btn" data-rm="${esc(id)}">${icon('trash-2', 17)}${sure ? 'Точно? Ключі зітруться' : 'Видалити'}</button>` : busy.has(id) ? wait('Ставлю') : `<button type="button" class="btn main" data-i="${esc(id)}">Встановити</button>`}</div>`;
        if (html !== last) b.innerHTML = last = html; // a quiet refresh must not steal the click or the scroll
      };
      paint();
      b.onclick = async (e) => {
        const x = e.target.closest('button'); if (!x) return;
        const d = x.dataset, p = get(id);
        if (d.i) { close(); change(id, 'add'); }
        else if (d.rm) { if (!sure && (p.own || p.secrets?.some((s) => s.set))) { sure = true; paint(); } else { close(); change(id, 'remove'); } }
        else if (d.say) { close(); sendToChat(d.say); }
        else if (d.login) login(id);
        else if (d.x === 'keys') { close(); change(id, 'add', true); }
        else if (d.x === 'copy') navigator.clipboard.writeText('chrome://extensions').then(() => toast('Встав в адресний рядок Chrome')).catch(() => toast('Введи вручну: chrome://extensions'));
        else if (d.x === 'folder') api('/plugins-chrome/folder', 'POST').catch((err) => toast(err.message));
        else if (d.x === 'retry') { try { await api(`/plugins/${id}/connect`, 'POST', {}); } catch (err) { toast(err.message); } load(); }
        else if (d.tr) {
          if (host.real) { try { const r = await api(`/plugins/${id}/trust`, 'PUT', { kind: d.tr, value: d.v }); all = all.map((o) => (o.id === id ? r : o)); } catch (err) { toast(err.message); } }
          else { const t = store.get('trust', {}); (t[id] ||= {})[d.tr] = d.v; store.set('trust', t); all = sample(); }
          paint();
        }
      };
      b.onchange = (e) => { if (e.target.dataset.t) change(id, 'toggle'); };
      b.closest('dialog').addEventListener('close', () => { if (sheetDraw === paint) sheetDraw = null; });
    });
  }

  /* ---------- the person's own ---------- */
  function own() {
    let kind = MARKET;
    sheet('Свій плагін', (b, close) => {
      const paint = () => {
        b.innerHTML = `<div class="seg">${[[MARKET, 'MCP-сервер'], ['config', 'Готовий JSON'], ['skill', 'Навичка']].map(([k, n]) => `<button type="button" data-k="${k}" aria-pressed="${kind === k}">${n}</button>`).join('')}</div>
          <form class="pl-form">${kind === MARKET ? `<label class="lab">Назва<input class="field" name="name" maxlength="40" placeholder="Мої нотатки" required></label><label class="lab">Адреса або команда<input class="field" name="run" spellcheck="false" placeholder="https://…/mcp або npx -y назва-пакета" required></label><p class="muted">Є в інструкції будь-якого MCP-сервера. Ключ пиши як \${KEY}, далі я спитаю його окремо.</p>`
    : kind === 'config' ? `<label class="lab">Блок із інструкції сервера<textarea class="field" name="config" rows="8" spellcheck="false" placeholder='{ "mcpServers": { … } }' required></textarea></label><p class="muted">Той самий, що для Claude чи Codex. Ключі з нього сховаю в зашифрований файл.</p>`
      : `<label class="lab">Назва<input class="field" name="name" maxlength="40" placeholder="Монтаж відео" required></label><label class="lab">Коли спрацьовує (слова через кому)<input class="field" name="words" placeholder="монтаж, кліп, капкат"></label><label class="lab">Що і як робити<textarea class="field" name="skill" rows="6" minlength="10" placeholder="Відкрий CapCut, створи проєкт 9:16, поклади відео з «Завантажень»…" required></textarea></label>`}
          <button class="btn main">Далі</button></form>`;
      };
      paint();
      b.onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (k && k !== kind) { kind = k; paint(); } };
      b.onsubmit = async (e) => {
        e.preventDefault();
        if (!host.real) return toast('Свої плагіни додаються в програмі на комп’ютері');
        const v = Object.fromEntries(new FormData(e.target)), run = (v.run || '').trim();
        delete v.run;
        const go = $('.btn.main', b); go.disabled = true;
        try { const made = await api('/plugins-own', 'POST', run ? { ...v, [/^https?:/i.test(run) ? 'url' : 'command']: run } : v); close(); await start(made); }
        catch (err) { toast(err.message); go.disabled = false; }
      };
    });
  }
  async function start(made) { // one after another: each may ask for its keys
    await load();
    for (const p of made) await change(p.id, 'add');
  }
  async function searchMarket() {
    const s = q.value.toLowerCase().trim();
    found = { q: s, rows: null, busy: true, error: '' }; draw();
    try { found = { q: s, rows: await api(`/plugins-market?q=${encodeURIComponent(s)}`), busy: false }; } catch (e) { found = { q: s, rows: null, busy: false, error: e.message }; }
    if (alive) draw();
  }

  q.oninput = () => draw();
  main.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.show) { show = d.show; cat = ''; draw(true); } else if ('cat' in d) { cat = d.cat; draw(true); if (b.closest('h2')) cats.scrollIntoView({ block: 'start' }); $(`.pl-cats [data-cat="${CSS.escape(d.cat)}"]`, main)?.focus({ preventScroll: true }); } else if (d.i) change(d.i, 'add'); else if (d.login) login(d.login); else if (d.o) details(d.o);
    else if ('market' in d) searchMarket(); else if (b.classList.contains('pl-own')) own();
    else if (d.found) { b.disabled = true; try { await start(await api('/plugins-own', 'POST', { found: d.found })); found.rows?.forEach((r) => { r.have = !!get(r.id); }); draw(); } catch (err) { toast(err.message); b.disabled = false; } }
  };
  if (host.real) load(true); else { all = sample(); draw(true); }
  return () => { alive = false; clearTimeout(timer); main.onclick = null; };
}
