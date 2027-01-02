// A tiny living picture of what a block does: shown when a person points at it in the list and above its settings.
// Only markup here, the movement is in flows.css; «Анімації» in the settings stops it like everything else.
import { icon, esc } from '../core/lib.js';

const win = (cls, inner = '') => `<b class="w ${cls}"><u></u><span>${inner}</span></b>`;
const bars = (n) => `<b class="bars">${'<i></i>'.repeat(n)}</b>`;
const lines = '<i></i><i></i><i></i>';

const ART = {
  window: (t) => win('pop', t), close: (t) => win('gone', t) + '<b class="cur"></b>', front: (t) => win('behind') + win('ahead', t), grow: (t) => win('grow', t), shrink: (t) => win('shrink', t) + '<b class="bar"></b>',
  wait: () => '<b class="clock"><i></i><u></u></b>',
  volume: () => `<b class="big">${icon('volume-2', 34)}</b>${bars(12)}`, mute: () => `<b class="big hush">${icon('volume-x', 40)}</b>`,
  music: () => `<b class="disc"></b>${bars(9)}`, pause: () => `<b class="disc still"></b><b class="big">${icon('pause', 30)}</b>`,
  video: (t) => win('film', `${icon('play', 24)}<em>${t}</em>`), type: (t) => win('typed', `<em>${t || 'Привіт'}</em>`),
  bright: () => win('lit', icon('sun', 30)), warm: () => win('amber', icon('sun-dim', 30)), shot: () => win('flash', icon('camera', 26)), off: () => win('dark', icon('moon', 26)),
  result: () => `<b class="card">${lines}</b>`, clean: () => `<b class="dust">${'<i></i>'.repeat(6)}</b><b class="big">${icon('trash-2', 32)}</b>`,
  page: (t) => win('load', `<em>${t || 'сайт'}</em><i></i><i></i>`), search: (t) => `<b class="find">${icon('search', 18)}<em>${t || '…'}</em></b><b class="card low">${lines}</b>`,
  weather: () => `<b class="big sky">${icon('cloud-sun', 44)}</b><b class="rain"><i></i><i></i><i></i></b>`,
  file: () => `<b class="paper">${lines}</b><b class="big">${icon('folder', 46)}</b>`, bell: (t) => `<b class="ping">${icon('bell', 20)}<em>${t || 'Нагадую'}</em></b>`,
  note: () => `<b class="card pen">${lines}</b>`, keys: (t) => String(t || 'ctrl+s').split('+').slice(0, 4).map((k, i) => `<b class="key" style="--i:${i}">${k.trim()}</b>`).join(''),
  click: (t) => `<b class="btnn">${t || 'OK'}</b><b class="cur"></b>`, speak: (t) => `<b class="say">${t || 'Все готово'}</b>${bars(5)}`,
  scene: () => win('hills', '<i></i><i></i>'), split: () => '<svg viewBox="0 0 200 90"><path d="M10 45H70C110 45 100 18 140 18H190M70 45C110 45 100 72 140 72H190"/><circle r="6"><animateMotion dur="1.8s" repeatCount="indefinite" path="M10 45H70C110 45 100 18 140 18H190"/></circle><circle r="6" class="b"><animateMotion dur="1.8s" begin="-.9s" repeatCount="indefinite" path="M10 45H70C110 45 100 72 140 72H190"/></circle></svg>',
  loop: () => '<svg viewBox="0 0 200 90"><path d="M100 12a33 33 0 1 1-.1 0"/><circle r="6"><animateMotion dur="1.6s" repeatCount="indefinite" path="M100 12a33 33 0 1 1-.1 0"/></circle></svg>',
};

/** `value`: the word to show inside (a program, a text); `v`: a level from 0 to 100. */
export function art(b, value = '', v = 60) {
  const t = esc(String(value).replace(/^https?:\/\//, '').replace(/\{\{.*?\}\}/g, '').slice(0, 18));
  return `<div class="fa fa-${b.art}" style="--v:${v}" aria-hidden="true">${ART[b.art] ? ART[b.art](t) : `<b class="big spark">${icon(b.icon, 40)}</b>`}</div>`;
}
