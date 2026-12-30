// How the person looks in SkyNet: name, username, avatar, banner, ribbon and a song. The name and the pictures live in
// the account itself, the rest travels with the settings (core/cloud-sync.js).
import { store, emit } from './lib.js';
import { host } from './host.js';
import { session, pushProfile } from './session.js';

export const NICK = 20;
/** Latin letters, digits, dot and underscore, as in Telegram. */
export const cleanNick = (s) => String(s || '').replace(/^@+/, '').replace(/[^\w.]/g, '').slice(0, NICK);
const IN_ACCOUNT = ['name', 'photo', 'banner'];

export const profile = {
  get: () => ({ name: host.real ? 'Я' : 'Svat', nick: host.real ? '' : 'svat', bio: host.real ? '' : 'Роблю свого Скайнета', colour: '#bba0dc', photo: '', back: 'dyuny', banner: '', song: null, ...store.get('profile', {}) }),
  set(p) {
    const ok = store.set('profile', { ...this.get(), ...p });
    emit('profile');
    const sent = IN_ACCOUNT.filter((k) => k in p);
    if (sent.length) pushProfile(sent);
    return ok;
  },
  /** The username, or one made of the address until the person picks their own. */
  get nick() { return store.get('profile', {}).nick || cleanNick(session.me?.email?.split('@')[0]) || (host.real ? '' : 'svat'); },
};
