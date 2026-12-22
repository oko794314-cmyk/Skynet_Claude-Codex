// An isolated visual experiment built on the existing chat preview.
const bookmarkStyle = document.createElement('style');
bookmarkStyle.textContent = `
.external-chat-panel{background:transparent!important;border:0!important;box-shadow:none!important;clip-path:none!important;padding:12px 0 12px 8px!important;overflow:hidden!important;display:flex;flex-direction:column;gap:8px}
.external-chat-panel h4,.external-chat-panel .drawer-caption{display:none}
.external-chat-panel > button{display:none!important}
.external-chat-panel .drawer-search{box-sizing:border-box;margin:0 12px 4px 0;width:calc(100% - 12px);background:var(--surf,#172421);border-radius:12px;color:var(--ink,#edf4f1)}
.external-chat-panel .drawer-list{display:flex;flex-direction:column;align-items:flex-end;gap:7px;flex:1;max-height:none;min-height:0;overflow-y:auto;scrollbar-width:none;padding:2px 0 10px 4px}
.external-chat-panel .drawer-list::-webkit-scrollbar{display:none}
.external-chat-panel .drawer-list button{box-sizing:border-box;display:block;width:calc(100% - 30px);max-width:100%;min-height:42px;padding:10px 15px;border:1px solid var(--line,#ffffff20);border-right:0;border-radius:13px 0 0 13px;background:var(--surf,#172421);color:var(--ink,#edf4f1);box-shadow:-4px 3px 14px #0002;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:width .22s,background .22s,border-color .22s}
.external-chat-panel .drawer-list button:hover,.external-chat-panel .drawer-list button:focus-visible{width:calc(100% - 10px);background:color-mix(in srgb,var(--acc,#8ae4d3) 12%,var(--surf,#172421))}
.external-chat-panel .drawer-list button[hidden]{display:none!important}
@media(prefers-reduced-motion:reduce){.external-chat-panel,.external-chat-panel .drawer-list button{transition:none}}
`;
document.head.append(bookmarkStyle);
const addBookmarkTitles = () => document.querySelectorAll('.external-chat-panel .drawer-list button').forEach(button => { button.title = button.textContent; });
new MutationObserver(addBookmarkTitles).observe(document.body, { childList: true, subtree: true });
addBookmarkTitles();

const motionStyle = document.createElement('style');
motionStyle.textContent = `
.external-chat-panel,.external-chat-panel.open{opacity:1!important;transform:none!important;transition:none!important}
.external-chat-panel:not(.open){visibility:hidden;transition:visibility 450ms!important}
.external-chat-panel .drawer-list button{opacity:0;transform:translateX(28px);transition:opacity .18s ease,transform .24s cubic-bezier(.22,.8,.25,1),width .22s ease,background .22s ease;transition-delay:var(--stagger,0ms)}
.external-chat-panel.open .drawer-list button{opacity:1;transform:translateX(0);animation:bookmark-arrive .28s cubic-bezier(.22,.8,.25,1) var(--stagger,0ms) both}
.external-chat-panel:not(.open) .drawer-list button{animation:bookmark-leave .22s ease var(--stagger,0ms) both}
@keyframes bookmark-arrive{from{opacity:0;transform:translateX(28px)}to{opacity:1;transform:translateX(0)}}
@keyframes bookmark-leave{from{opacity:1;transform:translateX(0)}to{opacity:0;transform:translateX(28px)}}
.external-chat-panel .drawer-search-wrap{display:flex;align-items:center;align-self:flex-end;width:38px;height:38px;overflow:hidden;border:1px solid var(--line,#ffffff20);border-radius:12px;background:var(--surf,#172421);opacity:0;transform:translateX(28px);transition:width .24s ease,opacity .18s ease,transform .24s ease;flex:none}
.external-chat-panel.open .drawer-search-wrap{opacity:1;transform:translateX(0);animation:bookmark-arrive .28s cubic-bezier(.22,.8,.25,1) both}
.external-chat-panel:not(.open) .drawer-search-wrap{animation:bookmark-leave .22s ease both}
.external-chat-panel .drawer-top{display:flex;gap:6px;justify-content:flex-end;align-items:center;margin:0 12px 4px 0}
.external-chat-panel .drawer-new{width:38px;height:38px;display:grid;place-items:center;flex:none;border:1px solid var(--line,#ffffff20);border-radius:12px;background:var(--surf,#172421);color:var(--ink,#edf4f1);cursor:pointer;transition:background .15s,border-color .15s}
.external-chat-panel .drawer-new:hover{border-color:color-mix(in srgb,var(--acc,#6fe0c0) 50%,transparent)}
.external-chat-panel .drawer-top .drawer-search-wrap{align-self:auto}
.external-chat-panel .drawer-search-wrap.expanded{flex:1;width:auto}
.external-chat-panel .drawer-search-wrap button{width:38px;min-width:38px;height:36px;padding:0;display:grid;place-items:center;color:var(--ink,#edf4f1)}
.external-chat-panel .drawer-search-wrap input.drawer-search{width:100%;min-width:0;margin:0;padding:8px 8px 8px 0;border:0;background:transparent}
.chat-v7 .msgs:has(.welc){overflow:visible!important;position:static!important}
.chat-v7 .cbody:has(.welc),.chat-v7:has(.welc){position:static!important}
.chat-v7 .welc{position:absolute!important;top:calc(50% - 48px)!important;left:50%!important;transform:translate(-50%,-50%)!important;width:min(90%,520px)!important;z-index:1;pointer-events:none}
.chat-v7 .welc .chips{pointer-events:auto}
@media(prefers-reduced-motion:reduce){.external-chat-panel,.external-chat-panel .drawer-list button,.external-chat-panel .drawer-search-wrap{transition:none!important;animation:none!important}}
`;
document.head.append(motionStyle);

function enhanceBookmarks(){
  const panel = document.querySelector('.external-chat-panel');
  const drawer=panel?.querySelector('.drawer-list');
  if(drawer && !drawer.querySelector('button')){const demo=document.createElement('button');demo.type='button';demo.className='demo-chat';demo.textContent='Новий чат';demo.title='Новий чат';demo.onclick=()=>document.querySelector('.composer-preview')?.contentWindow?.focus();drawer.append(demo)}
  const input = panel?.querySelector('input.drawer-search');
  if(input && !input.parentElement.classList.contains('drawer-search-wrap')){
    const wrap = document.createElement('div'); wrap.className = 'drawer-search-wrap';
    const toggle = document.createElement('button'); toggle.type = 'button'; toggle.setAttribute('aria-label','Пошук чатів'); toggle.setAttribute('aria-expanded','false');
    toggle.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>';
    const top=document.createElement('div');top.className='drawer-top';
    const plus=document.createElement('button');plus.type='button';plus.className='drawer-new';plus.title='Новий чат';plus.setAttribute('aria-label','Новий чат');
    plus.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
    plus.addEventListener('click',()=>{const w=[...document.querySelectorAll('.chat-v7.show-chats')][0]||document.querySelector('.chat-v7');const nb=w&&(w.querySelector('[data-newchat]')||w.closest('.win')?.querySelector('[data-newchat]'));if(nb)nb.click();});
    input.before(top);top.append(plus,wrap);wrap.append(toggle,input);
    toggle.addEventListener('click',()=>{const open=wrap.classList.toggle('expanded');toggle.setAttribute('aria-expanded',String(open));if(open)input.focus();else{input.value='';input.dispatchEvent(new Event('input'));}});
  }
  panel?.querySelectorAll('.drawer-list button').forEach((button,index)=>button.style.setProperty('--stagger',`${Math.min(index,7)*25}ms`));
}
new MutationObserver(enhanceBookmarks).observe(document.body,{childList:true,subtree:true});
enhanceBookmarks();
let spacedChatWindow = null;
function makeRoomForBookmarks(){
  const win=[...document.querySelectorAll('.chat-v7.show-chats')].map(c=>c.closest('.win')).filter(Boolean).find(node=>node.getBoundingClientRect().width>0);
  if(!win){spacedChatWindow=null;return}
  if(win===spacedChatWindow||win.classList.contains('main')||win.classList.contains('full'))return;
  spacedChatWindow=win;
  const rect=win.getBoundingClientRect(),needed=Math.max(0,242-rect.left),available=Math.max(0,innerWidth-rect.right-8),shift=Math.min(needed,available);
  if(shift<1)return;
  const start=parseFloat(win.style.left);const base=Number.isFinite(start)?start:rect.left;const end=base+shift;
  win.style.left=end+'px';
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)win.animate([{left:base+'px'},{left:end+'px'}],{duration:280,easing:'cubic-bezier(.2,.8,.2,1)'});
  try{const model=typeof WINS!=='undefined'&&WINS.find(item=>item.el===win);if(model?.geo)model.geo.x+=shift}catch{}
}
// раніше це крутилося кожен кадр (60 разів/с з розрахунком розмітки) і вантажило GPU навіть у простої;
// тепер лише коли щось змінилось: DOM, відпущена миша (перетягли вікно), зміна розміру
let followT=0;
function followWindowMotion(){
  followT=0;
  if(panel.parentElement!==document.body)document.body.append(panel);
  makeRoomForBookmarks();
}
const followSoon=()=>{if(!followT)followT=requestAnimationFrame(followWindowMotion)};
new MutationObserver(followSoon).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
addEventListener('pointerup',followSoon,true);addEventListener('resize',followSoon);
followSoon();

// Close the chat list as soon as the title bar is grabbed.
document.addEventListener('pointerdown', event => {
  if (event.button !== 0 || event.target.closest('button,input,textarea')) return;
  const bar = event.target.closest('.win .tbar');
  const win = bar?.closest('.win');
  if (!win?.querySelector('.chat-v7.show-chats')) return;
  win.querySelector('.ctb-btn')?.click();
}, true);

