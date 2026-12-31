// «Це ти?»: the handle is pulled onto the number that the other device shows. One movement: a press by accident lets nobody in.
import { $, $$, icon, calm } from './lib.js';

export const pullHtml = (choices) => `<div class="pull"><div class="pull-to">${choices.map((n) => `<button type="button" data-n="${n}" aria-label="Впустити, число ${n}">${n}</button>`).join('')}</div>
  <div class="pull-from"><i></i><span class="pull-puck">${icon('shield', 27, 2)}</span></div><p class="muted">Потягни щит на число з його екрана</p></div>`;

/** First «is it you», then the number, as with Google. `yes` runs after the first answer (a finger on the phone may stop it); done(number) and no() end the question.
    Returns what sends the shield back. */
export function itsYou(root, choices, { yes = async () => true, no, done }) {
  root.innerHTML = `<div class="its"><button type="button" class="btn main" data-yes>${icon('check', 19)}Так, це я</button><button type="button" class="btn" data-no>Ні, це не я</button></div>`;
  let back = () => {};
  root.onclick = async (e) => {
    if (e.target.closest('[data-no]')) return no();
    const y = e.target.closest('[data-yes]'); if (!y || y.disabled) return;
    y.disabled = true;
    if (!await yes()) { y.disabled = false; return; }
    root.innerHTML = `${pullHtml(choices)}<button type="button" class="its-no" data-no>Це не я</button>`;
    back = pull(root, done);
  };
  return () => back();
}

/** Calls done(number) once the handle lies on a number. Returns what sends it back. */
export function pull(root, done) {
  const box = $('.pull', root), puck = $('.pull-puck', box), spots = $$('[data-n]', box);
  let from = null, on = null, busy = false;
  const put = (x, y) => { puck.style.translate = `${x}px ${y}px`; };
  const mid = (el) => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const rest = () => { const [x, y] = mid(puck.parentElement); return [x, y]; };
  const mark = (s) => { if (s === on) return; on = s; spots.forEach((x) => x.classList.toggle('on', x === s)); if (s) navigator.vibrate?.(8); };
  const back = () => { busy = false; from = null; box.classList.remove('held', 'busy'); box.classList.add('ease'); mark(null); put(0, 0); };
  const take = (s) => { const [x, y] = rest(), [a, b] = mid(s); busy = true; mark(s); box.classList.add('ease', 'busy'); box.classList.remove('held'); put(a - x, b - y); setTimeout(() => done(+s.dataset.n), calm() ? 0 : 260); };
  puck.onpointerdown = (e) => { if (busy) return; from = [e.clientX, e.clientY]; puck.setPointerCapture(e.pointerId); box.classList.add('held'); box.classList.remove('ease'); };
  puck.onpointermove = (e) => {
    if (!from || busy) return;
    put(e.clientX - from[0], e.clientY - from[1]);
    mark(spots.find((s) => { const [x, y] = mid(s); return Math.hypot(x - e.clientX, y - e.clientY) < s.offsetWidth / 2 + 10; }) || null);
  };
  puck.onpointerup = () => { if (!from || busy) return; from = null; if (on) take(on); else back(); };
  puck.onpointercancel = () => { if (!busy) back(); };
  // a keyboard or a screen reader has nothing to pull with; a finger that only taps is shown what to do
  box.addEventListener('click', (e) => {
    const s = e.target.closest('[data-n]'); if (!s || busy) return;
    if (!e.detail) take(s);
    else if (!calm()) puck.animate([0, -16, 0, -8, 0].map((y) => ({ transform: `translateY(${y}px)` })), { duration: 620, easing: 'ease-out' });
  });
  return back;
}
