// Plain words -> actions for the Home line. No model is called: these are the things Home can do at once.
import { SCENES } from '../core/scene.js';
import { dayKey, pad } from '../core/lib.js';
import { apps } from '../core/apps.js';

const clampPc = (n) => Math.max(0, Math.min(100, n));
const UNIT = { с: 1, г: 3600 };

/** Pulls a time and a day out of a phrase: «завтра о 19:30 макет» -> {time, day, rest} */
export function when(text) {
  let rest = ` ${text} `, time = '', d = new Date();
  const soon = rest.match(/\sчерез\s+(\d{1,3})\s*(хв\S*|год\S*)\s/i);
  if (soon) { d = new Date(Date.now() + soon[1] * (/^г/i.test(soon[2]) ? 3600e3 : 60e3)); time = `${pad(d.getHours())}:${pad(d.getMinutes())}`; rest = rest.replace(soon[0], ' '); }
  const at = rest.match(/\s(?:об?\s+|на\s+)?([01]?\d|2[0-3])[:.]([0-5]\d)(?=[\s,])/i) || rest.match(/\sоб?\s+([01]?\d|2[0-3])(?=[\s,])/i);
  if (at) { time = `${pad(at[1])}:${at[2] || '00'}`; rest = rest.replace(at[0], ' '); }
  if (/\sпіслязавтра\s/i.test(rest)) { d.setDate(d.getDate() + 2); rest = rest.replace(/\sпіслязавтра\s/i, ' '); }
  else if (/\sзавтра\s/i.test(rest)) { d.setDate(d.getDate() + 1); rest = rest.replace(/\sзавтра\s/i, ' '); }
  rest = rest.replace(/\sсьогодні\s/i, ' ').replace(/\s+/g, ' ').replace(/^[\s,:]+|[\s,:]+$/g, '');
  return { time, day: dayKey(d), rest: rest.charAt(0).toUpperCase() + rest.slice(1) };
}

/** -> {marks: [words to colour], acts: [{type, ...}]}; empty acts means the line is for the agent. */
export function parse(text, levels) {
  const s = text.trim(), low = s.toLowerCase(), acts = [], marks = [];
  const hit = (re) => { const m = low.match(re); if (m) marks.push(m[1] ?? m[0]); return m; };
  if (!s) return { acts, marks };
  let m;
  if ((m = s.match(/^(?:запиши|занотуй|нотатка)[\s:,]+(.+)/i))) return { marks: [low.split(/[\s:,]/)[0]], acts: [{ type: 'note', text: m[1] }] };
  if ((m = s.match(/^(?:нагадай(?:\s+мені)?|заплануй|додай(?:\s+справу)?|справа)[\s:,]+(.+)/i))) {
    const w = when(m[1]);
    return w.rest ? { marks: [low.split(/[\s:,]/)[0], ...(w.time ? [w.time] : [])], acts: [{ type: 'task', ...w }] } : { acts, marks };
  }
  if ((m = low.match(/^(?:відкрий|запусти)\s+(.+)/))) {
    const a = apps.match(m[1]);
    if (a) return { marks: [m[1]], acts: [{ type: 'app', app: a }] };
  }
  // several things can go in one sentence: «зроби тихіше і екран тепліший»
  if ((m = hit(/((?:гучн|звук)\S*\s+(?:на\s+)?(\d{1,3}))/))) acts.push({ type: 'level', key: 'volume', to: clampPc(+m[2]) });
  else if (hit(/(тихіш\S*|тихше)/)) acts.push({ type: 'level', key: 'volume', to: clampPc(levels.get('volume') - 25) });
  else if (hit(/(гучніш\S*|голосніш\S*)/)) acts.push({ type: 'level', key: 'volume', to: clampPc(levels.get('volume') + 20) });
  if (hit(/(тепліш\S*)/)) acts.push({ type: 'level', key: 'warmth', to: clampPc(levels.get('warmth') + 45) });
  else if (hit(/(холодніш\S*)/)) acts.push({ type: 'level', key: 'warmth', to: clampPc(levels.get('warmth') - 45) });
  if ((m = hit(/(таймер\D{0,12}?(\d{1,3})\s*(с|х|г)?\S*)/))) { if (+m[2]) acts.push({ type: 'timer', sec: +m[2] * (UNIT[m[3]] || 60) }); }
  if ((m = low.match(/фон\S*\s+(?:на\s+)?(\S+)/))) {
    const id = Object.keys(SCENES).find((k) => SCENES[k][0].toLowerCase().slice(0, 3) === m[1].replace(/[«»"]/g, '').slice(0, 3));
    if (id) { marks.push(m[1]); acts.push({ type: 'scene', id }); }
  }
  if ((m = low.match(/годинник\S*.*?(стрілк\S*|цифр\S*|слов\S*)/))) { marks.push(m[1]); acts.push({ type: 'clock', to: m[1].startsWith('сл') ? 'words' : m[1].startsWith('ц') ? 'digits' : 'arrows' }); }
  if (hit(/((?:увімкни|постав|включи)\s+музик\S*)/)) acts.push({ type: 'music', do: 'play' });
  else if (hit(/(пауз\S*|(?:вимкни|зупини)\s+музик\S*)/)) acts.push({ type: 'music', do: 'pause' });
  else if (hit(/(наступн\S*\s+(?:пісн|трек)\S*)/)) acts.push({ type: 'music', do: 'next' });
  if (/^(?:яка\s+)?(?:зараз\s+)?погода\??$/.test(low)) { marks.push('погода'); acts.push({ type: 'weather' }); }
  return { acts, marks };
}
