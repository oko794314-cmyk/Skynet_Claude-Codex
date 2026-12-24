// The first opening: a name, a look and three things worth trying, so the person can start at once.
import { $, $$, esc, icon, store, sheet, emit } from './lib.js';
import { SCENES, scene, setScene } from './scene.js';
import { openTab } from './shell.js';
import { join } from '../tabs/cloud.js';
import { host } from './host.js';
import { pushProfile } from './session.js';

const TRY = host.phone ? [
  ['account', 'user-round', 'Створи акаунт', 'Чати й план будуть і тут, і на комп’ютері'],
  ['chat', 'message-square', 'Напиши Скайнету', 'Звичайними словами: нагадай, запиши, порадь'],
  ['morning', 'sun', 'Склади план дня', 'Я нагадаю, навіть коли додаток закритий'],
] : [
  ['chat', 'message-square', 'Напиши Скайнету', 'Звичайними словами: відкрий, знайди, нагадай'],
  ['showonce', 'clapperboard', 'Покажи раз', 'Зроби щось сам, а він повторить'],
  ['modes', 'sliders-horizontal', 'Увімкни режим', 'Гра, кіно, навчання одним дотиком'],
];

export function welcome() {
  // only a truly first opening: nothing has been arranged or named yet
  if (store.get('welcomed', false) || store.get('profile', null) || store.get('home', null)) return join();
  sheet('Привіт, я SkyNet', (b, close) => {
    b.innerHTML = `<form class="welcome"><label class="lab">Як тебе звати?<input class="field" name="n" maxlength="30" autocomplete="off" placeholder="Ім’я"></label>
      <div class="lab">Який фон подобається?<div class="scenes small">${Object.entries(SCENES).map(([k, s]) => `<button type="button" data-w="${k}" aria-pressed="${scene.name === k}" aria-label="${s[0]}" style="background-image:url('scenes/${k}.svg')"></button>`).join('')}</div></div>
      <div class="lab">З чого почати<div class="try">${TRY.map(([id, i, t, d], n) => `<button type="submit" class="pick" value="${id}" style="--i:${n}">${icon(i, 22)}<span><b>${esc(t)}</b><small>${esc(d)}</small></span></button>`).join('')}</div></div>
      <button type="submit" class="btn main" value="home">Почати</button></form>`;
    const f = $('form', b);
    f.onclick = (e) => { const w = e.target.closest('[data-w]'); if (w) { setScene({ name: w.dataset.w }); $$('[data-w]', f).forEach((x) => x.setAttribute('aria-pressed', x === w)); } };
    f.onsubmit = (e) => {
      e.preventDefault();
      const name = f.n.value.trim(), to = e.submitter?.value || 'home';
      if (name) { store.set('profile', { ...store.get('profile', {}), name }); emit('profile'); pushProfile(); }
      close(); openTab(to);
    };
    b.closest('dialog').addEventListener('close', () => { store.set('welcomed', true); join(); });
  });
}
