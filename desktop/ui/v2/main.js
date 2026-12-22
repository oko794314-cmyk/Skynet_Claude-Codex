// Entry point: shell first, then the open tab. A new tab = one file in tabs/ and one line in TABS.
import { startShell, openTab } from './core/shell.js';
import { startScene } from './core/scene.js';
import * as home from './tabs/home.js';

const TABS = { home };

startScene();
startShell(TABS);
openTab('home');
