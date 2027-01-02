// The «Плагіни» tab on its own page, to judge it before it is mixed back into the app.
// Served with this file as main.js and plugins.html as index.html, next to core/ and tabs/.
import { startShell, openTab } from './core/shell.js';
import { startScene } from './core/scene.js';
import * as plugins from './tabs/plugins.js';

startScene();
startShell({ plugins });
openTab('plugins');
