// What happened today: every real action leaves one line here (История дня, Твій тиждень, Покажи раз read it).
import { store, emit, uid } from './lib.js';

let list = store.get('log', []);
export const log = {
  all: () => list,
  add(icon, text, extra = {}) {
    const e = { id: uid(), at: Date.now(), icon, text, ...extra };
    list = [...list, e].slice(-500);
    store.set('log', list);
    emit('log', e);
    return e;
  },
  remove(id) { list = list.filter((e) => e.id !== id); store.set('log', list); emit('log'); },
  clear() { list = []; store.set('log', list); emit('log'); },
};
