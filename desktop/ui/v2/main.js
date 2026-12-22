// Entry point: shell first, then the last open tab. A new tab = one mount() and one line in TABS.
import { startShell, openTab } from './core/shell.js';
import { startScene } from './core/scene.js';
import { store } from './core/lib.js';
import * as home from './tabs/home.js';
import * as chat from './tabs/chat.js';
import * as notes from './tabs/notes.js';
import * as flows from './tabs/flows.js';
import * as plugins from './tabs/plugins.js';
import { morning, history, week, athome } from './tabs/day.js';
import { appsTab, modesTab, tidy } from './tabs/pc.js';
import { musicTab, candle, capsule } from './tabs/soul.js';
import { memory, showonce, lens } from './tabs/sky.js';
import { settings, account } from './tabs/me.js';

const TABS = { home, chat, notes, flows, plugins, morning, history, week, athome, apps: appsTab, modes: modesTab, tidy, music: musicTab, candle, capsule, memory, showonce, lens, settings, account };

startScene();
startShell(TABS);
openTab(TABS[store.get('tab', 'home')] ? store.get('tab', 'home') : 'home');
