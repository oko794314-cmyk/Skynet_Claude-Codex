// Account → «Розхід»: how many tokens the models really spent (the core counts every answer).
import { $, $$, icon, esc, plural, dayKey, calm } from '../core/lib.js';
import { host, api } from '../core/host.js';

const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} млн` : n >= 1e3 ? `${Math.round(n / 1e3)} тис` : `${n}`);
const at = (back) => dayKey(new Date(Date.now() - back * 864e5));

/** In the browser there is no core, so the tab shows a clearly marked example. */
function sample() {
  const days = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [at(i), { input: 9000 + ((i * 7919) % 41000), output: 1200 + ((i * 3571) % 7000), requests: 3 + ((i * 13) % 17) }]));
  return { days, models: [{ model: 'gemini-3.1-pro', input: 410000, output: 61000, requests: 140 }, { model: 'qwen (на ноутбуці)', input: 120000, output: 22000, requests: 61 }] };
}

export async function mountSpend(box) {
  let u;
  try { u = host.real ? await api('/account/usage') : sample(); }
  catch (e) { box.innerHTML = `<h3>Розхід</h3><p class="muted">${esc(e.message)}</p>`; return; }
  const day = (b) => u.days[at(b)] || { input: 0, output: 0, requests: 0 };
  const sum = (n) => Array.from({ length: n }, (_, i) => day(i)).reduce((a, d) => ({ input: a.input + d.input, output: a.output + d.output, requests: a.requests + d.requests }), { input: 0, output: 0, requests: 0 });
  const bars = Array.from({ length: 14 }, (_, i) => 13 - i).map((back) => { const d = day(back), when = new Date(Date.now() - back * 864e5); return { d, total: d.input + d.output, n: when.getDate(), name: when.toLocaleDateString('uk', { day: 'numeric', month: 'long' }) }; });
  const max = Math.max(1, ...bars.map((b) => b.total)), month = sum(30), top = u.models[0] ? u.models[0].input + u.models[0].output : 1;
  box.innerHTML = `<h3>Розхід токенів</h3>
    <div class="stats">${[['сьогодні', 1], ['тиждень', 7], ['місяць', 30]].map(([n, k]) => { const s = sum(k); return `<div><b data-n="${s.input + s.output}">0</b><small>${n}</small></div>`; }).join('')}</div>
    <div class="spend" role="group" aria-label="Токени за 14 днів">${bars.map((b, i) => `<button type="button" data-i="${i}" style="--i:${i}" aria-label="${b.name}: ${short(b.total)}"><i style="height:${Math.max(4, b.total / max * 100)}%"><em style="height:${b.total ? b.d.output / b.total * 100 : 0}%"></em></i><span>${b.n}</span></button>`).join('')}</div>
    <p class="spend-say" aria-live="polite">Торкнись стовпчика, щоб побачити день. Темний верх це відповіді, світлий низ це запити.</p>
    <h3>Хто витрачав</h3>${u.models.slice(0, 6).map((m) => `<div class="model-row"><span>${esc(m.model)}</span><b>${short(m.input + m.output)}</b><i style="width:${Math.max(3, Math.round((m.input + m.output) / top * 100))}%"></i></div>`).join('') || '<p class="muted">Скайнет ще не витрачав токенів.</p>'}
    <p class="muted">${month.requests} ${plural(month.requests, 'відповідь', 'відповіді', 'відповідей')} за місяць${month.requests ? `, у середньому ${short(Math.round((month.input + month.output) / month.requests))} токенів на одну` : ''}.${host.real ? '' : ' Це приклад, справжні числа будуть у додатку.'}</p>`;
  $('.spend', box).onclick = (e) => {
    const b = e.target.closest('[data-i]'); if (!b) return;
    const x = bars[+b.dataset.i];
    $$('.spend button', box).forEach((n) => n.setAttribute('aria-pressed', n === b));
    $('.spend-say', box).textContent = `${x.name}: ${short(x.total)} токенів, ${x.d.requests} ${plural(x.d.requests, 'відповідь', 'відповіді', 'відповідей')}`;
  };
  // the three totals count up
  const t0 = performance.now(), nums = $$('[data-n]', box);
  const tick = (t) => { const k = calm() ? 1 : Math.min(1, (t - t0) / 700), e = 1 - (1 - k) ** 3; nums.forEach((n) => { n.textContent = short(Math.round(+n.dataset.n * e)); }); if (k < 1 && box.isConnected) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
