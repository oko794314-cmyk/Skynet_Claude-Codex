// The alarm clock, the notes on a phone and where the snow lies. Without any server.   node mobile/check/alarm.js [folder for pictures]
const P=require('./phone.js'),path=require('path'),shots=process.argv[2];let bad=0;const ok=(n,y,m='')=>{if(!y)bad++;console.log(y?'  ok':'FAIL',n,y?'':m)};
(async()=>{
const s=await P.serve(),b=await P.chromium.launch(),phone={};const {page}=await P.openPhone(b,`http://127.0.0.1:${s.address().port}/`,phone);
const wait=t=>page.waitForTimeout(t),tab=t=>page.evaluate(async x=>(await import('/core/shell.js')).openTab(x),t),text=q=>page.textContent(q).then(t=>t.replace(/\s+/g,' ').trim()),shot=n=>shots&&page.screenshot({path:path.join(shots,`al-${n}.png`)});
await page.addInitScript(()=>{let real;Object.defineProperty(globalThis,'SkynetSnowDraw',{configurable:true,get:()=>real,set(f){real=(...a)=>{const o=f(...a),w=o.windows;o.windows=l=>{globalThis.lies=l;w(l)};return o}}})});
await page.fill('.welcome [name=n]','Світ');await page.click('.welcome .btn.main');await wait(1500);await page.reload();
// a slow phone: the snow is measured while the section still slides in
await tab('chat');const slow=await page.addStyleTag({content:'.fx-in>*{animation-duration:3s!important}'});await tab('home');await wait(500);
const edges=()=>page.evaluate(()=>['.next','.line','#bar'].map((q,i)=>{const r=document.querySelector(q).getBoundingClientRect(),l=(globalThis.lies||[]).find(x=>x[0]===[1,2,3][i]);return l&&Math.abs(l[2]-r.y)<1.5&&l[1]>r.x+8&&l[1]+l[3]<r.right-8}));
await wait(2600);ok('snow lies on the edges, clear of the corners',(await edges()).every(Boolean),JSON.stringify(await edges()));
await page.evaluate(()=>{document.querySelector('.greet').style.marginTop='60px'});await wait(1300);ok('…and follows a card that moved',(await edges()).every(Boolean));
await slow.evaluate(x=>x.remove());await tab('morning');await wait(1300);ok('no alarm yet',/Поставити/.test(await text('.al-card')));
await page.click('.al-card');await page.fill('.al-edit [name=time]','07:30');for(const d of [0,1,2,3,4])await page.click(`.al-days [data-day="${d}"]`);await page.click('.al-edit .btn.main');await wait(500);
ok('Android gets the alarm',JSON.stringify(phone.clocks)==='[{"id":1,"time":"07:30","days":[0,1,2,3,4],"title":"","on":true}]',JSON.stringify(phone.clocks));ok('the plan shows it',/07:30/.test(await text('.al-card')));
await page.click('.al-card');await wait(400);await shot('list');await page.click('.al-list .sw');await wait(300);ok('the switch turns it off',phone.clocks[0].on===false);
await page.click('[data-al=edit]');await page.click('.al-drop');await wait(500);ok('it can be removed',phone.clocks.length===0);await page.evaluate(()=>document.querySelectorAll('dialog[open]').forEach(d=>d.close()));
ok('the agent changes only what it names',await page.evaluate(async()=>{const a=await import('/phone/alarm.js');const x=await a.put({time:'06:00',days:[5],title:'Море'});const y=await a.put({id:x.id,time:'06:30'});return y.time==='06:30'&&y.title==='Море'&&y.days[0]===5}));
await page.evaluate(async()=>{const {notes}=await import('/tabs/notes.js');notes.save([1,2,3].map(i=>({id:'n'+i,tab:'Т'+i,title:'Картка '+i,text:'текст',items:[]})))});
await tab('notes');await wait(600);await page.click('[data-n=view]');await wait(900);await shot('wall');
ok('all cards lie one under another, below the buttons',await page.evaluate(()=>{const r=[...document.querySelectorAll('.nt-wall .nt')].map(x=>x.getBoundingClientRect()),top=document.querySelector('.ph .acts').getBoundingClientRect().bottom;return r.length===3&&r[0].top>=top&&r.every((x,i)=>!i||x.top>=r[i-1].bottom)}));
ok('no errors',!phone.errors?.length,JSON.stringify(phone.errors));console.log(bad?`${bad} bad`:'all good');process.exit(bad?1:0)})().catch(e=>{console.error(e);process.exit(1)});
