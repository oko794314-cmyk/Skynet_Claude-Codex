// Start: find the core, bring the person's things from its database, then open the interface.
// In a plain browser there is no core, and the interface opens at once with sample data.
import { connect, ready } from './core/host.js';
import { titlebar } from './core/titlebar.js';

titlebar();
const away = (on) => document.documentElement.classList.toggle('away', on);
addEventListener('blur', () => away(true));
addEventListener('focus', () => away(false));

// no internet: say so quietly; the program itself keeps working
const net = document.createElement('div');
net.id = 'offnet';
net.setAttribute('role', 'status');
net.textContent = 'Ви офлайн';
const online = () => { net.hidden = navigator.onLine; };
addEventListener('online', online);
addEventListener('offline', online);
document.body.append(net);
online();

const splash = document.getElementById('boot');
const say = (text, retry) => {
  splash.hidden = false;
  splash.querySelector('p').textContent = text;
  splash.querySelector('button').hidden = !retry;
};
splash.querySelector('button').onclick = () => location.reload();

(async () => {
  const slow = setTimeout(() => say('Скайнет прокидається…'), 350);
  try {
    if (await connect()) await (await import('./core/sync.js')).load();
    await (await import('./core/i18n.js')).start();
    await import('./main.js');
    ready();
    splash.hidden = true;
  } catch (e) {
    say(`Не вдалося запуститися: ${e.message}`, true);
    console.error(e);
  }
  clearTimeout(slow);
})();
