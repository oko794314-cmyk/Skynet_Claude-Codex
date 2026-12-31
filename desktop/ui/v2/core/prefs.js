// Every choice the person can make about the app: one list of defaults, one place that applies them.
import { store, emit, on } from './lib.js';

export const DEFAULTS = {
  accent: '', // '' = follows the background
  textSize: 100, // %
  motion: 'full', // full | less | off
  glass: 80, // how solid the side panel is, %
  dots: true, // stars and snow on the background
  sideRight: false, sideOrder: [], sideHidden: [],
  start: 'last', // which tab opens first
  deskIsle: true, stay: true, isle: true, isleClock: true, isleWeather: true, isleBattery: true, isleSeconds: false,
  hotkeys: true,
  voice: 'male', // the core's Ukrainian voice
  beeps: true, reminders: true, quietFrom: '', quietTo: '',
  enterSends: true, chatSize: 16, chatWidth: 'normal', chatTimes: false, readAloud: false,
  hour12: false, weekStart: 1,
  musicSelf: false, // may music start without a question: with a mode, with a game
  musicTab: false, // songs go to the SoundCloud tab of the person's browser instead of the player inside
  learnMe: true, // Skynet quietly writes down lasting facts the person says about themselves
  proactive: true, // Skynet speaks first: the day's brief, a habit, what is left in the evening
  isleShapes: true, isleEyes: true, isleSize: 'normal',
  isleFace: 'sky', isleColor: 'app', isleLiquid: true, isleFull: true, isleGames: false, isleMini: true, isleLyrics: true, isleTab: 'home',
  isleHome: { blocks: ['player', 'clips', 'volume', 'apps'], tiles: ['area', 'screen', 'read', 'pick', 'plain', 'rec', 'zone', 'dictate'] }, // what is on the island's own Home
  pet: true, petTalk: true, petStay: false, petSize: 'm', petMenu: true, petName: 'Скай', // the mascot on the desktop
  petRules: [['flow', 'celebrate'], ['music', 'dance'], ['think', 'work'], ['idle', 'sleep']], // what happens -> its move (core/pet.js)
  snow: 'winter', snowAmount: 'normal', snowOver: true, snowPlay: true, // New Year snow over the whole screen (core/snow.js)
  pcLive: true, // the phone shows the computer's screen as it moves (mobile/web/phone/pc.js)
  toys: true, // lights and toys on Home of the phone (mobile/web/phone/winter.js)
  lockAfter: 5, privacyBlur: false, tabAnim: 'rise',
  clicks: 'soft', clickVol: 100, autoScene: false, chatChime: false, breakEvery: 0, greet: false, remindBefore: 0,
};
/** Choices that take one of a few values; the agent reads them to know what it may set. */
export const CHOICES = { lockAfter: [0, 1, 5, 15, 60], tabAnim: ['rise', 'slide', 'zoom', 'drop'], clicks: ['soft', 'launch', 'velvet', 'bubble', 'key', 'switch', 'glass', 'wood', 'drop', 'off'], clickVol: [60, 100, 160], motion: ['full', 'less', 'off'], textSize: [90, 100, 110, 125], chatWidth: ['normal', 'wide'], isleSize: ['small', 'normal', 'big'], isleFace: ['sky', 'eyes', 'moon', 'owl', 'shroom', 'cactus', 'lamp', 'cloud'], isleColor: ['app', 'black', 'plum', 'sea', 'forest', 'wine', 'light'], isleTab: ['home', 'last'], petSize: ['s', 'm', 'l'], breakEvery: [0, 25, 45, 60], remindBefore: [0, 5, 10, 30], snow: ['off', 'winter', 'always'], snowAmount: ['light', 'normal', 'storm'] };
let all = { ...DEFAULTS, ...store.get('prefs', {}) };

export const pref = (k) => all[k];
export function setPref(k, v) {
  all = { ...all, [k]: v };
  store.set('prefs', all);
  apply();
  emit('prefs', k);
  if (k === 'sideOrder' || k === 'sideHidden' || k === 'sideRight') emit('side');
}
/** The choices came from the person's account. */
export function reloadPrefs() {
  all = { ...DEFAULTS, ...store.get('prefs', {}) };
  apply();
  emit('prefs', '*');
  emit('side');
}
export function resetPrefs() {
  all = { ...DEFAULTS };
  store.set('prefs', all);
  apply();
  emit('prefs', '*');
  emit('side');
}

/** Is now inside the person's quiet hours? */
export function sleeping(d = new Date()) {
  const { quietFrom: a, quietTo: b } = all;
  if (!a || !b || a === b) return false;
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return a < b ? hm >= a && hm < b : hm >= a || hm < b;
}

const mix = (hex, to, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k) + to * k).toString(16).padStart(2, '0')).join('');

export function apply() {
  const root = document.documentElement, body = document.body;
  if (all.accent) { // over the scene's own colour
    root.style.setProperty('--p', all.accent);
    root.style.setProperty('--p1', mix(all.accent, 255, 0.25));
    root.style.setProperty('--p2', mix(all.accent, 0, 0.1));
  }
  root.style.zoom = all.textSize === 100 ? '' : all.textSize / 100;
  root.style.setProperty('--zoom', all.textSize / 100);
  root.style.setProperty('--glass', all.glass / 100);
  root.style.setProperty('--chat-size', `${all.chatSize}px`);
  body.classList.toggle('side-right', all.sideRight);
  body.classList.toggle('motion-less', all.motion === 'less');
  body.classList.toggle('motion-off', all.motion === 'off');
  body.dataset.anim = all.tabAnim;
  body.classList.toggle('no-dots', !all.dots);
  body.classList.toggle('no-isle', !all.isle);
  body.classList.toggle('chat-wide', all.chatWidth === 'wide');
}
on('scene', apply); // a new background brings its colour; the person's own accent wins again
