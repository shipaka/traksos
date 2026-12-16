import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,devices} from 'playwright';
import {resolve,extname} from 'node:path';
// Only a renderer contract: a reviewed engineering source remains unpublished.
const base='http://techbase-m240-readback.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const from=process.env.QA_M240_SOURCE??'docs/technical-base/abit-m240-russian-cards-3-20261213.json';
const cata=JSON.parse(await fs.readFile(from,'utf8'));
const c=cata.cards.find(x=>x.code==='641:2'&&x.format==='SPN_FMI');assert.ok(c&&c.releaseStatus==='editorial_review'&&c.vehicleVariants.length===0&&c.pinout===null&&c.location===null&&c.measurements===null&&c.sourcePage===17);
const reply=()=>({
 page:1,pageSize:50,total:1,unfilteredTotal:1,groups:[],hasMore:false,records:[{
 id:'m240-editorial-preview',revision:'QA-EDITORIAL-PREVIEW',protocol:'J1939',code:c.code,make:'АБИТ',ecu:'M240',
 title_ru:c.nodeRu,title_en:'',detail_ru:c.meaningRu+'\nЧто посмотреть в отчёте: '+c.reviewSavedDataRu,detail_en:null,
 source_url:cata.source.url,applicability:[],
 }]});
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
try{for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]])for(const audience of ['driver','master']){
 const ctx=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const seen=[],writes=[],external=[],errors=[];
 try{
 await ctx.addInitScript(({token,audience})=>{localStorage.setItem('traksos.token',token);localStorage.setItem('traksos.mode',audience==='master'?'performer':'client');localStorage.setItem('traksos.cookie','1');},{token:'fixture-'+audience,audience});
 await ctx.routeWebSocket('**/ws?*',()=>{});
 await ctx.route('**/*',async r=>{const q=r.request(),u=new URL(q.url());if(u.origin!==base){external.push(u.origin);return r.abort();}
  if(q.method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
  if(q.method()!=='GET'){writes.push(q.method()+' '+u.pathname);return r.abort();}
  if(u.pathname==='/api/techbase/dtc'){
   const k=u.searchParams.get('code');seen.push([u.searchParams.get('audience'),k]);
   return r.fulfill({json:k===c.code?reply():{page:1,pageSize:50,total:0,unfilteredTotal:0,groups:[],hasMore:false,records:[]}});
  }
  if(u.pathname==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:revision}});
  if(u.pathname==='/api/me')return r.fulfill({json:audience==='master'?
   {id:'qa-master',name:'Учебный мастер',roles:['master'],performer:{id:'qa-master',kind:'master',line_status:'online',online:true,approved:true,status:'active',verification:'approved',specialties:['electric']}}:
   {id:'qa-owner',name:'Учебный водитель',roles:['client','owner']}});
  if(u.pathname==='/api/techbase')return r.fulfill({json:{audiences:audience==='master'?['driver','master']:['driver'],documents:[]}});
  if(u.pathname.startsWith('/api/'))return r.fulfill({json:[]});
  const file=resolve(root,u.pathname==='/'?'index.html':'.'+u.pathname);
  if(!file.startsWith(root+'/'))return r.abort();
  return r.fulfill({path:file,contentType:mime[extname(file)]}).catch(()=>r.fulfill({status:404}));
 });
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
 // Keep editorial provenance in the fixture, but do not expose it on reader cards.
  assert.ok(['http:','https:'].includes(new URL(cata.source.url).protocol));
  assert.ok(!(await pane.innerText()).includes(cata.source.url),'editorial source URL must not be shown to readers');
 const article=pane.getByRole('article').filter({hasText:c.meaningRu});
 assert.equal(await article.count(),1);
 assert.equal(await article.locator('a, img, svg, figure').count(),0,'an editorial code cannot masquerade as an in-card diagram');
 assert.equal(await article.getByText('Характеристики',{exact:true}).count(),0);
 await pane.getByLabel('FMI',{exact:true}).fill('9');
 await pane.getByRole('button',{name:'Найти расшифровку',exact:true}).click();
 await pane.getByText('Опубликованных расшифровок для этого запроса пока нет. Это не означает отсутствие неисправности.',{exact:true}).waitFor();
 assert.equal(await article.count(),0,'a neighboring FMI must never reuse the previous answer');
 assert.deepEqual(seen,[[audience,c.code],[audience,'641:9']]);
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
 console.log('PASS real TechBase render, editorial fixture only; exact pair, Russian answer, unknown applicability, no physical diagram and no FMI substitution',audience,w,h);
 }finally{await ctx.close();}
}}finally{await b.close();}
