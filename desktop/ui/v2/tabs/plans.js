// The tariff in «Акаунт», on the computer and on the phone: one plate with what it is now; the cards open from it.
// Prices, the bank and the hardware id come from the core (v1/plans). The card number is typed only on the bank's own page.
import { $, $$, icon, esc, on, toast, sheet, calm } from '../core/lib.js';
import { btn } from '../core/page.js';
import { host, api } from '../core/host.js';
import { openUrl } from '../core/actions.js';
import { session, v1, refresh } from '../core/session.js';

const BOTH = ['3 пристрої із синхронізацією', 'Керування комп’ютером з телефона'];
/** The same promises as on the site (site/main.js). */
export const PLANS = [
  { id: 'pro', name: 'Про', usd: 5, view: 'lis', c: '#a9cf9a', who: 'Для щоденних справ', has: ['100 завдань ШІ на місяць', 'Швидка модель', '1 комп’ютер'], no: ['Без синхронізації', 'Без керування з телефона'] },
  { id: 'max', name: 'Макс', usd: 10, view: 'siayvo', c: '#8fd9bd', who: 'Для роботи й навчання', has: ['200 завдань ШІ на місяць', '40 із них на розумній моделі', ...BOTH], no: [] },
  { id: 'ultra', name: 'Ультра', usd: 20, view: 'nich', c: '#bba0dc', who: 'Без урізань', has: ['Завдання ШІ без місячного ліміту', 'Розумна модель, коли вона потрібна', ...BOTH, 'Нові можливості першим'], no: [] },
];
/** For now everyone has Ультра for free and nothing is sold. Set to false when paying starts. */
export const FREE_NOW = true;
/** The tariff that is switched on for this account (bought, or set by the admin); '' for none. */
const own = () => (session.signed && session.me?.plan.active ? session.me.plan.title : '');
/** What limits apply now: the account's own tariff wins over «free for everyone». */
export const tier = () => own() || (FREE_NOW ? 'Ультра' : '');
/** AI tasks a month. */
export const TASKS = { 'Про': 100, 'Макс': 200 };
const day = (ms) => new Date(ms).toLocaleDateString('uk', { day: 'numeric', month: 'long' });
const uah = (kop) => `${(kop / 100).toLocaleString('uk')} грн`;
const spell = (id) => id.slice(0, 12).toUpperCase().match(/.{4}/g).join('-');
const KIND = { tpm: 'Ключ у чипі TPM цього комп’ютера, дістати його звідти не можна', phone: 'Ключ у захищеному сховищі телефона, дістати його звідти не можна', soft: 'Чипа TPM не видно, тому ключ береже Windows' };

/** Fills `box` with the present tariff. Returns a function that stops listening. */
export function mountPlans(box) {
  const now = () => (own() ? session.me.plan : null);
  function draw() {
    const have = now() || (FREE_NOW ? { title: 'Ультра', gift: true } : null), p = PLANS.find((x) => x.name === have?.title);
    box.innerHTML = `<button type="button" class="tariff" style="--c:${p?.c || 'var(--p)'};background-image:url('scenes/${p?.view || 'hory'}.svg')"><span><small>Тариф</small><b>${esc(have?.title || 'Безкоштовний')}</b><em>${have?.gift ? 'зараз безкоштовно для всіх' : have?.until ? `діє до ${day(have.until * 1000)}` : 'обери свій, від $5 на місяць'}</em></span><i>${have ? 'Змінити тариф' : 'Обрати тариф'}${icon('chevron-right', 18)}</i></button>`;
    $('.tariff', box).onclick = () => choose();
    if (session.signed && session.me?.admin) admin();
  }
  /* Only for the admin: switch the own tariff to try how each one works. The server refuses everybody else. */
  function admin() {
    box.insertAdjacentHTML('beforeend', `<div class="box"><small class="muted">Ти розробник Skynet. Тест тарифів бачиш лише ти</small><div class="chips-row">${[...PLANS.map((x) => x.name), ''].map((n) => `<button type="button" class="btn${own() === n ? ' main' : ''}" data-tier="${n}">${n || 'Як у всіх'}</button>`).join('')}</div></div>`);
    $$('[data-tier]', box).forEach((x) => { x.onclick = async () => {
      x.disabled = true;
      try { await v1('tariff', { plan: x.dataset.tier }); await refresh(); toast(x.dataset.tier ? `Увімкнено тариф «${x.dataset.tier}»` : 'Тестовий тариф вимкнено'); } catch (e) { toast(e.message); x.disabled = false; }
    }; });
  }
  draw();
  return on('session', draw);
}

function choose() {
  sheet('Обери тариф', async (b, close) => {
    b.closest('dialog').classList.add('plans');
    let d = { open: false, plans: {}, sub: null, device: { id: '' } };
    const cards = (busy) => {
      const mine = tier();
      b.innerHTML = `${FREE_NOW ? '<p class="muted">Зараз Ультра безкоштовна для всіх, платити нічого не треба.</p>' : ''}<div class="passes">${PLANS.map((p) => {
        const on_ = FREE_NOW || own() ? p.name === mine : d.sub?.plan === p.id, price = d.plans[p.id], gift = FREE_NOW && on_, sale = d.open && !FREE_NOW;
        return `<article class="pcard${mine === p.name ? ' on' : ''}" style="--c:${p.c}"><div class="face" style="background-image:url('scenes/${p.view}.svg')"><h3>${p.name}</h3><p>${p.who}</p><strong>${gift ? `$0<small>замість $${p.usd}<br>поки що всім</small>` : `$${p.usd}<small>на місяць${price ? `<br>${uah(price.amount)}` : ''}</small>`}</strong></div>
          <ul>${p.has.map((x) => `<li>${icon('check', 16, 2.4)}${x}</li>`).join('')}${p.no.map((x) => `<li class="no">${icon('minus', 16, 2.4)}${x}</li>`).join('')}</ul>
          <button type="button" class="btn${sale && !on_ ? ' main' : ''}" data-plan="${p.id}" ${!sale || on_ ? 'disabled' : ''}>${on_ ? 'Твій тариф' : FREE_NOW ? 'Уже є в Ультрі' : busy ? 'Дивлюсь…' : d.open ? (d.sub ? 'Перейти' : 'Обрати') : 'Скоро в продажу'}</button></article>`;
      }).join('')}</div>
        ${d.sub ? `<div class="row"><span>Наступна оплата<small>${uah(d.sub.amount)}, ${day(d.sub.next)}</small></span>${btn('Скасувати підписку', 'x', 'data-stop')}</div>` : ''}
        ${d.problem ? `<p class="err">${esc(d.problem)}</p>` : ''}
        ${d.device.id ? `<p class="hwid">${icon('shield', 18)}<span>ID цього пристрою: <b>${spell(d.device.id)}</b><small>${KIND[d.device.kind] || ''}</small></span></p>` : ''}`;
      const at = $('.pcard.on', b) || $$('.pcard', b)[1]; // on a phone the cards are swiped: the person's own one first
      requestAnimationFrame(() => { at.parentElement.scrollLeft = at.offsetLeft - at.parentElement.offsetLeft - (at.parentElement.clientWidth - at.clientWidth) / 2; }); // once the sheet is laid out
    };
    cards(true);
    if (host.real && session.signed) try { d = { ...d, ...await v1('plans') }; } catch { /* an account without the cloud: nothing to sell there */ }
    if (!b.isConnected) return;
    cards(false);
    b.onclick = (e) => {
      const x = e.target.closest('[data-plan],[data-stop]'); if (!x || x.disabled) return;
      close();
      if (x.dataset.plan) pay(PLANS.find((p) => p.id === x.dataset.plan), d); else stop(d.sub);
    };
  });
}

function pay(p, d) {
  sheet(`Тариф «${p.name}»`, (b, close) => {
    b.innerHTML = `<div class="paying" style="--c:${p.c}"><strong>${uah(d.plans[p.id].amount)}</strong><p>щомісяця, поки не скасуєш${d.sub ? '. Попередню підписку зупиню, а невикористані дні врахую' : ''}</p>
      <div class="slide"><span>Потягни, щоб оплатити →</span><input type="range" min="0" max="100" value="0" aria-label="Потягни до кінця, щоб перейти до оплати"></div><p class="muted">Картку вводиш на сторінці monobank. SkyNet її не бачить.</p><p class="err" role="alert"></p></div>`;
    const s = $('input', b);
    s.onchange = () => { if (!s.disabled) s.value = 0; };
    s.oninput = async () => {
      if (s.disabled || +s.value < 96) return;
      s.disabled = true; s.value = 100; $('.slide span', b).textContent = 'Відкриваю…';
      try { const { url } = await v1('buy', { plan: p.id }); if (b.isConnected) waitPaid(b, close, p, url); }
      catch (e) { s.disabled = false; s.value = 0; $('.slide span', b).textContent = 'Потягни, щоб оплатити →'; $('.err', b).textContent = e.message; }
    };
  });
}

async function waitPaid(b, close, p, url) {
  openUrl(url);
  b.innerHTML = `<div class="paying"><div class="qr-spot"></div><p>${host.phone ? 'Заверши оплату на сторінці monobank.' : 'Заверши оплату в браузері або наведи камеру телефона на код.'} Тариф увімкнеться сам.</p>${btn('Відкрити ще раз', 'globe', 'data-again')}</div>`;
  $('[data-again]', b).onclick = () => openUrl(url);
  if (!host.phone) api(`/system/qr?text=${encodeURIComponent(url)}`).then(({ svg }) => { $('.qr-spot', b).innerHTML = `<img class="qr-code" alt="QR на сторінку оплати" src="data:image/svg+xml,${encodeURIComponent(svg)}">`; }, () => {});
  for (let i = 0; i < 240 && b.isConnected; i++) { // twenty minutes; later the tariff shows up by itself on the next look
    await new Promise((r) => setTimeout(r, 5000));
    if (!b.isConnected) return;
    const sub = await v1('plans').then((x) => x.sub, () => null);
    if (sub?.plan !== p.id) continue;
    await refresh();
    b.innerHTML = `<div class="paying done" style="--c:${p.c}"><i>${icon('check', 44, 2.6)}</i><strong>«${p.name}» твій</strong><p>Дякую! Усе вже ввімкнено.</p>${btn('Чудово', 'check', 'data-ok', true)}</div>`;
    $('[data-ok]', b).onclick = close;
    if (!calm()) $('.done i', b).animate([{ scale: 0 }, { scale: 1.2 }, { scale: 1 }], { duration: 600, easing: 'cubic-bezier(.2,.8,.2,1)' });
    return;
  }
}

function stop(sub) {
  sheet('Скасувати підписку?', (b, close) => {
    b.innerHTML = `<p>Гроші більше не списуватимуться. Тариф діятиме до ${day(sub.next)}.</p><p class="err" role="alert"></p><div class="chips-row">${btn('Скасувати підписку', 'x', 'data-yes')}${btn('Лишити', 'check', 'data-no', true)}</div>`;
    $('[data-no]', b).onclick = close;
    $('[data-yes]', b).onclick = async (e) => {
      const x = e.currentTarget; x.disabled = true;
      try { const { until } = await v1('unsubscribe', {}); close(); toast(`Скасовано. Тариф діє до ${day(until)}`); await refresh(); }
      catch (err) { x.disabled = false; $('.err', b).textContent = err.message; }
    };
  });
}
