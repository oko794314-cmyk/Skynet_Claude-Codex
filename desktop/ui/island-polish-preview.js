(() => {
  const STORE_DESKS = 'skynet.preview.island.desks.v1';
  const STORE_SCHEDULE = 'skynet.preview.island.schedule.v1';
  const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key) || '') || fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };

  function mountIslandPolish() {
    const host = document.querySelector('skynet-island');
    const root = host?.shadowRoot;
    const island = root?.getElementById('isl');
    if (!island || island.dataset.polished) return;
    island.dataset.polished = '1';

    const style = document.createElement('style');
    style.textContent = `
      #isl{top:-1px!important;height:42px;border-radius:0 0 22px 22px!important;border-top:0!important;
        background:color-mix(in srgb,var(--surf,#161c2e) 91%,transparent)!important;
        box-shadow:0 18px 46px -22px rgba(0,0,0,.82),inset 0 -1px 0 color-mix(in srgb,var(--ink) 10%,transparent)!important;
        transition:width .54s var(--soft-e),height .54s var(--soft-e),border-radius .54s var(--soft-e),box-shadow .3s ease!important}
      #isl::before{content:'';position:absolute;left:50%;top:0;width:44%;height:3px;transform:translateX(-50%);border-radius:0 0 5px 5px;background:color-mix(in srgb,var(--acc) 58%,transparent);opacity:.65}
      #isl.exp{width:min(820px,calc(100vw - 24px))!important;border-radius:0 0 28px 28px!important}
      #mini{height:42px!important}
      #panel{padding:13px 18px 18px!important;gap:10px!important}
      .top{min-height:38px;padding:2px 0 8px 166px;border-bottom:1px solid color-mix(in srgb,var(--ink) 7%,transparent)}
      .top::before{content:'SKYNET';position:absolute;left:20px;top:21px;font-size:10px;font-weight:750;letter-spacing:.16em;color:var(--mut)}
      .tabs{position:absolute!important;left:16px;top:62px;bottom:18px;width:140px;display:flex!important;flex-direction:column!important;gap:6px!important;padding:5px!important;border-radius:18px!important;background:color-mix(in srgb,var(--ink) 4%,transparent)!important;border:1px solid color-mix(in srgb,var(--ink) 6%,transparent)!important}
      .tab{flex:0 0 43px!important;width:100%!important;height:43px!important;padding:0 12px!important;gap:10px!important;border-radius:13px!important;display:flex!important;align-items:center!important;justify-content:flex-start!important;font-size:12px!important;text-align:left!important}
      .tab[hidden]{display:none!important}
      .tab::after{content:attr(aria-label)}
      .tab .i{width:16px!important;height:16px!important}
      .tab:hover{background:transparent!important}
      .tab.on{color:var(--ink)!important}
      .tabs>.thumb{display:none!important}.rail-glider{position:absolute;left:5px;right:5px;top:5px;height:43px;border-radius:13px;background:color-mix(in srgb,var(--acc) 15%,var(--card));border:1px solid color-mix(in srgb,var(--acc) 23%,transparent);box-shadow:0 8px 18px -13px #000;transition:transform .42s var(--ease);pointer-events:none}
      .chip{height:34px!important;background:color-mix(in srgb,var(--ink) 5%,transparent)!important}
      #stage{margin-left:160px!important;padding-left:4px!important}
      .view{transform:translateX(22px) scale(.99)!important;transition:opacity .3s ease,transform .46s var(--soft-e)!important}
      .view.on{transform:none!important}.view.prev{transform:translateX(-22px) scale(.99)!important}
      .island-title{display:flex;align-items:end;justify-content:space-between;gap:12px;margin:2px 2px 4px}.island-title h3{font-size:18px}.island-title p{font-size:11.5px;color:var(--mut)}
      .desk-shot{display:block}
      .desk-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.desk-card{position:relative;text-align:left;padding:0;border:1px solid var(--line);border-radius:17px;background:var(--card);overflow:hidden;transition:transform .28s var(--ease),border-color .25s,box-shadow .25s}.desk-card:hover{transform:translateY(-3px);border-color:color-mix(in srgb,var(--acc) 45%,var(--line));box-shadow:0 16px 26px -20px #000}.desk-card.on{border-color:var(--acc);box-shadow:0 0 0 2px color-mix(in srgb,var(--acc) 18%,transparent)}.desk-shot{height:112px;background:var(--desk-bg);position:relative;overflow:hidden}.desk-shot::before,.desk-shot::after{content:'';position:absolute;left:-10%;right:-10%;bottom:-22px;height:70px;background:color-mix(in srgb,var(--desk-accent) 35%,#152624);clip-path:polygon(0 60%,26% 22%,48% 62%,70% 12%,100% 60%,100% 100%,0 100%)}.desk-shot::after{bottom:-38px;opacity:.65;transform:scaleX(-1)}.desk-meta{display:flex;align-items:center;gap:7px;padding:10px 11px}.desk-name{min-width:0;flex:1;font-size:12.5px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.desk-edit{width:27px;height:27px;border-radius:9px;color:var(--mut);display:grid;place-items:center}.desk-edit:hover{background:var(--acc-s);color:var(--ink)}.desk-add{min-height:157px;border:1px dashed color-mix(in srgb,var(--ink) 18%,transparent);border-radius:17px;color:var(--mut);display:grid;place-items:center;background:color-mix(in srgb,var(--ink) 2%,transparent);font-size:13px}.desk-add b{display:block;font-size:24px;font-weight:400;margin-bottom:3px}
      .task-mode{display:flex;position:relative;padding:3px;border-radius:13px;background:var(--card2);width:230px}.task-mode button{position:relative;z-index:1;flex:1;height:30px;border-radius:10px;font-size:12px;color:var(--mut)}.task-mode button.on{color:var(--ink)}.task-mode .task-glider{position:absolute;top:3px;bottom:3px;left:3px;width:calc(50% - 3px);border-radius:10px;background:var(--card);transition:transform .38s var(--ease)}.task-mode.schedule .task-glider{transform:translateX(100%)}
      .task-pane[hidden]{display:none!important}.schedule-layout{display:grid;grid-template-columns:1.15fr .85fr;gap:12px;min-height:260px}.calendar-card,.event-card{padding:13px;border:1px solid var(--line);border-radius:17px;background:var(--card)}.calendar-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}.calendar-head b{font-size:13px}.calendar-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:4px}.cal-week{font-size:9px;color:var(--mut);text-align:center;padding:3px}.cal-day{height:34px;border-radius:10px;position:relative;font-size:11px;color:var(--mut);transition:background .2s,color .2s,transform .2s}.cal-day:hover{background:var(--acc-s);color:var(--ink);transform:translateY(-1px)}.cal-day.has::after{content:'';position:absolute;left:50%;bottom:4px;width:4px;height:4px;border-radius:50%;background:var(--acc);transform:translateX(-50%)}.cal-day.sel{background:var(--acc);color:white}.cal-pop{position:absolute;left:50%;bottom:calc(100% + 7px);transform:translateX(-50%) translateY(3px);width:165px;padding:8px 9px;border-radius:11px;background:var(--white);border:1px solid var(--line);box-shadow:0 13px 30px -15px #000;opacity:0;pointer-events:none;transition:.2s;z-index:4;text-align:left;color:var(--ink);font-size:10px}.cal-day.has:hover .cal-pop{opacity:1;transform:translateX(-50%)}.event-card{display:flex;flex-direction:column;gap:9px}.event-card h4{font-size:14px}.event-card label{display:grid;gap:4px;font-size:10px;color:var(--mut)}.event-card input{height:34px;padding:0 10px;border-radius:10px;border:1px solid var(--line);background:var(--white);font-size:12px}.event-actions{display:flex;gap:7px;margin-top:auto}.event-actions button{flex:1}
      .view[data-v="clock"] .scroll{justify-content:center;overflow:visible!important}.view[data-v="clock"] .seg{order:3;width:min(410px,100%);align-self:center;margin:8px 0 0!important;padding:4px!important;border-radius:999px!important;background:color-mix(in srgb,var(--ink) 5%,transparent)!important}.view[data-v="clock"] .seg button{height:34px!important;border-radius:999px!important}.view[data-v="clock"] .seg .thumb{border-radius:999px!important;background:color-mix(in srgb,var(--acc) 18%,var(--card))!important;border:1px solid color-mix(in srgb,var(--acc) 25%,transparent)}.view[data-v="clock"] .ccols{order:1;grid-template-columns:minmax(250px,1fr) 210px!important;align-items:center!important;gap:28px!important}.view[data-v="clock"] .dial{width:248px!important;height:248px!important;isolation:isolate}.view[data-v="clock"] .dial::before{content:'';position:absolute;inset:7px;z-index:-2;background:linear-gradient(155deg,color-mix(in srgb,var(--surf) 92%,#090807),color-mix(in srgb,var(--acc) 8%,#17120f));border:1px solid color-mix(in srgb,var(--ink) 8%,transparent);border-radius:46% 54% 43% 57% / 55% 42% 58% 45%;box-shadow:inset 0 1px 0 color-mix(in srgb,var(--ink) 7%,transparent),0 22px 38px -25px #000;transform:rotate(-4deg)}.view[data-v="clock"] .dial::after{content:'';position:absolute;inset:24px;z-index:-1;border-radius:50%;border:1px solid color-mix(in srgb,var(--acc) 12%,transparent)}.view[data-v="clock"] .dial svg{opacity:.52;transform:rotate(-90deg) scale(.86)!important}.view[data-v="clock"] .dial .track{stroke:color-mix(in srgb,var(--ink) 5%,transparent)!important}.view[data-v="clock"] .dial .tick,.view[data-v="clock"] .dial .lab{display:none}.view[data-v="clock"] .dcenter{gap:2px}.view[data-v="clock"] .dcenter b{display:flex!important;flex-direction:column;align-items:center;line-height:.82!important;font-size:54px!important;letter-spacing:-.045em!important}.clock-major{color:color-mix(in srgb,var(--acc) 58%,#ffc9a8);font-weight:520}.clock-minor{color:var(--ink);font-weight:650}.clock-divider{width:92px;height:7px;margin:10px 0 8px;border-radius:999px;background:linear-gradient(90deg,color-mix(in srgb,var(--acc) 75%,#ffc6a2) 0 43%,color-mix(in srgb,var(--ink) 18%,transparent) 43%)}.view[data-v="clock"] .dcenter small{margin-top:9px!important;text-transform:uppercase;letter-spacing:.12em;font-size:9px!important}.view[data-v="clock"] .cside{padding:15px;border-radius:20px;background:color-mix(in srgb,var(--ink) 3%,transparent);border:1px solid color-mix(in srgb,var(--ink) 6%,transparent)}.view[data-v="clock"] .ctrls{justify-content:center}.view[data-v="clock"] #alList{order:2;max-height:62px;overflow:auto;margin:8px 0 0!important}.view[data-v="clock"] .btn{border-radius:999px!important}
      .view[data-v="shelf"] .drop,.calendar-card,.event-card,.view[data-v="notes"] .card{box-shadow:none!important;background:color-mix(in srgb,var(--ink) 3%,transparent)!important;border-color:color-mix(in srgb,var(--ink) 7%,transparent)!important}
      @media(max-width:650px){.top{padding-left:54px}.top::before{display:none}.tabs{width:48px}.tab::after{display:none}.tab{padding:0!important;justify-content:center!important}.rail-glider{left:3px;right:3px}#stage{margin-left:54px!important}.chip{display:none!important}.desk-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.schedule-layout{grid-template-columns:1fr}.event-card{display:none}}
    `;
    root.append(style);
    const clockHeightStyle = document.createElement('style');
    clockHeightStyle.textContent = '#isl:has(.view[data-v="clock"].on){height:470px!important}';
    root.append(clockHeightStyle);

    const tabs = [...root.querySelectorAll('.tab')];
    const byView = name => tabs.find(button => button.dataset.v === name);
    const hideViews = ['weather', 'chat'];
    hideViews.forEach(name => { const button = byView(name); if (button) button.hidden = true; });
    const agentTab = byView('agent');
    const notesTab = byView('notes');
    if (agentTab) { agentTab.setAttribute('aria-label', 'Столи'); agentTab.title = 'Столи'; }
    if (notesTab) { notesTab.setAttribute('aria-label', 'Задачі'); notesTab.title = 'Задачі'; }
    const shelfTab = byView('shelf'); if (shelfTab) shelfTab.setAttribute('aria-label', 'Полиця');
    const clockTab = byView('clock'); if (clockTab) clockTab.setAttribute('aria-label', 'Час');

    const rail = root.getElementById('tabs');
    const glider = document.createElement('span');
    glider.className = 'rail-glider';
    rail?.prepend(glider);
    const moveRailGlider = () => {
      const active = root.querySelector('.tab.on:not([hidden])');
      if (active) glider.style.transform = `translateY(${active.offsetTop - 5}px)`;
    };
    tabs.forEach(button => button.addEventListener('click', () => requestAnimationFrame(moveRailGlider)));
    window.addEventListener('resize', moveRailGlider);

    buildDesks(root);
    buildTaskSchedule(root);
    requestAnimationFrame(() => { moveRailGlider(); window.dispatchEvent(new Event('resize')); });
    if (location.hash.includes('islandtest=1')) setTimeout(() => island.click(), 120);
    if (location.hash.includes('clocktest=1')) setTimeout(() => { island.click(); clockTab?.click(); }, 160);
  }

  function buildDesks(root) {
    const scroll = root.querySelector('.view[data-v="agent"] .scroll');
    if (!scroll) return;
    let desks = read(STORE_DESKS, [
      { name: 'Головний', bg: 'linear-gradient(145deg,#132c28,#29564c)', accent: '#7be3cf' },
      { name: 'Робота', bg: 'linear-gradient(145deg,#161d33,#33476e)', accent: '#91a8ff' },
      { name: 'Фокус', bg: 'linear-gradient(145deg,#2b1828,#69415d)', accent: '#ef91c6' }
    ]);
    let active = 0;
    const paint = () => {
      scroll.innerHTML = `<div class="island-title"><div><h3>Столи</h3><p>Окремий простір для кожного сценарію</p></div><span class="ms">${desks.length} просторів</span></div><div class="desk-grid"></div>`;
      const grid = scroll.querySelector('.desk-grid');
      desks.forEach((desk, index) => {
        const card = document.createElement('button');
        card.className = 'desk-card' + (index === active ? ' on' : '');
        card.style.setProperty('--desk-bg', desk.bg);
        card.style.setProperty('--desk-accent', desk.accent);
        card.innerHTML = `<span class="desk-shot"></span><span class="desk-meta"><span class="desk-name"></span><span class="desk-edit" title="Перейменувати">✎</span></span>`;
        card.querySelector('.desk-name').textContent = desk.name;
        card.onclick = event => {
          if (event.target.closest('.desk-edit')) {
            event.stopPropagation();
            const name = prompt('Назва столу:', desk.name);
            if (name?.trim()) { desk.name = name.trim().slice(0, 24); write(STORE_DESKS, desks); paint(); }
            return;
          }
          active = index; paint();
        };
        grid.append(card);
      });
      const add = document.createElement('button'); add.className = 'desk-add'; add.innerHTML = '<span><b>＋</b>Новий стіл</span>';
      add.onclick = () => { desks.push({ name: `Стіл ${desks.length + 1}`, bg: 'linear-gradient(145deg,#172824,#35574e)', accent: '#86ddc9' }); write(STORE_DESKS, desks); paint(); };
      grid.append(add);
    };
    paint();
  }

  function buildTaskSchedule(root) {
    const scroll = root.querySelector('.view[data-v="notes"] .scroll');
    if (!scroll) return;
    const original = scroll.querySelector('.ncols');
    const title = document.createElement('div'); title.className = 'island-title';
    title.innerHTML = '<div><h3>День</h3><p>Задачі та розклад в одному місці</p></div><div class="task-mode"><span class="task-glider"></span><button class="on" data-mode="tasks">Задачі</button><button data-mode="schedule">Розклад</button></div>';
    const tasks = document.createElement('div'); tasks.className = 'task-pane'; if (original) tasks.append(original);
    const schedule = document.createElement('div'); schedule.className = 'task-pane'; schedule.hidden = true;
    scroll.replaceChildren(title, tasks, schedule);
    const mode = title.querySelector('.task-mode');
    title.querySelectorAll('[data-mode]').forEach(button => button.onclick = () => {
      const isSchedule = button.dataset.mode === 'schedule';
      title.querySelectorAll('[data-mode]').forEach(item => item.classList.toggle('on', item === button));
      mode.classList.toggle('schedule', isSchedule); tasks.hidden = isSchedule; schedule.hidden = !isSchedule;
    });
    renderSchedule(schedule);
  }

  function renderSchedule(host) {
    let events = read(STORE_SCHEDULE, { 6: { title: 'Дзвінок команді', time: '10:30' }, 12: { title: 'Робота над Skynet', time: '15:00' }, 18: { title: 'Перевірити задачі', time: '18:40' } });
    let selected = 12;
    const paint = () => {
      host.innerHTML = '<div class="schedule-layout"><section class="calendar-card"><div class="calendar-head"><b>Листопад 2026</b><span class="ms">Розклад</span></div><div class="calendar-grid"></div></section><section class="event-card"><h4>Подія дня</h4><label>Назва<input class="event-title"></label><label>Час<input class="event-time" type="time"></label><div class="event-actions"><button class="btn event-remove">Очистити</button><button class="btn p event-save">Зберегти</button></div></section></div>';
      const grid = host.querySelector('.calendar-grid');
      ['Пн','Вт','Ср','Чт','Пт','Сб','Нд'].forEach(day => { const label = document.createElement('span'); label.className='cal-week'; label.textContent=day; grid.append(label); });
      for (let empty=0; empty<6; empty++) grid.append(document.createElement('span'));
      for (let day=1; day<=30; day++) {
        const button=document.createElement('button'); button.className='cal-day'+(events[day]?' has':'')+(day===selected?' sel':''); button.textContent=day;
        if(events[day]) button.innerHTML += `<span class="cal-pop"><b>${events[day].time}</b><br>${events[day].title}</span>`;
        button.onclick=()=>{selected=day;paint()}; grid.append(button);
      }
      const current=events[selected]||{title:'',time:'09:00'}; host.querySelector('.event-title').value=current.title; host.querySelector('.event-time').value=current.time;
      host.querySelector('.event-save').onclick=()=>{const title=host.querySelector('.event-title').value.trim(),time=host.querySelector('.event-time').value;if(title){events[selected]={title,time};write(STORE_SCHEDULE,events);paint()}};
      host.querySelector('.event-remove').onclick=()=>{delete events[selected];write(STORE_SCHEDULE,events);paint()};
    };
    paint();
  }

  function hardenWindowMinimize() {
    if (window.__skynetMinimizeHardened || typeof window.minimizeWin !== 'function') return;
    window.__skynetMinimizeHardened = true;
    const original = window.minimizeWin;
    window.minimizeWin = function (win) {
      document.querySelectorAll('.external-chat-panel').forEach(panel => panel.classList.remove('open'));
      win?.el?.querySelector('.chat-v7.show-chats')?.classList.remove('show-chats');
      original(win);
      setTimeout(() => {
        if (win?.state === 'min' && win.el) {
          win.el.getAnimations().forEach(animation => animation.cancel());
          win.el.style.visibility = 'hidden';
          win.el.style.pointerEvents = '';
          win.el.style.transform = '';
          win.el.style.opacity = '';
        }
      }, 520);
    };
  }

  new MutationObserver(() => { mountIslandPolish(); hardenWindowMinimize(); }).observe(document.documentElement, { childList:true, subtree:true });
  mountIslandPolish(); hardenWindowMinimize();
})();
