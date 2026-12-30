// «Оформити профіль»: avatar, banner, name, username, a line about oneself, the ribbon and a song, with the result on top.
// Nothing changes until «Зберегти».
import { $, $$, icon, esc, sheet, toast, store, clamp } from '../core/lib.js';
import { btn } from '../core/page.js';
import { SCENES } from '../core/scene.js';
import { FACES, drawFace } from '../core/faces.js';
import { music } from '../core/music.js';
import { host } from '../core/host.js';
import { profile, cleanNick, NICK } from '../core/profile.js';

const RIBBON = ['#bba0dc', '#f0b486', '#a9cf9a', '#a9cbea', '#f0a3b8', '#8fd9bd'];
export const bannerOf = (p) => (p.banner ? `url("${p.banner}")` : `url("scenes/${Object.hasOwn(SCENES, p.back) ? p.back : 'dyuny'}.svg")`);
export const noteOf = (s, size = 38) => `<i ${s.cover ? `style="background-image:url('${esc(s.cover)}')"` : ''}>${s.cover ? '' : icon('music', size / 2)}</i>`;

function pickFile() {
  return new Promise((res) => {
    const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*';
    f.onchange = () => res(f.files[0] || null); f.oncancel = () => res(null);
    f.click();
  });
}
/** The person moves and enlarges their picture in a frame. Resolves with a JPEG data URL, or null. */
async function crop(title, w, h, round) {
  const file = await pickFile(); if (!file) return null;
  let pic; try { pic = await createImageBitmap(file); } catch { toast('Це фото не відкрилося. Спробуй JPG або PNG'); return null; }
  return new Promise((res) => {
    let out = null;
    sheet(title, (b, close) => {
      b.innerHTML = `<div class="crop ${round ? 'round-crop' : ''}"><canvas width="${w}" height="${h}" tabindex="0" aria-label="Фото. Стрілки рухають його в рамці"></canvas></div><label class="crop-zoom">${icon('image', 16)}<input type="range" min="100" max="400" value="100" aria-label="Збільшити">${icon('image', 24)}</label><p class="muted">Тягни фото, щоб вибрати потрібне місце.</p>${btn('Готово', 'check', 'data-ok', true)}`;
      const c = $('canvas', b), g = c.getContext('2d'), z = $('input', b), least = Math.max(w / pic.width, h / pic.height);
      let k = least, x = (w - pic.width * k) / 2, y = (h - pic.height * k) / 2;
      const draw = () => {
        x = clamp(x, w - pic.width * k, 0); y = clamp(y, h - pic.height * k, 0);
        g.fillStyle = '#17120f'; g.fillRect(0, 0, w, h); g.drawImage(pic, x, y, pic.width * k, pic.height * k);
        z.style.setProperty('--v', `${(z.value - 100) / 3}%`);
      };
      const zoom = (to) => { z.value = to; const n = least * z.value / 100; x = w / 2 - (w / 2 - x) * n / k; y = h / 2 - (h / 2 - y) * n / k; k = n; draw(); };
      z.oninput = () => zoom(+z.value);
      c.onwheel = (e) => { e.preventDefault(); zoom(+z.value - Math.sign(e.deltaY) * 12); };
      c.onpointerdown = (e) => {
        c.setPointerCapture(e.pointerId); let px = e.clientX, py = e.clientY; const s = w / c.clientWidth;
        c.onpointermove = (m) => { x += (m.clientX - px) * s; y += (m.clientY - py) * s; px = m.clientX; py = m.clientY; draw(); };
        c.onpointerup = c.onpointercancel = () => { c.onpointermove = null; };
      };
      c.onkeydown = (e) => { const d = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key]; if (d) { e.preventDefault(); x += d[0]; y += d[1]; draw(); } };
      $('[data-ok]', b).onclick = () => { out = c.toDataURL('image/jpeg', .86); close(); };
      b.closest('dialog').addEventListener('close', () => { pic.close(); res(out); });
      draw();
    });
  });
}
/** One of the island's little ones as an avatar: a picture, because every device and the account keep pictures. */
async function faceAvatar(id, colour) {
  const img = new Image();
  img.src = `data:image/svg+xml,${encodeURIComponent(drawFace(id).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="260" height="260" '))}`;
  await img.decode();
  const c = document.createElement('canvas'); c.width = c.height = 400;
  const g = c.getContext('2d'), back = g.createLinearGradient(0, 0, 0, 400);
  back.addColorStop(0, `${colour}`); back.addColorStop(1, '#241c2b');
  g.fillStyle = back; g.fillRect(0, 0, 400, 400); g.drawImage(img, 70, 70, 260, 260);
  return c.toDataURL('image/jpeg', .9);
}

/** What plays now, what is heard often, or a name typed by hand. Resolves with a song, or undefined when closed. */
function pickSong() {
  return new Promise((res) => {
    let out;
    sheet('Музика в профілі', (b, close) => {
      const now = music.now, list = [];
      const add = (s, note) => { if (s?.title && !list.some((x) => x.title === s.title && x.artist === (s.artist || ''))) list.push({ title: s.title, artist: s.artist || '', cover: /^data:image\//.test(s.cover || '') ? s.cover : '', note }); };
      const heard = [...store.get('heard', [])].sort((x, y) => y.n - x.n);
      if (now?.title && now.title !== 'Без назви') add({ ...now, cover: heard.find((s) => s.title === now.title)?.cover }, now.playing ? 'грає зараз' : 'на паузі');
      heard.slice(0, 8).forEach((s) => add(s, ''));
      b.innerHTML = `${list.map((s, i) => `<button type="button" class="pick song-pick" data-i="${i}">${noteOf(s)}<span><b>${esc(s.title)}</b><small>${esc([s.artist, s.note].filter(Boolean).join(' · '))}</small></span></button>`).join('')}
        <form><label class="lab">Або впиши сам<input class="field" name="title" maxlength="80" placeholder="Назва пісні" required></label><input class="field" name="artist" maxlength="60" placeholder="Виконавець" aria-label="Виконавець"><button class="btn main">Додати</button></form>`;
      const done = (s) => { out = s; close(); };
      b.onclick = (e) => { const x = e.target.closest('[data-i]'); if (x) { const { title, artist, cover } = list[x.dataset.i]; done({ title: title.slice(0, 80), artist: artist.slice(0, 60), cover }); } };
      $('form', b).onsubmit = (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); if (v.title.trim()) done({ title: v.title.trim(), artist: v.artist.trim(), cover: '' }); };
      b.closest('dialog').addEventListener('close', () => res(out));
    });
  });
}

export function editProfile() {
  const was = profile.get(), d = { ...was, name: was.name === 'Я' ? '' : was.name, nick: profile.nick };
  sheet('Оформити профіль', (b, close) => {
    b.closest('dialog').classList.add('pe');
    b.innerHTML = `<div class="pe-top"><div class="pe-ban"><button type="button" class="chip" data-x="banner">${icon('image', 16)}Свій банер</button></div><button type="button" class="ava" data-x="photo" aria-label="Поставити своє фото"><img alt=""><i>${icon('camera', 18)}</i></button><span><b></b><small></small></span></div>
      <h3>Банер</h3><div class="pe-line" data-g="back">${Object.entries(SCENES).map(([k, s]) => `<button type="button" class="pe-scene" data-back="${k}" aria-label="${s[0]}" title="${s[0]}" style="background-image:url('scenes/${k}.svg')"></button>`).join('')}</div>
      <h3>Аватар</h3><div class="pe-line avas"><button type="button" class="pe-face" data-x="photo" aria-label="Своє фото" title="Своє фото">${icon('image-plus', 22)}</button><button type="button" class="pe-face" data-x="plain" aria-label="Маскот" title="Маскот"><img src="mascot.webp" alt=""></button>${Object.entries(FACES).map(([k, f]) => `<button type="button" class="pe-face" data-face="${k}" aria-label="${f[0]}" title="${f[0]}">${drawFace(k)}</button>`).join('')}</div>
      <form><label class="lab">Ім’я<input class="field" name="name" maxlength="40" autocomplete="off" value="${esc(d.name)}"></label>
      <label class="lab">Юзернейм<span class="at"><em>@</em><input class="field" name="nick" maxlength="${NICK}" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(d.nick)}"></span></label>
      <label class="lab">Про себе<input class="field" name="bio" maxlength="60" autocomplete="off" value="${esc(d.bio)}"></label>
      <div class="lab">Музика<div class="pe-song"></div></div>
      <div class="lab">Стрічка<div class="pe-line ribbons">${RIBBON.map((c) => `<button type="button" class="ribbon" data-col="${c}" aria-label="Колір стрічки" style="--c:${c}"></button>`).join('')}</div></div>
      <p class="err" role="alert"></p><button class="btn main">Зберегти</button></form>`;
    const f = $('form', b), err = $('.err', b);
    const show = () => {
      $('.pe-ban', b).style.backgroundImage = bannerOf(d);
      $('.ava img', b).src = d.photo || 'mascot.webp'; $('.ava', b).style.setProperty('--c', d.colour);
      $('.pe-top b', b).textContent = f.name.value.trim() || 'Без імені'; $('.pe-top span small', b).textContent = f.nick.value ? `@${f.nick.value}` : '';
      $$('[data-back]', b).forEach((x) => x.setAttribute('aria-pressed', !d.banner && x.dataset.back === d.back));
      $$('[data-col]', b).forEach((x) => x.setAttribute('aria-pressed', x.dataset.col === d.colour));
    };
    const song = () => { $('.pe-song', b).innerHTML = d.song ? `${noteOf(d.song)}<span><b>${esc(d.song.title)}</b><small>${esc(d.song.artist)}</small></span><button type="button" class="round" data-x="nosong" aria-label="Прибрати музику">${icon('x', 17)}</button>` : btn('Додати пісню', 'music', 'data-x="song"'); };
    f.oninput = (e) => {
      if (e.target.name === 'nick') { const v = cleanNick(e.target.value); err.textContent = v === e.target.value ? '' : 'Лише латинські літери, цифри, крапка й підкреслення'; e.target.value = v; }
      show();
    };
    b.onclick = async (e) => {
      const x = e.target.closest('button'); if (!x) return;
      const { back, face, col, x: act } = x.dataset;
      if (back) { d.back = back; d.banner = ''; } else if (col) d.colour = col;
      else if (face) { try { d.photo = await faceAvatar(face, d.colour); } catch { toast('Не вдалося намалювати'); } }
      else if (act === 'plain') d.photo = '';
      else if (act === 'photo') { const p = await crop('Твоє фото', 400, 400, true); if (p) d.photo = p; }
      else if (act === 'banner') { const p = await crop('Твій банер', 1200, 600); if (p) d.banner = p; }
      else if (act === 'song') { const s = await pickSong(); if (s) d.song = s; song(); } else if (act === 'nosong') { d.song = null; song(); } else return;
      show();
    };
    f.onsubmit = (e) => {
      e.preventDefault();
      const name = f.name.value.trim(), nick = f.nick.value;
      if (!name) { err.textContent = 'Впиши ім’я'; f.name.focus(); return; }
      if (nick.length < 3) { err.textContent = 'Юзернейм має бути від 3 символів'; f.nick.focus(); return; }
      const next = { name, nick, bio: f.bio.value.trim(), photo: d.photo, banner: d.banner, back: d.back, colour: d.colour, song: d.song };
      const changed = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== was[k]));
      if (Object.keys(changed).length && !profile.set(changed)) { err.textContent = 'Не збереглося: фото завеликі'; return; }
      close(); toast('Профіль оновлено');
    };
    song(); show();
  });
}
