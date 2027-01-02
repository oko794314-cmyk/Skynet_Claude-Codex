// Backgrounds. Each scene brings its own accent colour and the hue of the panels, so nothing stays brown on a blue picture.
import { $, store, emit } from './lib.js';
import { shareTint } from './tint.js';

// name, accent, its light and dark end, hue and saturation of the panels
export const SCENES = {
  hory: ['Гори', '#F0B486', '#F8C79F', '#E79F6B', 28, 1], lis: ['Ліс', '#A9CF9A', '#C0DFB3', '#8DBB7C', 128, 0.7],
  more: ['Море', '#F2C79E', '#F9DABB', '#E3AE7C', 204, 0.95], siayvo: ['Сяйво', '#8FE0C2', '#ADEBD4', '#6CCBA8', 190, 0.95],
  misto: ['Місто', '#F0A3B8', '#F7BFCE', '#DE839C', 276, 0.8], nich: ['Ніч', '#C3B1F2', '#D6C9F8', '#A995E3', 250, 0.9],
  dyuny: ['Дюни', '#F0B486', '#F8C79F', '#E79F6B', 18, 1], snih: ['Сніг', '#A9CBEA', '#C3DCF3', '#87B1D8', 214, 0.95],
};
const DEFAULT = { name: 'hory', photo: '', motion: true, dim: 25 };
export let scene = { ...DEFAULT, ...store.get('scene', {}) };

function paint() {
  const bg = $('#bg'), [, p, p1, p2, h, sat] = SCENES[scene.name] || SCENES.hory, own = scene.name === 'photo' && scene.photo;
  const root = document.documentElement.style;
  root.setProperty('--p', p); root.setProperty('--p1', p1); root.setProperty('--p2', p2);
  root.setProperty('--h', h); root.setProperty('--sat', sat);
  shareTint({ p, p1, p2, h, sat });
  if (own) tintFrom(scene.photo);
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

/** A person's own photo gives the panels and buttons its own colour: the hue that there is most of. */
function tintFrom(src) {
  const img = new Image();
  img.onload = () => {
    if (scene.name !== 'photo' || scene.photo !== src) return;
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    c.width = c.height = 32; g.drawImage(img, 0, 0, 32, 32);
    const d = g.getImageData(0, 0, 32, 32).data;
    let x = 0, y = 0, weight = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] / 255, gr = d[i + 1] / 255, b = d[i + 2] / 255, max = Math.max(r, gr, b), span = max - Math.min(r, gr, b);
      if (!span) continue;
      const hue = max === r ? (gr - b) / span : max === gr ? 2 + (b - r) / span : 4 + (r - gr) / span;
      x += Math.cos(hue * Math.PI / 3) * span; y += Math.sin(hue * Math.PI / 3) * span; weight += span;
    }
    const strong = weight ? Math.hypot(x, y) / weight : 0, root = document.documentElement.style;
    const h = weight ? Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360) : 28;
    const own = { p: `hsl(${h} 70% 74%)`, p1: `hsl(${h} 76% 81%)`, p2: `hsl(${h} 62% 66%)`, h, sat: (weight / 1024 < 0.06 ? 0.15 : Math.min(1, 0.4 + strong)).toFixed(2) };
    Object.entries(own).forEach(([k, v]) => root.setProperty(`--${k}`, v));
    shareTint(own);
  };
  img.src = src;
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
