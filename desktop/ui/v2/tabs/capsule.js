// «Капсула часу»: the deeper it is buried, the later it opens. SkyNet also fills one of its own.
import { $, $$, icon, esc, store, uid, toast, on, plural, sheet, shrinkImage } from '../core/lib.js';
import { head, btn, mascot } from '../core/page.js';
import { log } from '../core/log.js';

const WHEN = [['Через тиждень', 7], ['Через місяць', 30], ['Через пів року', 182], ['Через рік', 365], ['Через 5 років', 1826]];
const all = () => store.get('capsules', []);
const left = (c) => Math.ceil((c.open - Date.now()) / 864e5);
const MONTH = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];

/* ---------- what SkyNet itself puts away while you work ---------- */
const WORTH = ['check', 'workflow', 'flame', 'clapperboard', 'wand-sparkles', 'house', 'pen-tool', 'gamepad-2', 'notebook-text'];
function collect() {
  const d = new Date(), id = `auto-${d.getFullYear()}-${d.getMonth()}`;
  const good = log.all().filter((e) => WORTH.includes(e.icon) && new Date(e.at).getMonth() === d.getMonth() && !/справа з плану|^Закопав/.test(e.text));
  if (!good.length) return;
  const seen = new Set(), moments = good.filter((e) => !seen.has(e.text) && seen.add(e.text)).slice(-12).map((e) => ({ at: e.at, text: e.text }));
  const list = all(), own = list.find((c) => c.id === id);
  if (store.get('no-auto', '') === id) return;
  if (own) { if (JSON.stringify(own.moments) === JSON.stringify(moments)) return; own.moments = moments; }
  else list.push({ id, title: `Моменти ${MONTH[d.getMonth()]}`, agent: true, text: '', photo: '', made: Date.now(), open: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(), moments });
  store.set('capsules', list);
}
on('log', collect);
setTimeout(collect, 0);

export const capsule = { mount(main) {
  let photo = '', voice = '', rec = null, alive = true, fresh = null;
  function draw() {
    const l = all().sort((a, b) => a.open - b.open), H = Math.max(460, l.length * 92 + 90);
    main.innerHTML = `<div class="page capsule-page ${fresh ? '' : 'enter'}">${head('Чим глибше закопав,<br>тим пізніше відкриється', 'Я теж тихо складаю сюди твої моменти, поки ми працюємо.')}
      <div class="put box"><h3>Що покласти?</h3><div class="kinds"><button type="button" data-c="letter">${icon('mail', 22)}Лист</button><button type="button" data-c="photo">${icon('image-plus', 22)}Фото</button><button type="button" data-c="voice">${icon(rec ? 'square' : 'mic', 22)}${rec ? 'Стоп' : 'Голос'}</button></div>${btn('Закопати', 'shovel', 'data-c="new"', true)}</div>
      <div class="ground" style="height:${H}px">${mascot(150)}${l.map((c, i) => `<button type="button" class="pod ${left(c) <= 0 ? 'ready' : ''} ${c.agent ? 'agent' : ''} ${c.id === fresh ? 'sink' : ''}" data-id="${c.id}" style="--x:${[46, 12, 56, 8, 34][i % 5]}%;--y:${46 + i * 92}px;--i:${i};--r:${[-7, 5, -3, 8, -5][i % 5]}deg"><i></i><span><b>${esc(c.title)}</b><small>${left(c) <= 0 ? 'Можна відкрити' : `через ${left(c)} ${plural(left(c), 'день', 'дні', 'днів')}`}${c.agent ? `, ${c.moments.length} ${plural(c.moments.length, 'момент', 'моменти', 'моментів')} від мене` : c.note ? `, ${esc(c.note)}` : ''}</small></span></button>`).join('') || '<p class="empty">Поки порожньо. Закопай першу капсулу.</p>'}</div></div>`;
  }
  function bury(focus) {
    sheet('Нова капсула', (b, close) => {
      b.innerHTML = `<form><input class="field" name="t" maxlength="40" required placeholder="Назва, наприклад «Коли здам сесію»" aria-label="Назва"><textarea class="field" name="x" rows="4" placeholder="Лист собі" aria-label="Лист"></textarea><label class="btn">${icon('image-plus', 18)}<span>${photo ? 'Фото додано' : 'Додати фото'}</span><input type="file" accept="image/*" hidden></label>${voice ? '<p class="muted">Голосовий запис додано</p>' : ''}<label class="lab">Коли відкрити<select class="field" name="d">${WHEN.map(([n, d]) => `<option value="${d}">${n}</option>`).join('')}</select></label><button class="btn main">Закопати</button></form>`;
      $('[type=file]', b).onchange = async (e) => { try { photo = await shrinkImage(e.target.files[0], 800); $('label.btn span', b).textContent = 'Фото додано'; } catch { toast('Це фото не відкрилося'); } };
      if (focus === 'letter') setTimeout(() => $('textarea', b).focus());
      $('form', b).onsubmit = (e) => {
        e.preventDefault(); const f = e.target, c = { id: uid(), title: f.t.value.trim(), text: f.x.value, photo, voice, made: Date.now(), open: Date.now() + f.d.value * 864e5 };
        if (!c.title) return;
        if (!store.set('capsules', [...all(), c])) return toast('Запис завеликий, капсула не збереглася');
        photo = voice = ''; fresh = c.id; close(); draw(); log.add('shovel', `Закопав капсулу «${c.title}»`);
      };
    });
  }
  async function record() {
    if (rec) { rec.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), parts = [], r = new MediaRecorder(stream);
      r.ondataavailable = (e) => parts.push(e.data);
      r.onstop = () => { clearTimeout(r.limit); stream.getTracks().forEach((t) => t.stop()); rec = null; const fr = new FileReader(); fr.onload = () => { voice = fr.result; if (alive) { draw(); bury(); } }; fr.readAsDataURL(new Blob(parts, { type: r.mimeType })); };
      r.limit = setTimeout(() => r.state === 'recording' && r.stop(), 60e3);
      r.start(); rec = r;
      if (!alive) return r.stop();
      draw(); toast('Записую. Натисни «Стоп», коли закінчиш');
    } catch { toast('Мікрофон тут недоступний'); }
  }
  const file = document.createElement('input'); file.type = 'file'; file.accept = 'image/*';
  file.onchange = async () => { if (!file.files[0]) return; try { photo = await shrinkImage(file.files[0], 800); bury(); } catch { toast('Це фото не відкрилося'); } file.value = ''; };
  main.onclick = (e) => {
    const k = e.target.closest('[data-c]')?.dataset.c;
    if (k === 'photo') return file.click();
    if (k === 'voice') return record();
    if (k) return bury(k);
    const id = e.target.closest('[data-id]')?.dataset.id; if (!id) return;
    const c = all().find((x) => x.id === id); if (!c) return;
    sheet(c.title, (b, close) => {
      const d = (t) => new Date(t).toLocaleDateString('uk', { day: 'numeric', month: 'long', year: 'numeric' });
      const inside = c.agent ? `<p class="muted">Ось що я вже поклав. Решту допишу сам.</p><ul class="moments">${c.moments.map((m) => `<li><small>${new Date(m.at).toLocaleDateString('uk', { day: 'numeric', month: 'short' })}</small>${esc(m.text)}</li>`).join('')}</ul>` : '';
      b.innerHTML = `${left(c) > 0 ? `<p>Відкриється ${d(c.open)}.</p>${inside}` : `<p class="muted">Закопано ${d(c.made)}</p>${inside || `<p class="letter">${esc(c.text) || '(без тексту)'}</p>`}${c.photo ? `<img class="png" src="${c.photo}" alt="Фото з капсули">` : ''}${c.voice ? `<audio controls src="${c.voice}"></audio>` : ''}`}<button type="button" class="btn">${icon('trash-2', 17)}Прибрати капсулу</button>`;
      $('.btn', b).onclick = () => { if (c.agent) store.set('no-auto', c.id); store.set('capsules', all().filter((x) => x.id !== id)); close(); draw(); toast('Капсулу прибрано', { label: 'Повернути', run: () => { if (c.agent) store.set('no-auto', ''); store.set('capsules', [...all(), c]); if (alive) draw(); } }); };
    });
  };
  draw(); fresh = 'none';
  const offs = [on('log', () => setTimeout(() => alive && draw(), 0)), on('capsules', draw)];
  return () => { alive = false; offs.forEach((f) => f()); rec?.stop(); main.onclick = null; };
} };
