// Entry point: shell first, then the last open tab. A new tab = one mount() and one line in TABS.
import './core/demo.js'; // must stay first: it fills the browser preview before anything reads the storage
import { startShell, openTab } from './core/shell.js';
import { host } from './core/host.js';
import { startScene } from './core/scene.js';
import { store } from './core/lib.js';
import { apply, pref } from './core/prefs.js';
import './core/session.js';
import './core/cloud-sync.js';
import { startIsland } from './core/island.js';
import { startPet } from './core/pet.js';
import { startSnow } from './core/snow.js';
import { startFx } from './core/fx.js';
import { startControls } from './core/controls.js';
import { welcome } from './core/welcome.js';
import './core/commands.js';
import './core/habits.js';
import './core/click.js';
import './core/menu.js';
import * as home from './tabs/home.js';
import * as chat from './tabs/chat.js';
import * as notes from './tabs/notes.js';
import * as flows from './tabs/flows.js';
import * as plugins from './tabs/plugins.js';
import { morning } from './tabs/morning.js';
import { history, week } from './tabs/day.js';
import { appsTab, tidy } from './tabs/pc.js';
import { modesTab } from './tabs/modes.js';
import { musicTab } from './tabs/music.js';
import { capsule } from './tabs/capsule.js';
import { memory, showonce } from './tabs/sky.js';
import { account } from './tabs/me.js';
import { settings } from './tabs/settings.js';
import { startLock } from './core/lock.js';
import { startAlarms } from './core/alarm.js';

const TABS = { home, chat, notes, flows, plugins, morning, history, week, apps: appsTab, modes: modesTab, tidy, music: musicTab, capsule, memory, showonce, settings, account };

if (host.phone) await globalThis.skynetPhone.dress(TABS); // leaves what a phone can do and adds Defense
startScene();
apply();
startShell(TABS);
startFx();
startControls();
const first = pref('start') === 'last' ? store.get('tab', 'home') : pref('start');
openTab(TABS[first] ? first : 'home');
if (!host.phone) { startIsland(); startPet(); startSnow(); startAlarms(); }
welcome();
if (!host.phone) startLock(); // the phone has its own, by finger
