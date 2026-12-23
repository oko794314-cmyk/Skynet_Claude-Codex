// Backgrounds. Each scene brings its own accent colour, so buttons always match the picture.
import { $, store, emit } from './lib.js';

export const SCENES = {
  hory: ['Гори', '#F0B486', '#F8C79F', '#E79F6B'], lis: ['Ліс', '#A9CF9A', '#C0DFB3', '#8DBB7C'],
  more: ['Море', '#F2C79E', '#F9DABB', '#E3AE7C'], siayvo: ['Сяйво', '#8FE0C2', '#ADEBD4', '#6CCBA8'],
  misto: ['Місто', '#F0A3B8', '#F7BFCE', '#DE839C'], nich: ['Ніч', '#C3B1F2', '#D6C9F8', '#A995E3'],
  dyuny: ['Дюни', '#F0B486', '#F8C79F', '#E79F6B'], snih: ['Сніг', '#A9CBEA', '#C3DCF3', '#87B1D8'],
};
const DEFAULT = { name: 'hory', photo: '', motion: true, dim: 25 };
export let scene = { ...DEFAULT, ...store.get('scene', {}) };

function paint() {
  const bg = $('#bg'), [, p, p1, p2] = SCENES[scene.name] || SCENES.hory, own = scene.name === 'photo' && scene.photo;
  const root = document.documentElement.style;
  root.setProperty('--p', p); root.setProperty('--p1', p1); root.setProperty('--p2', p2);
  bg.dataset.scene = scene.name;
  bg.classList.toggle('still', !scene.motion);
  bg.style.setProperty('--dim-bg', (scene.dim || 0) / 100);
  const old = $('.pic', bg), pic = document.createElement('div');
  pic.className = own ? 'pic own' : 'pic';
  pic.style.backgroundImage = `url("${own ? scene.photo : new URL(`../scenes/${SCENES[scene.name] ? scene.name : 'hory'}.svg`, import.meta.url)}")`;
  bg.prepend(pic);
  if (old) { bg.insertBefore(old, pic.nextSibling); old.classList.add('gone'); setTimeout(() => old.remove(), 700); }
  // a handful of dots moved by CSS alone: no per-frame script, nothing runs while the window is hidden
  const snow = scene.name === 'snih';
  $('.dots', bg).innerHTML = Array.from({ length: snow ? 16 : 6 }, (_, i) =>
    `<i class="${snow ? 'fall' : 'twinkle'}" style="left:${(i * 37.7 + 5) % 100}%;top:${snow ? -4 : (i * 23.3 + 6) % 46}%;--s:${2 + (i % 3)}px;animation-delay:-${(i * 1.7) % 14}s;animation-duration:${snow ? 11 + (i % 7) : 4 + (i % 5)}s"></i>`).join('');
}

/** Returns false when a photo did not fit into storage; it still shows until the window is closed. */
export function setScene(patch) {
  scene = { ...scene, ...patch };
  if (Object.keys(patch).join() === 'dim') $('#bg').style.setProperty('--dim-bg', scene.dim / 100); else paint();
  emit('scene', scene);
  return store.set('scene', scene);
}
export function restoreScene(saved) { scene = { ...saved }; store.set('scene', scene); paint(); emit('scene', scene); }

export function startScene() {
  $('#bg').innerHTML = '<div class="dots"></div>';
  paint();
  let raf = 0;
  addEventListener('pointermove', (e) => {
    if (!scene.motion || e.pointerType === 'touch' || raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      $('#bg').style.setProperty('--mx', (e.clientX / innerWidth - 0.5).toFixed(3));
      $('#bg').style.setProperty('--my', (e.clientY / innerHeight - 0.5).toFixed(3));
    });
  }, { passive: true });
  document.addEventListener('visibilitychange', () => $('#bg').classList.toggle('paused', document.hidden));
}
