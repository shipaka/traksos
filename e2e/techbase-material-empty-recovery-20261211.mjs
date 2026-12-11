import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';

const base=process.env.PUBLIC_URL;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.SANDBOX_INSTANCE,'true');
const ticket=issueSandboxTicket('owner',process.env.SANDBOX_SHARED_SECRET);
const login=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket})});
assert.equal(login.status,200);
const {token}=await login.json();
const headers={authorization:'Bearer '+token,'content-type':'application/json'};
for(const k of ['privacy','client']){
 const o=await fetch(base+'/api/offers/current/'+k,{headers}).then(r=>r.json());
 if(o?.id) assert.ok((await fetch(base+'/api/offers/'+o.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
}
const catalog=await fetch(base+'/api/techbase?audience=driver',{headers}).then(r=>r.json());
assert.ok(catalog.documents.length>2);
const chosen=catalog.documents.find(x=>x.system!==catalog.documents[0].system&&!catalog.documents.some(y=>y.system!==x.system&&y.title===x.title));
assert.ok(chosen?.title);
const wrongSystem=catalog.documents.find(x=>x.system!==chosen.system).system;
const shots=process.env.QA_LOG;if(shots)await mkdir(shots,{recursive:true});
const browser=await chromium.launch(process.env.QA_CHROMIUM?{executablePath:process.env.QA_CHROMIUM}:{});
try{
for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
 const p=await browser.newPage({viewport:{width,height},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(9000);
 await p.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');},token);
 await p.goto(base+'/#/techbase/driver');
 const filters=p.getByRole('region',{name:'Поиск технических материалов'});
 const make=filters.getByLabel('Марка техники',{exact:true});
 const empty=p.getByText(/Для выбранных условий пока нет подтверждённых материалов/);
 const results=p.locator('#techbase-material-recovery');
 const withinViewport=async locator=>locator.evaluate(el=>{
   const r=el.getBoundingClientRect();const head=document.querySelector('header.top');const nav=document.querySelector('.tabbar');
   const bounds=nav?.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;
   const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
   return r.top>=(head?.getBoundingClientRect().bottom??0) && r.bottom<=bounds && (hit===el||el.contains(hit));
 });
 await p.locator('.techbase-page .between .pill').filter({hasText:/найдено/}).first().waitFor();
 await make.fill('МаркаКоторойНет');
 await empty.waitFor();
 const reset=p.getByRole('button',{name:'Сбросить все фильтры',exact:true});
 await reset.press('Enter');
 await results.filter({hasText:/Фильтры сброшены/}).waitFor();
 assert.equal(await make.inputValue(),'');
 assert.equal(await make.evaluate(el=>el===document.activeElement),true);
 assert.equal(await withinViewport(make),true,'keyboard focus stays above mobile footer');
 assert.match(await results.textContent(),/Найдено материалов: [1-9]/);
 if(shots)await p.screenshot({path:shots+'/reset-'+width+'.png'});
 await make.fill('МаркаКоторойНет');
 await empty.waitFor();
 await reset.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 if(width<900)await reset.tap();else await reset.click();
 await results.filter({hasText:/Фильтры сброшены/}).waitFor();
 assert.equal(await results.evaluate(el=>el===document.activeElement),true,'tap/click does not summon the keyboard');
 assert.equal(await withinViewport(results),true);
 const system=filters.locator('label').filter({has:p.getByText('Система',{exact:true})}).locator('select');
 await system.selectOption(wrongSystem);
 const query=filters.getByLabel('Название, модель или система',{exact:true});
 await query.fill(chosen.title);
 await empty.waitFor();
 await p.getByRole('button',{name:'Снять фильтр системы',exact:true}).press('Enter');
 await results.filter({hasText:'Фильтр системы снят.'}).waitFor();
 assert.equal(await system.inputValue(),'');
 assert.equal(await query.inputValue(),chosen.title);
 assert.equal(await system.evaluate(el=>el===document.activeElement),true);
 assert.equal(await withinViewport(system),true);
 assert.match(await results.textContent(),/Найдено материалов: [1-9]/);
 assert.deepEqual(errors,[]);
 console.log('PASS TechBase materials '+width+'×'+height+' keyboard, pointer, exact system removal');
 await p.close();
}
}finally{await browser.close();}
