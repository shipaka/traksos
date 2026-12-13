import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,devices} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL??process.env.PUBLIC_URL;
const from=process.env.QA_M240_SOURCE;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.TRAKSOS_RUN_DISPOSABLE_SCENARIO,'true');
const health=await fetch(base+'/api/health').then(x=>x.json());assert.ok(health.sandbox&&health.db);
const cata=JSON.parse(await fs.readFile(from,'utf8'));
const c=cata.cards.find(x=>x.code==='641:2'&&x.format==='SPN_FMI');assert.ok(c&&c.releaseStatus==='editorial_review'&&c.vehicleVariants.length===0&&c.pinout===null);
const reply=()=>({
 page:1,pageSize:50,total:1,unfilteredTotal:1,groups:[],hasMore:false,records:[{
 id:'m240-editorial-preview',revision:'QA-EDITORIAL-PREVIEW',protocol:'J1939',code:c.code,make:'АБИТ',ecu:'M240',
 title_ru:c.nodeRu,title_en:'',detail_ru:c.meaningRu+'\nЧто посмотреть в отчёте: '+c.reviewSavedDataRu,detail_en:null,
 source_url:cata.source.url,applicability:[],
 }]});
const tokens={};
for(const [role,audience] of [['owner','driver'],['master','master']]){
 const r=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});
 assert.equal(r.status,200);tokens[audience]=(await r.json()).token;
 const hdr={authorization:'Bearer '+tokens[audience]};
 for(const kind of ['privacy','client','performer']){
  const offer=await fetch(base+'/api/offers/current/'+kind,{headers:hdr}).then(x=>x.json());
  if(offer?.id)await fetch(base+'/api/offers/'+offer.id+'/accept',{method:'POST',headers:{...hdr,'content-type':'application/json'},body:'{}'});
 }
 const rr=await fetch(base+'/api/techbase/dtc?'+new URLSearchParams({audience,code:c.code}),{headers:hdr});
 assert.equal(rr.status,200);
 const existing=await rr.json();
 assert(!existing.records.some(x=>x.detail_ru?.includes(c.meaningRu)));
 console.log(JSON.stringify({audience,baselineCount:existing.total,existingTitles:existing.records.map(x=>[x.make,x.ecu,x.title_ru??x.title_en]),editorialLive:false}));
}
const b=await chromium.launch(process.env.QA_CHROMIUM?{executablePath:process.env.QA_CHROMIUM,args:['--disable-dev-shm-usage']}:{}); 
try{for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]])for(const audience of ['driver','master']){
 const ctx=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const seen=[],writes=[],external=[],errors=[];
 try{
 await ctx.addInitScript(({token,audience})=>{localStorage.setItem('traksos.token',token);localStorage.setItem('traksos.mode',audience==='master'?'performer':'client');localStorage.setItem('traksos.cookie','1');},{token:tokens[audience],audience});
 await ctx.route('**/*',r=>{const q=r.request(),u=new URL(q.url());if(u.origin!==base){external.push(u.origin);return r.abort();}
  if(q.method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.continue();
  if(q.method()!=='GET'){writes.push(q.method()+' '+u.pathname);return r.abort();}
  if(u.pathname==='/api/techbase/dtc'){
   const k=u.searchParams.get('code');seen.push([u.searchParams.get('audience'),k]);if(k===c.code)return r.fulfill({json:reply()});
  }
  return r.continue();});
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(7500);
 await p.goto(base+'/#/techbase/'+audience);
 await p.getByRole('button',{name:'Коды',exact:true}).click();
 const pane=p.getByRole('region',{name:'Коды неисправностей'});
 await pane.getByLabel('Формат поиска кода').selectOption('spn');
 await pane.getByLabel('SPN',{exact:true}).fill('641');await pane.getByLabel('FMI',{exact:true}).fill('2');
 await pane.getByRole('button',{name:'Найти расшифровку',exact:true}).click();
 await pane.getByRole('heading',{name:c.code+' — '+c.nodeRu,exact:true}).waitFor();
 await pane.getByText(c.meaningRu,{exact:false}).waitFor();
 await pane.getByText(c.reviewSavedDataRu,{exact:false}).waitFor();
 assert.equal(await pane.getByText('Общий поиск по коду: применимость к вашей машине не подтверждена.',{exact:true}).count(),1);
 assert.equal(await pane.getByText('Привязка к конкретной модели не подтверждена.',{exact:true}).count(),1);
 assert.equal(await pane.getByText('Источник: '+cata.source.url,{exact:true}).count(),1);
 assert.deepEqual(seen,[[audience,c.code]]);
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
 if(process.env.QA_SHOTS){await pane.getByRole('heading',{name:c.code+' — '+c.nodeRu,exact:true}).evaluate(e=>e.scrollIntoView({block:'center'}));await p.screenshot({path:process.env.QA_SHOTS+'/'+audience+'-'+w+'.png'});}
 console.log('PASS real TechBase render, editorial fixture only; exact pair, Russian answer, unknown applicability, no external click',audience,w,h);
 }finally{await ctx.close();}
}}finally{await b.close();}
