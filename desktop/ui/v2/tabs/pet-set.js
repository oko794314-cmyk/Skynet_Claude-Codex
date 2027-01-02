// The mascot's own page in the settings: what it is called, how it lives on the screen, its moves to try and what makes it move.
import { icon, esc, emit, calm, $, $$ } from '../core/lib.js';
import { glide } from '../core/page.js';
import { pref, setPref } from '../core/prefs.js';
import { MOVES, movesNow, WHEN, petMove } from '../core/pet.js';
import { openTab } from '../core/shell.js';

const SIZE = { s: .78, m: .92, l: 1.06 };
let one = null; // {canvas host, view}: a single model, kept while the settings are open

export function petBoard(box) {
  let back = 0, hush = 0;
  const spots = new Map();
  const row = (name, hint, ctl) => `<div class="set"><span><b>${name}</b>${hint ? `<small>${hint}</small>` : ''}</span><div class="ctl">${ctl}</div></div>`;
  const sw = (key, on, name) => `<label class="sw"><input type="checkbox" data-p="${key}" aria-label="${name}" ${on ? 'checked' : ''}><i></i></label>`;
  const rules = () => pref('petRules');

  function side() {
    return `<label class="lab">Ім’я<input class="field qname" maxlength="20" data-petname value="${esc(pref('petName'))}"></label>
      <div>${row('Живе на екрані', 'Поверх усіх програм', sw('pet', pref('pet'), 'Живе на екрані'))}
      ${row('Гуляє', 'Порталами і по вікнах', sw('walk', !pref('petStay'), 'Гуляє'))}
      ${row('Підказує', 'Про справи й результат, питає дозволу', sw('petTalk', pref('petTalk'), 'Підказує'))}
      ${row('Клік відкриває меню', 'Подвійний: рядок «Спитати»', sw('petMenu', pref('petMenu'), 'Клік відкриває меню'))}
      ${row('Розмір', '', `<div class="seg">${[['s', 'Малий'], ['m', 'Звичний'], ['l', 'Великий']].map(([v, n]) => `<button type="button" data-size="${v}" aria-pressed="${pref('petSize') === v}">${n}</button>`).join('')}</div>`)}</div>`;
  }
  const opts = (of, now, taken = []) => Object.entries(of).filter(([id]) => id === now || !taken.includes(id)).map(([id, n]) => `<option value="${id}" ${id === now ? 'selected' : ''}>${Array.isArray(n) ? n[0] : n}</option>`).join('');
  function when() {
    const taken = rules().map((r) => r[0]), left = Object.keys(WHEN).filter((k) => !taken.includes(k));
    return `${rules().map(([on, move], i) => `<div class="pwhen"><select class="field" data-w="${i}" data-n="0" aria-label="Подія">${opts(WHEN, on, taken)}</select>${icon('arrow-right', 18)}<select class="field" data-w="${i}" data-n="1" aria-label="Рух">${opts(movesNow(move), move)}</select><button type="button" class="round" data-off="${i}" aria-label="Прибрати: ${WHEN[on]}">${icon('x', 18)}</button></div>`).join('')}
      ${left.length ? `<button type="button" class="btn" data-when="${left[0]}">${icon('plus', 18)}Додати реакцію</button>` : ''}`;
  }
  const parts = () => { $('.pside', box).innerHTML = side(); $('.pwhens', box).innerHTML = when(); glide($$('.seg', box), spots); fit(); };
  const fit = () => { if (one) one.host.style.scale = SIZE[pref('petSize')]; $('.pstage', box)?.classList.toggle('off', !pref('pet')); };

  function say(text) {
    const s = $('.psay', box); if (!s) return;
    s.textContent = text; s.classList.add('on'); clearTimeout(hush); hush = setTimeout(() => s.classList.remove('on'), 2600);
  }
  function show(move) {
    petMove(move); // the one on the desktop does it too
    if (!one?.view) return;
    one.view.play(move); clearTimeout(back); back = setTimeout(() => one?.view.play('idle'), MOVES[move][1]);
  }
  async function wake() {
    const stage = $('.pstage', box);
    if (!one) {
      const host = document.createElement('div'); host.className = 'pmodel'; one = { host, view: null };
      try {
        const { createMascot } = await import('../../mascot/mascot.js');
        if (!box.isConnected) { one = null; return; }
        stage.prepend(host);
        one.view = createMascot(host, { quality: 'tiny', shadow: true, followPointer: !calm(), maxFps: 30, pixelRatio: 2 });
      } catch { host.remove(); one = null; stage.classList.add('flat'); return; } // no WebGL: the page works without the picture
      const gone = setInterval(() => { if (one && !one.host.isConnected) { clearInterval(gone); one.view?.dispose(); one = null; } }, 1500);
    } else stage.prepend(one.host);
    if (one.view) Object.assign(one.view.view, { zoom: .76, y: 7 }); // room for the hat, the moon on its staff and the palm
    fit(); show('wave');
  }
  box.innerHTML = `<div class="qtwo pet-two"><div><div class="pstage"><div class="psay" role="status"></div></div>
      <div class="pmoves">${Object.entries(movesNow()).map(([id, m]) => `<button type="button" class="chip" data-move="${id}">${m[0]}</button>`).join('')}</div></div>
    <div class="qcard pside"></div></div>
    <h3>Коли щось стається</h3><div class="pwhens"></div>
    <p class="muted">Хочеш рух на кнопку? <button type="button" class="linkish" data-own>Зроби свою дію</button></p>`;
  parts(); wake();

  box.onclick = (e) => {
    e.stopPropagation(); // the button may be redrawn by now, and the settings around would not know it was from here
    const b = e.target.closest('button');
    if (!b) { if (e.target.closest('.pmodel')) { show('wave'); say(`Я ${pref('petName')}!`); } return; }
    const d = b.dataset;
    if (d.move) { show(d.move); say(MOVES[d.move][0]); }
    else if (d.size) { setPref('petSize', d.size); parts(); }
    else if (d.off) { setPref('petRules', rules().filter((_, i) => i !== +d.off)); parts(); }
    else if (d.when) { setPref('petRules', [...rules(), [d.when, 'wave']]); parts(); }
    else if ('own' in d) { sessionStorage.setItem('sk-settings', 'quick'); sessionStorage.setItem('sk-quick', 'mine'); openTab('settings'); emit('settings-page'); }
  };
  box.onchange = (e) => {
    e.stopPropagation();
    const t = e.target, d = t.dataset;
    if (d.p) { if (d.p === 'walk') setPref('petStay', !t.checked); else setPref(d.p, t.checked); fit(); if (d.p === 'pet') say(t.checked ? 'Я тут!' : 'Піду відпочину'); }
    else if ('petname' in d) { setPref('petName', t.value.trim().slice(0, 20) || 'Скай'); t.value = pref('petName'); say(`Тепер я ${pref('petName')}`); show('wave'); }
    else if (d.w) { setPref('petRules', rules().map((r, i) => (i === +d.w ? (d.n === '0' ? [t.value, r[1]] : [r[0], t.value]) : r))); if (d.n === '1') show(t.value); else parts(); }
  };
}
