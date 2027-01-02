// Runs next to the app inside the site's frame: opens the section the visitor pressed.
import { openTab, hasTab } from './core/shell.js';
const wait = setInterval(() => {
  if (!hasTab('home') || !document.querySelector('#main').children.length) return;
  clearInterval(wait);
  addEventListener('message', (e) => { if (e.source === parent && hasTab(e.data?.open)) openTab(e.data.open); });
  parent.postMessage('skynet-ready', '*');
}, 60);
