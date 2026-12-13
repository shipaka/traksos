import {chromium,devices} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

const base=process.env.SANDBOX_BROWSER_BASE_URL,out=process.env.QA_LOG??'e2e/shots/guest-entry-stability';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base??'')||process.env.SANDBOX_INSTANCE!=='true')throw Error('Local sandbox only');
await mkdir(out,{recursive:true});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:undefined);
try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async([width,height])=>{
 const c=await browser.newContext({viewport:{width,height},isMobile:width<900,hasTouch:width<900,userAgent:width<900?devices['Pixel 7'].userAgent:undefined,locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 let healthReads=0;
 await c.route('**/api/health',r=>++healthReads<=2?r.fulfill({status:503,json:{error:'test fixture'}}):r.continue());
 const p=await c.newPage();p.setDefaultTimeout(10000);
 try{
   await p.goto(base+'/#/login');
   const b=p.getByRole('button',{name:'Повторить проверку версии',exact:true});
   await b.waitFor();await b.focus();await p.keyboard.press('Enter');
   await p.waitForFunction(()=>document.activeElement?.textContent==='Повторить проверку версии');
   assert.equal(healthReads,2);
   await p.keyboard.press('Enter');
   await p.getByRole('dialog',{name:'Вход по номеру телефона'}).waitFor();
   assert.equal(healthReads,3);assert.equal(new URL(p.url()).hash,'#/login');
   await p.evaluate(()=>location.hash='#/');
   const ack=p.getByRole('button',{name:'Понятно',exact:true});if(await ack.count())await ack.first().click().catch(()=>{});
   if(width<900){
    const hero=p.locator('.public-brand-hero');
    const next=hero.getByRole('button',{name:'Следующее фото',exact:true});
    await next.scrollIntoViewIfNeeded();
    const center=async()=>{const v=await next.boundingBox();return [v.x+v.width/2,v.y+v.height/2];};
    const [x,y]=await center();
    for(const name of [/Эвакуация грузовиков/i,/Ремонт и запись в СТО/i]){
      await p.touchscreen.tap(x,y);await hero.getByRole('heading',{name}).waitFor();
      const [u,v]=await center();assert.ok(Math.abs(u-x)<=2&&Math.abs(v-y)<=2,JSON.stringify({width,x,y,u,v}));
    }
    await p.screenshot({path:out+'/hero-'+width+'.png'});
   }
   console.log(JSON.stringify({width,height,healthReads,carousel:width<900?'stable':'desktop reference'}));
 }finally{await c.close();}
}));}finally{await browser.close();}
