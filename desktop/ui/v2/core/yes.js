// A spoken permission: when the agent asks, the person may say «дозволяю» instead of pressing the button.
// Only a known voice counts (the core checks it), and never for paying, sending, deleting or replacing files.
import { on, toast, emit } from './lib.js';
import { api, host } from './host.js';
import { ears } from './ears.js';
import { attend } from './voice.js';

const WAIT = 40000;
let end = null, about = '';

/** Whether this question can be answered aloud. */
export const canSay = (a) => !!(a && host.real && !host.phone && ears.me && ears.set.voice_yes && a.always_confirm === false && !['pay', 'call', 'message', 'hand'].includes(a.tool));

on('question', (q) => {
  const id = q && canSay(q) ? `${q.run} ${q.id}` : '';
  if (id === about) return;
  end?.(); end = null; about = id;
  if (!id) return;
  const stop = attend('yes', {
    news: async (m) => {
      if (m.type !== 'answer' || about !== id) return;
      stop();
      try { await api(`/runs/${q.run}/approvals/${q.id}`, 'POST', { approved: m.yes }); toast(m.yes ? 'Почув: дозволено' : 'Почув: ні'); } catch (e) { toast(e.message); }
    },
    over: () => { clearTimeout(late); if (end === stop) end = null; emit('voice-yes', false); },
  });
  const late = setTimeout(() => stop(), WAIT); // then only the button
  end = stop; emit('voice-yes', true);
});
