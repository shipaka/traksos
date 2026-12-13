// Local UI acceptance for all four moderator cards, including 568×320.
import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const out=process.env.QA_LOG??'/tmp/moderator-mobile-panel';
await mkdir(out,{recursive:true});
const before=process.env.QA_VISUAL_BASELINE==='1';
const q=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},
 body:JSON.stringify({ticket:issueSandboxTicket('moderator',process.env.SANDBOX_SHARED_SECRET)})});
assert.equal(q.status,200);
const {token}=await q.json();
const headers={authorization:'Bearer '+token,'content-type':'application/json'};
const offer=await fetch(base+'/api/offers/current/privacy',{headers}).then(r=>r.json());
if(offer?.id)assert.ok((await fetch(base+'/api/offers/'+offer.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const options=[['Проверка мастеров','Нет документов, ожидающих проверки'],['Подозрительные сообщения','Ничего подозрительного'],['Обращения','Найдено: 0'],['Споры и жалобы','Открытых дел во всей очереди']];
try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async ([width,height])=>{
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(9000);
 try{
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await c.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','moderator');},token);
  await c.route('**/*',r=>new URL(r.request().url()).origin===base&&r.request().method()==='GET'?r.continue():r.abort());
  await p.goto(base+(width<900?'/#/moderation':'/#/moderation/cases'));
  const panel=p.locator('#moderator-desk-panel');
  if(width<900){
   const grid=p.locator('.moderator-action-grid');
   for(const [label,text] of options){
    const card=grid.getByRole('button',{name:new RegExp(label)});
    await card.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await card.tap();await panel.getByText(text,{exact:false}).first().waitFor();
    assert.equal(await card.getAttribute('aria-pressed'),'true');
    if(!before)await p.waitForFunction(()=>document.activeElement?.id==='moderator-desk-panel');
    const result=panel.getByText(text,{exact:false}).first();
    const visible=await result.evaluate(el=>{
      const r=el.getBoundingClientRect();const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      return el.contains(hit);
    });
    if(!before){
      const beginning=await panel.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+12));
      });
      assert.ok(beginning,label+' start must be in the unobstructed viewport');
      if(label==='Проверка мастеров')assert.ok(visible,'empty result of verification must be visible');
    }
    if(before&&width===568&&label==='Проверка мастеров')assert.equal(visible,false);
    await p.screenshot({path:out+'/mod-'+width+'-'+options.findIndex(x=>x[0]===label)+'.png'});
    assert.equal(new URL(p.url()).hash,'#/moderation','mobile behavior does not change route semantics');
   }
   const first=grid.getByRole('button',{name:/Споры и жалобы/});
   await first.press('Enter');
   if(!before)await p.waitForFunction(()=>document.activeElement?.id==='moderator-desk-panel');
  }else{
   const tabs=p.getByRole('tablist',{name:'Разделы модерации'});
   const cases=tabs.getByRole('tab',{name:'Споры и жалобы'});
   await cases.focus();await cases.press('ArrowRight');
   const selected=tabs.getByRole('tab',{name:'Обращения'});
   assert.equal(await selected.getAttribute('aria-selected'),'true');
   assert.ok(await selected.evaluate(e=>e===document.activeElement));
   await panel.getByText('Найдено: 0',{exact:false}).first().waitFor();
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',width,height,before?'before':'visible moderator panel');
 }finally{await c.close();}
}));}finally{await browser.close();}
