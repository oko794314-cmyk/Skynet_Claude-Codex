// The straight line to the computer: its screen comes as video and the fingers go back, without the cloud in between.
// The computer's half is skynet_core/accounts/wire.py. The offer goes sealed over the account (far/tell), the answer comes inside a picture.
// Where the networks do not let such a line through, nothing here is heard and the pictures go on.
import { native } from './native.js';

const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** WebView hides the address of the phone in the home network behind a name that the computer often cannot resolve. */
async function plain(sdp) {
  const ip = (await native('net.ip').catch(() => [])) || [];
  return sdp.split('\r\n').flatMap((row) => {
    if (!/^a=candidate:/.test(row)) return [row];
    const p = row.split(' ');
    if (p[2].toLowerCase() !== 'udp') return [];
    return p[4].endsWith('.local') ? ip.map((x, i) => [`${p[0]}${i}`, ...p.slice(1, 4), x, ...p.slice(5)].join(' ')) : [row];
  }).join('\r\n');
}

/**
 * Opens the line: `send(sdp, id)` gives the offer to the computer, `take(answer)` is called with every `wire` of a picture.
 * on.video(stream) when the first frame is near, on.hear(message) for words of the computer, on.end() once when the line is over.
 */
export function wire({ send, video, hear, end }) {
  if (!globalThis.RTCPeerConnection) return null;
  const pc = new RTCPeerConnection({ iceServers: STUN }), line = pc.createDataChannel('hand'), id = [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join('');
  let over = false, answered = false, n = 0, lost = 0, slow = 0; const asks = new Map();
  const close = () => { if (over) return; over = true; clearTimeout(slow); clearTimeout(lost); asks.forEach((no) => no[1](new Error('Зв’язок із ПК обірвався'))); asks.clear(); pc.close(); end(); };
  pc.addTransceiver('video', { direction: 'recvonly' });
  pc.ontrack = (e) => { if ('playoutDelayHint' in e.receiver) e.receiver.playoutDelayHint = 0; if ('jitterBufferTarget' in e.receiver) e.receiver.jitterBufferTarget = 0; video(e.streams[0] || new MediaStream([e.track])); };
  pc.onconnectionstatechange = () => {
    clearTimeout(lost);
    if (pc.connectionState === 'connected') clearTimeout(slow);
    else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') close();
    else if (pc.connectionState === 'disconnected') lost = setTimeout(close, 4000);
  };
  line.onmessage = ({ data }) => { const m = JSON.parse(data), ask = asks.get(m.n); if (ask) { asks.delete(m.n); ask[0](m); } else hear(m); };
  line.onopen = () => clearTimeout(slow);
  line.onclose = close;
  (async () => {
    await pc.setLocalDescription(await pc.createOffer());
    for (let i = 0; i < 20 && pc.iceGatheringState !== 'complete'; i++) await pause(100);
    if (over) return;
    await send(await plain(pc.localDescription.sdp), id);
    if (!over && pc.connectionState !== 'connected') slow = setTimeout(close, 20000); // the networks do not let it through
  })().catch(close);
  return {
    get open() { return !over && line.readyState === 'open'; },
    take({ to, sdp }) { if (over || answered || to !== id) return; answered = true; pc.setRemoteDescription({ type: 'answer', sdp }).catch(close); },
    /** Resolves with what the computer says after the acts. */
    tell(acts) { return new Promise((yes, no) => { asks.set(++n, [yes, no]); try { line.send(JSON.stringify({ n, acts })); } catch (e) { asks.delete(n); no(e); } }); },
    /** The pointer on its way: nobody waits for an answer, and when the line is full the next place will do. */
    move(acts) { if (line.bufferedAmount < 2000) line.send(JSON.stringify({ n: 0, acts })); },
    close, pc,
  };
}
