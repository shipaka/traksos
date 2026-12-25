import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://guest-visual-qa.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown',baseline=process.env.QA_VISUAL_BASELINE==='1';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const records=[];
try{for(const [width,height] of [[320,568],[360,780],[390,844],[430,932],[568,320],[900,700],[1024,768],[1040,768],[1199,840],[1200,840],[1363,936],[1440,900],[1536,864]]){
 const desk=width>=900,ctx=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(desk?{}:{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);const errors=[],writes=[],m={width,height,desk,errors,writes};
 try{
 page.on('pageerror',e=>errors.push(String(e)));
 await ctx.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
  if(q.method()!=='GET'){writes.push(q.method()+' '+a);return r.abort();}
  if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
  if(a.startsWith('/api/'))return r.fulfill({json:[]});
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
 });
 const shot=s=>process.env.QA_SHOTS?page.screenshot({path:process.env.QA_SHOTS+'/'+width+'-'+s+'.png',animations:'disabled'}):Promise.resolve();
 let home=()=>page.goto(base+'/#/');
 await home();
 const app=page.locator('.owner20-bottom-app');await app.waitFor();
 {
  const cards=page.locator('.owner20-quick>a');assert.equal(await cards.count(),5);
  const routes=['van','tow','sto','consult'];
  m.quick=await cards.evaluateAll(links=>links.map(a=>{
   const r=a.getBoundingClientRect(),img=a.querySelector('.tr-service-illustration'),i=img?.getBoundingClientRect(),s=img?getComputedStyle(img):null;
   const cs=getComputedStyle(a),copy=a.querySelector(".owner20-quick-copy")?.getBoundingClientRect();
   return {route:a.getAttribute('href'),x:r.x,y:r.y,w:r.width,h:r.height,border:cs.borderLeftWidth,
     background:s?.backgroundImage,size:s?.backgroundSize,position:s?.backgroundPosition,
     covers:!!i&&i.width>=r.width-2&&i.height>=r.height-2,contained:!!i&&i.x>=r.x&&i.y>=r.y&&i.right<=r.right+1&&i.bottom<=r.bottom+1,copyClear:!!i&&!!copy&&(copy.right<=i.left+1||copy.bottom<=i.top+1||i.right<=copy.left+1||i.bottom<=copy.top+1),iw:i?.width??0,ih:i?.height??0,text:a.querySelector('b')?.innerText};
  }));
  assert.deepEqual(m.quick.slice(0,4).map(x=>x.route),routes.map(x=>'#/explore/'+x));
  if(!baseline){
   assert.ok(m.quick.every(x=>x.border==='1px'&&x.text));
   // 900–1199: intentional two/three-column reflow, no overlapping cards
   // or cropped label. At 1200+ retain the exact approved wide photo tiles.
   for(let i=0;i<5;i++)for(let j=i+1;j<5;j++){
    const a=m.quick[i],b=m.quick[j];
    assert.ok(a.x+a.w+5<=b.x||b.x+b.w+5<=a.x||a.y+a.h+5<=b.y||b.y+b.h+5<=a.y,JSON.stringify({a,b}));
   }
   assert.ok(m.quick.slice(0,4).every(x=>x.background?.includes(desk?'traksos-service-scenes-desktop-hq.webp':'traksos-service-scenes-shared.webp')));
   if(width>=1200)assert.ok(m.quick.slice(0,4).every(x=>x.covers&&x.size==='400% auto'));
   else assert.ok(m.quick.slice(0,4).every(x=>x.contained&&x.copyClear&&x.iw>=90&&x.ih>=50&&x.size==='400% 100%'),JSON.stringify(m.quick));
   assert.equal(new Set(m.quick.slice(0,4).map(x=>x.position)).size,4);
  }
  await cards.first().scrollIntoViewIfNeeded();await shot('services');
 }
 await app.scrollIntoViewIfNeeded();
 m.phone=await app.evaluate(async el=>{
  const phone=el.querySelector('.traksos-app-phone'),copy=el.querySelector('.traksos-app-preview-copy'),img=phone?.querySelector('.traksos-app-phone-icon'),dock=document.querySelector('.trakbot-dock');
  if(img&&!img.complete)await img.decode().catch(()=>{});
  const a=el.getBoundingClientRect(),p=phone?.getBoundingClientRect(),d=dock?.getBoundingClientRect();
  const between=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
  const copyBox=copy?.getBoundingClientRect();
  return {preview:phone?.querySelectorAll('.traksos-app-phone-services>span').length, hasWorkdesk:phone?.innerText.includes('Рабочий стол'), copyOverlap:!!p&&!!copyBox&&between(p,copyBox), isLink:el.matches('a'),links:[...el.querySelectorAll('a')].map(a=>a.getAttribute('href')),w:p?.width??0,h:p?.height??0,cardW:a.width,
   copyAboveFull:!!p&&!!copyBox&&copyBox.bottom<=p.top+1&&copyBox.width>=a.width-40,
   within:!!p&&p.left>=a.left-1&&p.right<=a.right+1&&p.top>=a.top-1&&p.bottom<=a.bottom+1,
   overlaps:!!p&&!!d&&between(p,d),brand:!!img?.naturalWidth,
   overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,bot:document.querySelectorAll('.trakbot-dock-launcher').length,
   externalFixed:phone?getComputedStyle(phone).position==='fixed':false};
 });
 assert.ok(m.phone.brand&&m.phone.overflow<=1&&m.phone.bot===1&&!m.phone.externalFixed);
 if(!baseline){assert.ok(m.phone.within&&!m.phone.overlaps&&!m.phone.copyOverlap,JSON.stringify(m.phone));assert.deepEqual(m.phone.links,['#/company']);assert.equal(m.phone.preview,4);assert.ok(m.phone.hasWorkdesk);assert.ok(!m.phone.isLink&&m.phone.w>=(desk?149:100)&&m.phone.h>=(desk?240:168),JSON.stringify(m.phone));}
 if(!baseline&&width<=430)assert.ok(m.phone.copyAboveFull&&m.phone.w>=125,'Portrait copy must have the full width without shrinking the phone: '+JSON.stringify(m.phone));
 if(!baseline){
  const note=app.locator('.owner20-app-note'), info=app.locator('.owner20-app-info');
  assert.match(await note.innerText(),/Ссылка на скачивание появится после публикации/);
  const measure=()=>app.evaluate(el=>{
   const note=el.querySelector('.owner20-app-note').getBoundingClientRect();
   const action=el.querySelector('.owner20-app-info').getBoundingClientRect();
   const frame=el.getBoundingClientRect();
   return {gap:action.top-note.bottom,actionHeight:action.height,
    contained:action.top>=frame.top&&action.bottom<=frame.bottom+1&&action.right<=frame.right+1};
  });
  const check=box=>{
   assert.ok(box.gap>=6,'App info action overlaps its release note: '+JSON.stringify(box));
   assert.ok(box.actionHeight>=44&&box.contained,JSON.stringify(box));
  };
  check(await measure());
  if(desk){await info.hover();check(await measure());}
  await info.focus();check(await measure());
  await shot('app');
  await info.press('Enter');await page.waitForFunction(()=>location.hash==='#/company');
  await page.goBack();await app.waitFor();check(await measure());
 }else await shot('app');
 {
  for(const key of ['van','tow','sto','consult']){
   await home();const link=page.locator('.owner20-quick>a[href="#/explore/'+key+'"]');
   await link.press('Enter');await page.waitForFunction(k=>location.hash==='#/explore/'+k,key);
  }
 }
 await page.goto(base+'/#/login');
 const actions=page.locator('.auth-entry-options>button');await actions.first().waitFor();
 assert.equal(await actions.count(),2);m.auth=[];
 if(!baseline)await page.waitForFunction(()=>document.activeElement?.matches('.tr-auth-close'));
 const style=el=>{const s=getComputedStyle(el);return [s.borderTopColor,s.backgroundColor,s.color,s.outlineColor];};
 // Complete the keyboard checks before synthesizing mouse clicks; moving the
 // pointer off a pressed button can legitimately change the modality.
 for(let i=0;i<2;i++){
  const action=actions.nth(i);
  if(!baseline){
   for(let hop=0;hop<24;hop++){
    await page.keyboard.press('Tab');
    if(await action.evaluate(el=>document.activeElement===el&&el.matches(':focus-visible')))break;
   }
   await page.waitForFunction(i=>{
    const el=document.querySelectorAll('.auth-entry-options>button')[i];
    if(!el||document.activeElement!==el||!el.matches(':focus-visible'))return false;
    const cs=getComputedStyle(el);return cs.borderTopColor==='rgb(245, 174, 106)'&&cs.outlineColor==='rgb(255, 209, 150)'&&cs.outlineStyle==='solid';
   },i);
  }else await action.focus();
  m.auth.push({atFocus:await action.evaluate(style),atActive:null});
 }
 if(desk){
  for(let i=0;i<2;i++){
   const action=actions.nth(i);
   await action.hover();await page.mouse.down();
   if(!baseline)await page.waitForFunction(i=>{
    const el=document.querySelectorAll('.auth-entry-options>button')[i];
    if(!el||!el.matches(':active'))return false;
    const cs=getComputedStyle(el);return cs.backgroundColor==='rgb(246, 191, 125)'&&cs.color==='rgb(35, 34, 41)';
   },i);
   m.auth[i].atActive=await action.evaluate(style);
   await page.mouse.move(1,1);await page.mouse.up();
  }
 }
 await shot('auth');assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);records.push(m);console.log(JSON.stringify(m));
 }catch(e){console.error(JSON.stringify(m),String(e),(await page.locator('body').innerText()).slice(0,2200));throw e;}
 finally{await ctx.close();}
}}finally{if(process.env.QA_METRICS)await fs.writeFile(process.env.QA_METRICS,JSON.stringify(records,null,2));await b.close();}
