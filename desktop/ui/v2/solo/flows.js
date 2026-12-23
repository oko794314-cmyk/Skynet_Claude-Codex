// The «Сценарії» tab on its own page, to judge it before it is mixed back into the app.
// Served with this file as main.js and flows.html as index.html, next to core/ and tabs/.
import { startShell, openTab } from './core/shell.js';
import { startScene } from './core/scene.js';
import * as flows from './tabs/flows.js';

startScene();
startShell({ flows });
openTab('flows');
