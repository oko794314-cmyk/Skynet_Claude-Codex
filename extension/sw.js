// SkyNet's hand in the browser the person already has open: music in a soundcloud.com tab, and the tabs themselves
// (list, open, switch, close, group) for the Chrome plugin. It talks only to SkyNet on this computer. The text of other
// sites is readable only after the person clicks the SkyNet icon and agrees; music never brings a tab to the front.
const CORE = 'ws://127.0.0.1:8797';
const SITE = 'https://soundcloud.com/*';
let ws = null, beat = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- what runs inside the page ---------- */
function look() {
  const seen = (q) => [...document.querySelectorAll(q)].some((e) => e.getBoundingClientRect().width > 40);
  const play = document.querySelector('.playControls__play'), badge = document.querySelector('.playbackSoundBadge__titleLink');
  return {
    url: location.href, playing: !!play?.classList.contains('playing'), title: badge?.getAttribute('title') || badge?.textContent?.trim() || '',
    artist: document.querySelector('.playbackSoundBadge__lightLink')?.textContent?.trim() || '',
    login: seen('.signinPrompt, .authModal, iframe[src*="secure.soundcloud.com"]'),
    empty: seen('.searchList__empty, .noResults'), form: !!document.querySelector('form.headerSearch input[name=q]'),
    hits: [...document.querySelectorAll('.searchList__item')].filter((i) => i.querySelector('.sc-button-play')).map((i) => {
      const a = i.querySelector('a.soundTitle__title'); return a ? new URL(a.href, location.href).pathname : '';
    }).filter(Boolean).slice(0, 10),
  };
}
function search(q) { // through the site's own field: the page stays the same, so it is still allowed to play sound
  const i = document.querySelector('form.headerSearch input[name=q]'), f = i?.closest('form');
  if (!f) return false;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, q);
  i.dispatchEvent(new Event('input', { bubbles: true }));
  f.requestSubmit();
  return true;
}
function start(path) {
  const item = [...document.querySelectorAll('.searchList__item')].find((i) => { const a = i.querySelector('a.soundTitle__title'); return a && new URL(a.href, location.href).pathname === path; });
  const b = item?.querySelector('.sc-button-play'); if (!b) return false;
  if (!b.classList.contains('sc-button-pause')) b.click();
  return true;
}
function press(q) { const b = document.querySelector(q); if (!b || b.classList.contains('disabled')) return false; b.click(); return true; }

/* ---------- commands ---------- */
const inPage = async (tab, func, ...args) => (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func, args }))[0]?.result;
/** Waits here, not in the page: timers of a hidden tab sleep. */
async function until(tab, ok, ms) {
  let s = null;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) {
    s = await inPage(tab, look).catch(() => null);
    if (s && ok(s)) return s;
  }
  return s;
}
const tabs = () => chrome.tabs.query({ url: SITE });
async function pick() { // the one that plays, else the one used last
  const l = await tabs();
  return l.find((t) => t.audible) || l.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0] || null;
}
const say = (s, more = {}) => ({ ok: true, playing: s.playing, title: s.title, artist: s.artist, ...more });
const fail = (code, message) => ({ ok: false, code, message });

async function play(tab, query) {
  const before = await inPage(tab, look);
  const isAt = (u) => { const x = new URL(u); return x.pathname.startsWith('/search') && (x.searchParams.get('q') || '').toLowerCase() === query.toLowerCase(); };
  const old = before.hits.join();
  if (!isAt(before.url)) {
    if (!(before.form && await inPage(tab, search, query))) await chrome.tabs.update(tab.id, { url: `https://soundcloud.com/search?q=${encodeURIComponent(query)}` });
  }
  let s = await until(tab, (x) => isAt(x.url) && (x.empty || (x.hits.length && (isAt(before.url) || x.hits.join() !== old))), 9000);
  if (!s || !isAt(s.url) || !s.hits.length) { // the site did not take the search from its field: open the results directly
    await chrome.tabs.update(tab.id, { url: `https://soundcloud.com/search?q=${encodeURIComponent(query)}` });
    s = await until(tab, (x) => isAt(x.url) && (x.empty || x.hits.length), 12000);
  }
  if (!s?.hits.length) return fail('nothing', `на SoundCloud нічого не знайшов за «${query}»`);
  const path = s.hits.find((p) => p.split('/').filter(Boolean).length === 2) || s.hits[0]; // a track rather than a playlist
  if (!await inPage(tab, start, path)) return fail('nothing', 'не знайшов кнопки відтворення');
  s = await until(tab, (x) => x.login || (x.playing && x.title && (x.title !== before.title || !before.playing)), 8000);
  if (s?.playing) return say(s);
  if (s?.login) return fail('login', 'SoundCloud у цій вкладці просить увійти');
  return fail('silent', 'натиснув відтворення, але SoundCloud не заграв: клацни раз у будь-якому місці тієї вкладки й повтори');
}
const DO = {
  async play({ query }) {
    const tab = await pick(); if (!tab) return fail('no-tab', 'вкладки SoundCloud немає');
    if (query) return play(tab, query);
    let s = await inPage(tab, look);
    if (!s.playing) { await inPage(tab, press, '.playControls__play'); s = await until(tab, (x) => x.playing || x.login, 5000); }
    return s?.playing ? say(s) : fail(s?.login ? 'login' : 'silent', s?.login ? 'SoundCloud у цій вкладці просить увійти' : 'у вкладці ще нічого не вибрано: скажи, що ввімкнути');
  },
  async pause() {
    const tab = await pick(); if (!tab) return fail('no-tab', 'вкладки SoundCloud немає');
    let s = await inPage(tab, look);
    if (s.playing) { await inPage(tab, press, '.playControls__play'); s = await until(tab, (x) => !x.playing, 4000); }
    return s && !s.playing ? say(s) : fail('silent', 'пауза не спрацювала');
  },
  async skip({ back }) {
    const tab = await pick(); if (!tab) return fail('no-tab', 'вкладки SoundCloud немає');
    const old = await inPage(tab, look);
    if (!await inPage(tab, press, back ? '.playControls__prev' : '.playControls__next')) return fail('silent', 'у вкладці немає черги пісень');
    const s = await until(tab, (x) => x.title && x.title !== old.title, 6000);
    return s && s.title !== old.title ? say(s) : fail('silent', 'пісня не перемкнулась');
  },
  async state() { const tab = await pick(); return tab ? say(await inPage(tab, look)) : fail('no-tab', 'вкладки SoundCloud немає'); },
};

/* ---------- the Chrome plugin: the person's tabs ---------- */
const SITES = { origins: ['https://*/*', 'http://*/*'] };
const brief = (t) => ({ id: t.id, title: (t.title || '').slice(0, 140), url: t.url || t.pendingUrl || '', active: t.active, audible: !!t.audible, pinned: t.pinned });
const tabOf = (id) => chrome.tabs.get(id).catch(() => null);
const GONE = fail('no-tab', 'такої вкладки вже немає');
async function front(tab) { // a window in the background shows the tab only once it is focused
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}
function pageText() {
  const pick = document.querySelector('main, article, [role=main]'), all = document.body?.innerText || '';
  const main = pick?.innerText || '';
  return { title: document.title, text: (main.length > 400 ? main : all).replace(/\n{3,}/g, '\n\n').slice(0, 20000) };
}
Object.assign(DO, {
  async 'tabs.list'() {
    const at = await chrome.windows.getLastFocused().catch(() => null);
    return { ok: true, items: (await chrome.tabs.query({})).map((t) => ({ ...brief(t), focused: t.windowId === at?.id })) };
  },
  async 'tabs.open'({ url, background }) {
    if (url && !/^https?:\/\//i.test(url)) return fail('bad', 'відкриваю лише адреси http і https');
    const w = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
    if (!w) { const made = await chrome.windows.create(url ? { url } : {}); return { ok: true, tab: made.tabs?.[0]?.id }; }
    const tab = await chrome.tabs.create({ windowId: w.id, active: !background, ...(url ? { url } : {}) });
    if (!background) await front(tab);
    return { ok: true, tab: tab.id };
  },
  async 'tabs.go'({ tab: n }) { const tab = await tabOf(n); if (!tab) return GONE; await front(tab); return { ok: true, title: tab.title }; },
  async 'tabs.close'({ ids }) {
    const l = (await Promise.all(ids.map(tabOf))).filter(Boolean); if (!l.length) return GONE;
    await chrome.tabs.remove(l.map((t) => t.id));
    return { ok: true, count: l.length, titles: l.map((t) => (t.title || '').slice(0, 60)) };
  },
  async 'tabs.reopen'() { const s = await chrome.sessions.restore().catch(() => null); return s ? { ok: true, title: s.tab?.title || 'вікно' } : fail('nothing', 'немає що повертати'); },
  async 'tabs.arrange'({ action, ids, name }) {
    const l = (await Promise.all(ids.map(tabOf))).filter(Boolean); if (!l.length) return GONE;
    if (action === 'group') { const g = await chrome.tabs.group({ tabIds: l.map((t) => t.id) }); if (name) await chrome.tabGroups.update(g, { title: name }); }
    else for (const t of l) await chrome.tabs.update(t.id, { pin: { pinned: true }, unpin: { pinned: false }, mute: { muted: true }, unmute: { muted: false } }[action] || {});
    return { ok: true, count: l.length };
  },
  async 'tabs.read'({ tab: n }) {
    const tab = await tabOf(n); if (!tab) return GONE;
    if (!/^https?:/.test(tab.url || '')) return fail('bad', 'це службова сторінка Chrome, її не прочитати');
    if (!await chrome.permissions.contains({ origins: [`${new URL(tab.url).origin}/*`] })) return fail('access', 'читати сторінки ще не дозволено: клацни значок SkyNet біля адресного рядка і натисни «Дозволити»');
    return { ok: true, ...await inPage(tab, pageText) };
  },
});

/* ---------- the link with SkyNet ---------- */
const send = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
const news = async () => send({ type: 'tabs', count: (await tabs()).length });
function connect() {
  if (ws && ws.readyState < 2) return;
  const me = (ws = new WebSocket(CORE));
  me.onopen = () => {
    send({ type: 'hello', version: chrome.runtime.getManifest().version });
    news();
    chrome.action.setTitle({ title: 'SkyNet: з’єднано' });
    clearInterval(beat); beat = setInterval(() => send({ type: 'ping' }), 20000); // also keeps this worker awake
  };
  me.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    const r = DO[m.cmd] ? await DO[m.cmd](m).catch((x) => fail('error', String(x.message || x))) : fail('error', 'невідома команда');
    send({ ...r, type: 'result', id: m.id });
  };
  me.onclose = () => { if (ws === me) { ws = null; clearInterval(beat); chrome.action.setTitle({ title: 'SkyNet зараз закритий' }); } };
  me.onerror = () => {}; // SkyNet is closed: the alarm tries again
}
chrome.alarms.create('link', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(connect);
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
chrome.action.onClicked.addListener(() => { chrome.permissions.request(SITES); connect(); }); // Chrome itself asks; «no» keeps everything but reading
chrome.tabs.onUpdated.addListener((_, c, t) => { if (c.status === 'complete' && t.url?.startsWith('https://soundcloud.com/')) { connect(); news(); } });
chrome.tabs.onRemoved.addListener(news);
connect();
