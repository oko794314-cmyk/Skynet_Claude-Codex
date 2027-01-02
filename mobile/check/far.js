// The whole way on Google's emulator: an account made on the phone, a computer added by a code, and the computer run from the phone.
//   npx firebase-tools emulators:exec --only auth,database --project demo-skynet "node mobile/check/far.js [folder for pictures] [two JPEGs of a screen]"
const P = require('./phone.js'), { spawn } = require('child_process'), path = require('path'), shots = process.argv[2];
const wait=ms=>new Promise(r=>setTimeout(r,ms));let bad=0;const ok=(n,y,m='')=>{if(!y)bad++;console.log(y?'  ok':'FAIL',n,y?'':m)};
const until=async(f,ms=15000)=>{for(const t=Date.now();Date.now()-t<ms;await wait(150)){const x=await f().catch(()=>0);if(x)return x}return null};
(async()=>{
const site=await P.serve({url:'http://127.0.0.1:5005',apiKey:'k',databaseURL:'http://127.0.0.1:9000?ns=demo-skynet-default-rtdb',emulator:'http://127.0.0.1:9099'}),b=await P.chromium.launch(),phone={};
const {page}=await P.openPhone(b,`http://127.0.0.1:${site.address().port}/`,phone);
const tab=id=>page.evaluate(async t=>(await import('/core/shell.js')).openTab(t),id),shot=async n=>{await page.evaluate(()=>document.querySelectorAll('.toast').forEach(t=>t.remove()));if(shots)await page.screenshot({path:path.join(shots,`f-${n}.png`)})},text=q=>page.textContent(q);
await wait(600);await shot('0-welcome');
await page.fill('.welcome [name=n]','Світ');await page.click('.welcome .btn.main');ok('the first start asks to sign in or create an account',await until(()=>page.$('dialog[open] [data-make]')));await wait(500);await shot('0-join');await P.later(page);
await tab('pc');await wait(800);await shot('1-out');
await tab('defense');await wait(600);await shot('2-defense');
await tab('account');await wait(1200);await page.click('.gate [data-m=link]');await page.fill('.gate [name=link]','');await page.type('.gate [name=link]','abcd2345');ok('the code is written by groups',await page.inputValue('.gate [name=link]')==='ABCD-2345');await shot('2-code');await page.click('.gate [data-m=in]');
await tab('account');await wait(1500);await shot('3-account');
console.log('   account text:',(await text('.gate')).replace(/\s+/g,' '));
const mail=`x${Date.now()}@example.com`;await page.click('.gate [data-make="1"]');await page.fill('.gate [name=email]',mail);await page.fill('.gate [name=password]','довга фраза для входу 7');await page.click('.gate .btn.main');
const pressed=Date.now();
ok('in at once',await until(()=>page.$('.devices'),20000),`${Date.now()-pressed} ms`);ok('codes to keep',await until(()=>text('dialog[open]').then(t=>/запасні коди/i.test(t)),30000));await page.click('dialog[open] [data-x=ok]');
await wait(800);await shot('4-inside');
await until(()=>page.$('.box.private'));await page.evaluate(()=>document.querySelector('.box.private').scrollIntoView({block:'center'}));await wait(400);await shot('4-private');ok('«Особисті дані» shows the address and hides the password',await text('.box.private').then(t=>t.includes(mail)&&t.includes('••••')));
await page.click('.box.private [data-acc=password]');ok('the password can be changed there',await until(()=>page.$('dialog[open] input[type=password]')));await wait(300);await shot('4-password');await page.keyboard.press('Escape');await wait(400);await tab('home');
await tab('pc');await until(()=>text('.pc-wall h2').then(t=>/ще не в акаунті/.test(t)));await shot('5-nopc');
// the PC joins by the code from the phone
const pc=spawn(P.PY,[path.join(__dirname,'far_pc.py'),...process.argv.slice(3,5)],{cwd:P.ROOT,stdio:['pipe','pipe','inherit']});let got=[],buf='';pc.stdout.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\n'))>=0){got.push(JSON.parse(buf.slice(0,i)));buf=buf.slice(i+1)}});
const tell=o=>pc.stdin.write(JSON.stringify(o)+'\n'),heard=k=>until(async()=>{const i=got.findIndex(x=>k in x);return i>=0&&got.splice(i,1)[0]},30000);
await tab('account');await page.click('[data-acc=add]');const code=await until(()=>text('dialog[open] .codes'));await shot('6-invite');ok('a code, not a link',/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code),code);
tell({do:'claim',code});const {number}=await heard('number');await page.waitForSelector('[data-yes]',{timeout:20000});await wait(500);await shot('6-is-it-you');await page.click('[data-yes]');await page.waitForSelector('.pull-puck');await wait(500);await shot('6-pull');await P.pullTo(page,number);
ok('the PC is in',(await heard('status'))?.status==='approved');await wait(500);
for(const d of await page.$$('dialog[open]'))await page.keyboard.press('Escape');
await tab('home');await tab('pc');ok('asks to allow on the PC',await until(()=>text('.pc-wall h2').then(t=>/ще не дозволив/.test(t))),await text('.pcs'));await shot('7-how');
tell({do:'switch',on:true});ok('switch on',(await heard('on')).on);
ok('the PC is on the line',await until(()=>text('.pc-hello h2').then(t=>/на зв/.test(t))));await wait(500);await shot('8-ready');
ok('the live screen came',await until(()=>page.$('.pc-live.on img[src^=data]')));await wait(500);await shot('9-live');
// «Захист»: the computer is locked from there
await tab('defense');ok('«Захист» sees the PC',await until(()=>text('.df-do').then(t=>!/не на зв|не дозвол|не додано/.test(t))),await text('.df-do'));await wait(500);await shot('d-guard');
await page.click('[data-df=pc]');await page.click('dialog[open] [data-pc]');ok('the PC gets the lock',await until(async()=>{tell({do:'acts'});return (await heard('acts'))?.acts?.some(a=>a.k==='lock')},9000));await tab('pc');await wait(900);
// the person's own hand
const acts=async f=>until(async()=>{tell({do:'acts'});const a=(await heard('acts'))?.acts;if(a)mine.push(...a);return mine.some(f)},8000),mine=[],k=a=>mine.filter(x=>x.k===a);
await page.click('.pc-tools [data-k=mouse]');ok('a touchpad under the picture',await until(()=>page.$('.pc-hand.mouse .pad')));await wait(500);
const pad=await (await page.$('.pc-hand .pad')).boundingBox(),X=pad.x+pad.width/2,Y=pad.y+pad.height/2;
await page.mouse.move(X,Y);await page.mouse.down();await page.mouse.move(X+60,Y-30,{steps:6});await page.mouse.up();ok('the pointer moves',await acts(a=>a.k==='move'&&a.x>.55&&a.y<.45),JSON.stringify(mine));
await page.mouse.click(X,Y);ok('a tap clicks there',await acts(a=>a.k==='click'&&a.b==='left'&&a.n===1&&a.x>.55),JSON.stringify(mine));await wait(300);await shot('m-mouse');
await page.mouse.dblclick(X,Y);ok('two taps',await acts(a=>a.k==='click'&&a.n===2)&&k('click').length===2,JSON.stringify(mine));
await page.mouse.down();await wait(520);await page.mouse.up();ok('a held finger is the right button',await acts(a=>a.b==='right'),JSON.stringify(mine));
await page.mouse.down();await wait(520);await page.mouse.move(X+40,Y+40,{steps:4});await page.mouse.up();ok('…or drags',await acts(a=>a.k==='drag'&&a.x2>a.x&&a.y2>a.y),JSON.stringify(mine));
await page.click('.pc-tools [data-k=keys]');await wait(500);await shot('m-keys');await page.fill('.pc-hand input','Привіт, буду о 18:30');await page.click('.pc-hand .go');await page.click('.pc-hand [data-h=enter]');
ok('text and Enter in order',await acts(a=>a.t==='enter')&&mine.findIndex(a=>a.t==='Привіт, буду о 18:30')===mine.findIndex(a=>a.t==='enter')-1,JSON.stringify(mine));
await page.click('.pc-tools [data-k=sound]');await wait(500);await shot('m-sound');await page.click('.pc-hand [data-h=louder]');ok('louder',await acts(a=>a.t==='louder'));
await page.click('.pc-live [data-f=big]');await page.click('.pc-big [data-b=mouse]');await wait(400);const r=await (await page.$('.pc-big img')).boundingBox();
await page.mouse.click(r.x+r.width*.25,r.y+r.height*.8);ok('a finger on the large screen clicks that place',await acts(a=>a.k==='click'&&Math.abs(a.x-.8)<.01&&Math.abs(a.y-.75)<.01),JSON.stringify(mine));await shot('m-big');await page.click('.pc-big [data-b=x]');
await page.click('.pc-tools [data-k=sound]');await page.click('.pc-tools [data-k=lock]');await wait(400);await shot('m-lock');await page.click('dialog[open] [data-x=lock]');await wait(200);await shot('m-lock-sure');await page.click('dialog[open] [data-x=yes]');ok('the lock',await acts(a=>a.k==='lock'));ok('the answer of the PC is seen',await until(()=>text('#toasts').then(t=>/заблоковано/.test(t))));
ok('the talk is back',await page.isVisible('.pcs .feed'));
await page.fill('.pcs input','Підготуй ПК до роботи й напиши Олегу, що буду о 18:30');await page.click('.pcs .go');await page.click('.pc-live [data-f=big]');const one=await page.getAttribute('.pc-big img','src');
ok('the large picture goes on moving',await until(async()=>(await page.getAttribute('.pc-big img','src'))!==one));await wait(300);await shot('9-big');await page.click('.pc-big [data-b=x]');
await until(()=>page.$('.pcs .steps'));await wait(1300);await shot('a-working');
ok('asks before sending',await until(()=>page.$('.pcs .allow')));await wait(400);await shot('b-ask');
await page.click('.pcs [data-f=yes]');
ok('done',await until(()=>text('.pcs .feed').then(t=>/можна сідати/.test(t))));await wait(900);await shot('c-done');
tell({do:'say'});ok('the yes reached the agent',JSON.stringify((await heard('answers')).answers)==='[["a1",true]]');
await page.click('.pc-pic >> nth=-1');await wait(400);await shot('d-zoom');await phone.event('back');await wait(200);ok('back closes the picture',!await page.$('dialog.pc-big'));
await page.fill('.pcs input','Відкрий усе ще раз');await page.click('.pcs .go');await until(()=>page.$('.pcs .steps li.run'));await tab('home');
ok('told on another tab',await until(()=>page.$('.hey').then(async n=>!!n&&/ПК/.test(await n.textContent())),20000));await shot('e-notice');
tell({do:'reel'});await page.reload();await wait(1500);await tab('pc');ok('the talk is kept',await until(()=>page.$$('.pcs .me-msg').then(x=>x.length>=2)));
// the straight line: video and the hand without the cloud
const t0=Date.now();ok('the video runs',await until(()=>page.$('.pc-live video:not([hidden])'),25000));console.log('   video after',Date.now()-t0,'ms');
const frames=()=>page.evaluate(()=>document.querySelector('.pc-live video').getVideoPlaybackQuality().totalVideoFrames),f0=await frames();await wait(3000);const fps=((await frames())-f0)/3;ok('…smoothly',fps>10,`${fps} a second`);console.log('   pictures a second:',fps.toFixed(1));await shot('w-live');
await page.click('.pc-tools [data-k=mouse]');await wait(500);const p2=await (await page.$('.pc-hand .pad')).boundingBox(),X2=p2.x+p2.width/2,Y2=p2.y+p2.height/2;mine.length=0;tell({do:'acts'});await heard('acts');
await page.mouse.move(X2,Y2);await page.mouse.down();await page.mouse.move(X2+50,Y2-20,{steps:12});await page.mouse.up();ok('the pointer runs along',await acts(a=>a.k==='move')&&k('move').length>1,JSON.stringify(mine));
await page.mouse.click(X2,Y2);ok('a click at once',await acts(a=>a.k==='click'));
await page.mouse.down();await wait(520);await page.mouse.move(X2+40,Y2+30,{steps:8});await page.mouse.up();ok('the window follows the finger',await acts(a=>a.k==='up')&&mine.findIndex(a=>a.k==='down')<mine.findIndex(a=>a.k==='up'),JSON.stringify(mine));
ok('the hand is quick',await page.evaluate(async()=>{const t=performance.now(),{act}=await import('/phone/hand.js');for(let i=0;i<20;i++)await act({k:'key',t:'down'});const ms=(performance.now()-t)/20;console.log('ms',ms);window.handMs=ms;return ms<60}));console.log('   one act and its answer:',(await page.evaluate(()=>window.handMs)).toFixed(1),'ms');
await page.click('.pc-tools [data-k=keys]');await wait(400);await shot('w-keys');await page.click('.pc-hand [data-h=copied]');ok('the text from the PC is in the phone',await until(async()=>phone.copied==='Адреса з ПК'),phone.copied);
await page.click('.pc-live [data-f=big]');ok('the large view has the video',await until(()=>page.$('.pc-big video:not([hidden])')));await page.click('.pc-big [data-b=mouse]');await wait(400);await shot('w-big');const r2=await (await page.$('.pc-big video')).boundingBox();mine.length=0;
await page.mouse.click(r2.x+r2.width*.25,r2.y+r2.height*.8);ok('a finger clicks that place on the video',await acts(a=>a.k==='click'&&Math.abs(a.x-.8)<.01&&Math.abs(a.y-.75)<.01),JSON.stringify(mine));await page.click('.pc-big [data-b=x]');
await tab('home');ok('the line closes when nobody looks',await until(async()=>{tell({do:'wired'});return (await heard('wired'))?.wired===false}));await tab('pc');ok('and comes back',await until(()=>page.$('.pc-live video:not([hidden])'),25000));
tell({do:'switch',on:false});await heard('on');ok('switched off is seen',await until(()=>text('.pcs').then(t=>/ще не дозволив/.test(t)),25000));
// update
const sum='a'.repeat(64),look=()=>page.evaluate(async()=>(await import('/phone/update.js')).check());
ok('no release, no button',!phone.got&&!await page.$('.up'));
phone.release=JSON.stringify({version:'1.0.1',notes:'## Що нового\n- Оновлення прямо в додатку\n- Швидший вхід',apk:{urls:['https://oko794314-cmyk.github.io/skynet-releases/a.1','https://oko794314-cmyk.github.io/skynet-releases/a.2'],size:9e6,sha256:sum}});phone.allowed=false;
await tab('home');await look();ok('downloads by itself, in order',await until(async()=>phone.got?.urls.length===2&&phone.got.sum===sum));
ok('says that it is out',await until(()=>text('.hey').then(t=>/1\.0\.1/.test(t)&&/Оновити/.test(t))));await wait(900);await shot('e-update');ok('nothing is installed without a press',!phone.updated);
await page.click('.hey-do');ok('shows what to press',await until(()=>text('.up-sheet').then(t=>/Оновлення прямо в додатку/.test(t)&&/дозвіл/.test(t)&&!/##/.test(t))));await wait(700);await shot('e-steps');
await page.click('.up-sheet [data-up=install]');ok('the press installs',await until(async()=>phone.updated?.sum===sum));await page.keyboard.press('Escape');await wait(300);
await page.evaluate(()=>document.querySelector('.hey')?.remove());await look();await wait(500);ok('says it once',!await page.$('.hey'));ok('the button stays',!!await page.$('.up'));
ok('a strange file is not taken',await page.evaluate(async()=>{const {read}=await import('/phone/update.js');return read('{"version":"1.0.1","apk":{"urls":["x"],"sha256":"no"}}')===null&&read('<html>')===null&&read('{"version":"1.0.1","exe":{}}')===null}));
phone.version='1.0.1';await page.reload();ok('greets after the update',await until(()=>text('.up-hi').then(t=>/1\.0\.1/.test(t)&&/Швидший вхід/.test(t))));await wait(900);await shot('e-hello');
await page.click('.up-hi .btn');await page.reload();await wait(2500);ok('greets once',!await page.$('.up-hi'));ok('up to date: no button',!await page.$('.up'));
await tab('settings');await page.click('.stile[data-page=data]');await wait(1200);await shot('f-about');{ // the keyboard: Android marks the page with a class and makes it lower; everything has to stay in sight
  const mark = require('fs').readFileSync(path.join(P.ROOT, 'mobile/app/app/src/main/java/app/skynet/phone/MainActivity.kt'), 'utf8').match(/classList\.toggle\('([\w-]+)',\$keyboard/)[1], size = page.viewportSize(), narrow = [];
  await page.evaluate((c) => document.documentElement.classList.add(c), mark); await page.setViewportSize({ width: size.width, height: Math.round(size.height * 0.58) });
  for (const t of ['home', 'chat', 'pc', 'morning', 'notes', 'defense', 'settings', 'account']) { await tab(t); await wait(250); if (await page.evaluate(() => document.querySelector('#main').getBoundingClientRect().width < innerWidth - 2)) narrow.push(t); }
  ok('the keyboard hides no page', !narrow.length, narrow.join());
  await page.setViewportSize(size); await tab('home'); await wait(400); await page.click('.ph-home input,.ph-home .pi-ghost,.ph-home textarea'); await page.setViewportSize({ width: size.width, height: Math.round(size.height * 0.58) }); await wait(500); await shot('k-home');
  ok('the field of the first page is over the keyboard', await page.evaluate(() => { const e = document.activeElement, r = e.getBoundingClientRect(); return e.matches('input,textarea') && r.top > 0 && r.bottom < innerHeight; }));
  await tab('chat'); await page.click('.pi-ghost'); await wait(700); await shot('k-chat');
  ok('the field of the chat is over the keyboard', await page.evaluate(() => { const r = document.querySelector('.pi textarea').getBoundingClientRect(); return document.activeElement.matches('.pi textarea') && r.width > 300 && r.top > 0 && r.bottom < innerHeight; }));
  await page.evaluate((c) => { document.activeElement.blur(); document.documentElement.classList.remove(c); }, mark); await page.setViewportSize(size); await wait(300);
}
{ // the exchange with the account: what came is on the screen at once, what was made here is there at once
  const took = await page.evaluate(async () => {
    const { store } = await import('/core/lib.js'), api = globalThis.skynetPhone.api, till = async (f) => { const t = performance.now(); while (performance.now() - t < 9000) { if (await f()) return Math.round(performance.now() - t); await new Promise((r) => setTimeout(r, 40)); } return 9999; };
    const note = (id) => ({ id, tab: 'T', title: 'Card', items: [] });
    await api('/account/v1/sync', 'POST', { items: [{ kind: 'note', id: 'fromafar', data: note('fromafar'), base: 0, updated: Date.now() / 1000 }] });
    const came = await till(() => store.get('notes', []).some((n) => n.id === 'fromafar'));
    store.set('notes', [note('made1here'), ...store.get('notes', [])]);
    const went = await till(async () => { let since = 0; for (;;) { const p = await api(`/account/v1/sync?since=${since}`); if (p.items.some((x) => x.id === 'made1here')) return true; if (!p.more) return false; since = p.rev; } });
    return { came, went };
  });
  ok('the exchange takes about a second', took.came < 1500 && took.went < 2000, JSON.stringify(took)); console.log('   exchange, ms:', JSON.stringify(took));
}
{ // while an update downloads only the number changes
  let next, go; phone.slow = async (part) => { next = part; await new Promise((y) => { go = y; }); };
  const was = phone.release;
  phone.release = JSON.stringify({ version: '1.0.12', apk: { urls: ['https://oko794314-cmyk.github.io/skynet-releases/a.8'], size: 9e6, sha256: 'c'.repeat(64) } });
  await tab('home'); await look();
  const up = () => text('header .up');
  ok('the circle shows how much is here', await until(() => up().then((t) => /50%/.test(t))));
  await wait(700);
  await page.evaluate(() => { const b = document.querySelector('header .up'); b.mine = 1; b.starts = 0; b.addEventListener('animationstart', () => { b.starts += 1; }); });
  const same = () => page.evaluate(() => { const b = document.querySelector('header .up'); return b.mine === 1 && b.starts === 0; });
  await page.click('header .up'); await until(() => page.$('.up-sheet .up-bar'));
  await page.evaluate(() => { document.querySelector('.up-bar').mine = 1; });
  await next(0.61); await next(0.62);
  ok('only the number changes', await until(() => up().then((t) => /62%/.test(t))) && await same() && /62%/.test(await text('.up-sheet .up-bar')) && await page.evaluate(() => document.querySelector('.up-bar').mine === 1));
  await wait(500); await shot('e-coming');
  go(); ok('the circle stays when all is here', await until(() => page.$('header .up svg')) && await same());
  phone.slow = null; phone.release = was; await page.keyboard.press('Escape');
  await look(); await tab('settings'); await page.click('.stile[data-page=data]'); await wait(900);
}
phone.got=null;phone.beta=JSON.stringify({version:'1.0.9',apk:{urls:['https://github.com/oko794314-cmyk/skynet-releases/releases/download/v1.0.9/Skynet.apk'],size:9e6,sha256:'b'.repeat(64)}});ok('early updates are off at first',!phone.early&&!phone.got);await page.click('label.sw:has([data-early])');ok('switched on, the early version comes',await until(async()=>phone.early===true&&/v1\.0\.9/.test(phone.got?.urls[0])));await page.click('label.sw:has([data-early])');ok('switched off, it is not offered',await until(async()=>phone.early===false&&!await page.$('.set[data-upd] [data-up=go]')));
ok('versions compare',await page.evaluate(async()=>{const {newer,nice}=await import('/phone/update.js');return newer('v1.0.1','1.0.0')&&newer('v1.10.0','1.9.9')&&!newer('v1.0.0','1.0.0')&&nice('v1.0.0')==='1.0'}));
// the other language
await page.reload();await wait(1500);await tab('settings');await wait(400);await page.click('.stile[data-page=look]');await wait(500);await page.click('[data-lang=en]');await wait(2500);
const left={},seen=async n=>{await wait(900);await shot(`en-${n}`);left[n]=await page.evaluate(()=>{const o=[],w=document.createTreeWalker(document.body,4);for(let n;n=w.nextNode();){const e=n.parentElement;if(/[А-Яа-яІіЇїЄєҐґ]/.test(n.nodeValue)&&!e.closest('script,style,[data-own],.me-msg,.said')&&e.checkVisibility())o.push(n.nodeValue.trim())}for(const e of document.querySelectorAll('[placeholder],[aria-label]'))for(const a of ['placeholder','aria-label']){const v=e.getAttribute(a);if(v&&/[А-Яа-яІіЇїЄєҐґ]/.test(v)&&e.checkVisibility())o.push(v)}return [...new Set(o)]})};
ok('English',await until(()=>page.textContent('#bar').then(t=>/Home/.test(t))),await text('#bar'));
await page.evaluate(async()=>(await import('/phone/alarm.js')).put({time:'07:30',days:[0,2]}));for(const t of ['home','chat','morning','notes','defense','account','settings']){await tab(t);await seen(t)}
tell({do:'switch',on:true});await heard('on');await tab('pc');await until(()=>page.$('.pc-tools:not([hidden])'),25000);await seen('pc');for(const k of ['mouse','keys','sound']){await page.click(`.pc-tools [data-k=${k}]`);await seen(k)}
{const own=/^(С|Домашній|Світ|.*Світ|Remove Домашній|(Відкриваю|Opening) .*)$/,rest=Object.entries(left).flatMap(([n,l])=>l.filter(x=>!own.test(x)).map(x=>`${n}: ${x}`));ok('nothing Ukrainian is left',!rest.length,rest)}
ok('no errors',!phone.errors.length,phone.errors);console.log(bad?`${bad} bad`:'all good');pc.kill();process.exit(bad?1:0)
})().catch(e=>{console.error(e);process.exit(1)});
