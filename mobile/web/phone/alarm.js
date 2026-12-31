// The alarm clock of the phone. Android keeps the list and rings (Alarms.kt, AlarmRing.kt), also when the app is closed.
// How it looks is shared with the computer: core/alarm.js.
import { use } from '../core/alarm.js';
import { native } from './native.js';

use({ list: () => native('alarm.list'), set: (list) => native('alarm.set', { list }), enough: () => native('alarm.enough'), full: () => native('alarm.full') });
export * from '../core/alarm.js';
