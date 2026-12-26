import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const origin='http://training-fixture.invalid', rev=process.env.QA_BUILD_REV??'unknown',root=resolve('web/dist');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const names={owner:['client','owner'],driver:['client','driver'],master:['master'],tow:['master','tow'],service:['service'],insurer:['insurer'],inspection:['inspection_operator'],courier:['courier'],moderator:['moderator'],admin:['admin']};
const roles=Object.keys(names);
const capture=process.env.QA_TRAINING_CAPTURE;
if(capture)await fs.mkdir(capture,{recursive:true});
let failures=0;
const contrast=(a,b)=>{const l=x=>x.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);const x=l(a),y=l(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
 for(const group of [roles.slice(0,5),roles.slice(5)]){
  await Promise.all(group.map(async role=>{
   const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
   const p=await c.newPage();p.setDefaultTimeout(7500);const errors=[],writes=[];
   p.on('pageerror',e=>errors.push(String(e)));
   await c.addInitScript(role=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',role==='master'||role==='tow'?'master':role==='courier'?'courier':'client');localStorage.setItem('traksos.token','fixture-education');},role);
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),k=u.pathname;if(u.origin!==origin)return r.abort();
    const ok=json=>r.fulfill({json});
    if(k==='/api/auth/realtime-ticket'&&q.method()==='POST')return ok({ticket:'fixture-only'});
    if(q.method()!=='GET'){writes.push(k);return r.abort();}
    if(k==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
    if(k==='/api/me')return ok({id:'demo-'+role,name:'Учебный участник',roles:names[role],owner_id:role==='driver'?'demo-owner':null});
    if(k==='/api/offers/current/insurer')return ok(null);
    if(k.startsWith('/api/'))return ok([]);
    const f=resolve(root,k==='/'?'index.html':'.'+k);if(!f.startsWith(root+'/'))return r.abort();
    try{return r.fulfill({path:f,contentType:{'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg'}[extname(f)]});}catch{return r.fulfill({status:404});}
   });
   const idx=role+'-'+width;
   const datum={role,width,height,errors,writes};
   const snap=()=>p.evaluate(()=>{
    const m=document.querySelector('main.tr-training-page'),a=document.activeElement, box=a?.getBoundingClientRect();
    const view=box&&box.top>=0&&box.bottom<=innerHeight&&!!a?.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
    return {heading:m?.querySelector('h1')?.innerText??null,lesson:m?.querySelector('.tr-training-lesson h2')?.innerText??null,
      focus:a?.tagName==='BODY'?'BODY':a?.textContent?.trim().slice(0,115),view:!!view,tabName:a?.tagName,
      extent:document.documentElement.scrollWidth-innerWidth,progress:m?.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')};
   });
   try{
    await p.goto(origin+'/#/training/'+role);await p.locator('main.tr-training-page h1').waitFor();
    await p.waitForFunction(()=>!document.body.innerText.includes('Загружаем ваш кабинет'));
    if(role==='insurer'){
      await p.getByRole('button',{name:'3. Цена полиса и услуги',exact:true}).press('Enter');
      const documentLink=p.getByRole('link',{name:'Открыть раздел',exact:true});
      assert.equal(await documentLink.getAttribute('href'),'#/offer/insurer');
      await documentLink.press('Enter');
      await p.getByRole('heading',{name:'Договор страхового партнёра',exact:true}).waitFor();
      await p.getByText('Документ пока не опубликован',{exact:true}).waitFor();
      assert.equal(new URL(p.url()).hash,'#/offer/insurer');
      await p.goto(origin+'/#/training/'+role);await p.locator('main.tr-training-page h1').waitFor();
    }
    const courses=p.getByRole('navigation',{name:'Все шаги'});
    const n=await courses.getByRole('button').count(); if(n===0)throw Error('No lesson');
    datum.courseBefore=await snap();
    await courses.getByRole('button').last().press('Enter');
    await p.waitForFunction(n=>document.querySelector('main [role=progressbar]')?.getAttribute('aria-valuenow')===String(n),n);
    datum.courseLast=await snap();
    await p.getByRole('button',{name:'Отметить обзор завершённым'}).press('Enter');
    await p.getByText('Обзор ранее отмечен завершённым.',{exact:false}).waitFor();datum.courseEnd=await snap();
    assert.match(datum.courseEnd.focus??'',/Обзор ранее отмечен завершённым/);
    assert.equal(datum.courseEnd.view,true,'completion message is visible above the bars');
    const link=p.getByRole('link',{name:'Открыть быстрый пример'});datum.href=await link.getAttribute('href');
    await link.press('Enter');
    await p.waitForFunction(()=>document.querySelector('main.tr-training-practice h1')||document.body.innerText.includes('Не удалось открыть раздел'),{},{timeout:4200});
    datum.practiceBefore=await snap();
    assert.ok(datum.practiceBefore.heading,'the practice route must render, not fail at the section boundary');
    if(role==='courier')assert.match(datum.practiceBefore.heading,/Курьер — от назначения до вручения/);
    {
     const prog=p.locator('main.tr-training-practice [role=progressbar]');const total=Number(await prog.getAttribute('aria-valuemax'));datum.total=total;
     const controls=p.locator('main.tr-training-practice .tr-training-lesson button').last();
     for(let i=1;i<=total;i++){
      await controls.press('Enter');
      await p.waitForFunction(i=>document.querySelector('main.tr-training-practice [role=progressbar]')?.getAttribute('aria-valuenow')===String(i),i);
      if(i===1){
       datum.practiceFirst=await snap();
       assert.equal(datum.practiceFirst.view,true);
       for(const state of ['focus','hover','active']){
        if(state==='hover')await controls.hover();
        if(state==='active'){
         const b=await controls.boundingBox();assert.ok(b);
         await p.mouse.move(b.x+b.width/2,b.y+b.height/2);await p.mouse.down();
        }
        try{
         const paint=await controls.evaluate(e=>{const c=getComputedStyle(e);return {fg:c.color,bg:c.backgroundColor,img:c.backgroundImage,outline:c.outlineWidth};});
         assert.equal(paint.img,'none');
         const numbers=x=>[...x.matchAll(/\d+/g)].slice(0,3).map(v=>Number(v[0]));
         assert.ok(contrast(numbers(paint.fg),numbers(paint.bg))>=4.5,JSON.stringify(paint));
         if(state==='focus')assert.ok(parseInt(paint.outline)>=2);
        }finally{if(state==='active'){await p.mouse.move(1,1);await p.mouse.up();}}
       }
       if(capture&&['owner','courier','admin'].includes(role))await p.screenshot({path:resolve(capture,idx+'-step.png')});
      }
     }
     datum.practiceEnd=await snap();
     assert.equal(datum.practiceEnd.focus,'Практика завершена');
     assert.equal(datum.practiceEnd.view,true);
     if(capture&&['owner','courier','admin'].includes(role))await p.screenshot({path:resolve(capture,idx+'-end.png')});
     await p.getByRole('button',{name:'Пройти ещё раз'}).press('Enter');
     await p.waitForFunction(()=>document.querySelector('main.tr-training-practice [role=progressbar]')?.getAttribute('aria-valuenow')==='0');
     datum.practiceRestart=await snap();
     assert.equal(datum.practiceRestart.focus,datum.practiceRestart.lesson);
     assert.equal(datum.practiceRestart.view,true);
     assert.equal(datum.practiceRestart.extent,0);
    }
    assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
    console.log('PASS',idx,'overview focus, practice route and restart, CTA contrast and safe simulation');
   }catch(e){failures++;datum.error=String(e);datum.at=await snap();console.error(JSON.stringify(datum));}
   await c.close();
  }));
 }
}
await browser.close();
assert.equal(failures,0,'training failures');
