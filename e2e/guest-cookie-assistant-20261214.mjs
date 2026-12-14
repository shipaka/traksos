// Real guest Chrome: a footer control must not share the dock's hit area.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, devices } from 'playwright';
const base=new URL(process.env.BASE_URL??'http://127.0.0.1:8080');
if(!['127.0.0.1','localhost'].includes(base.hostname))throw Error('Guest overlap test requires the local fixture site');
const shots='e2e/shots/guest-cookie';await mkdir(shots,{recursive:true});
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
try {
 for(const [w,h,path,heading] of [[1363,936,'offers','Оферты и документы'],[1440,900,'company','Компания TrakSOS'],
     [900,700,'offers','Оферты и документы'],[390,844,'offers','Оферты и документы'],[320,568,'company','Компания TrakSOS'],[568,320,'offers','Оферты и документы']]){
  const c=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:h===320?'reduce':'no-preference',
    ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(7500);
  const errors=[];p.on('pageerror',e=>errors.push(String(e)));
  const unexpected=[];
  try {
   await c.route('**/*',r=>{
    const t=r.request(),u=new URL(t.url());
    if(u.origin!==base.origin)return r.abort();
    if(t.method()!=='GET'){unexpected.push(u.pathname);return r.abort();}
    return r.continue();
   });
   await p.goto(new URL('/#/'+path,base).href);
   await p.getByRole('heading',{name:heading,exact:true}).waitFor();
   const cookie=p.getByRole('button',{name:'Понятно',exact:true});
   const bot=p.getByRole('button',{name:'Открыть TrakBot',exact:true});
   await cookie.waitFor();await bot.waitFor();
   // Align the target and the fixed dock only after fonts/layout settle.
   // Preserve nine point hit checks and the real click on narrow screens.
   await p.evaluate(()=>document.fonts.ready.then(()=>undefined));
   await cookie.scrollIntoViewIfNeeded();
   const align=()=>p.evaluate(()=>{
    const a=Array.from(document.querySelectorAll('.site-footer button')).find(e=>e.textContent?.trim()==='Понятно');
    const b=document.querySelector('[aria-label="Открыть TrakBot"]');
    if(!a||!b)throw Error('Missing footer or assistant control');
    const center=e=>{const r=e.getBoundingClientRect();return r.top+r.height/2;};
    window.scrollBy({top:center(a)-center(b),behavior:'instant'});
    return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
   });
   // Some small guest layouts put the launcher in the footer flow.
   // Scrolling such an element moves it and the CTA together; pretending
   // it is fixed sends the target outside the visual viewport.
   const pinned=await bot.evaluate(e=>[e,e.closest('.trakbot-dock')].some(n=>{
     if(!n)return false;
     const p=getComputedStyle(n).position;return p==='fixed'||p==='sticky';
   }));
   if(pinned)await align();
   const geom=await cookie.evaluate(e=>{
    const rect=node=>{const r=node.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
    const r=rect(e);
    const v=window.visualViewport;
    const viewport={width:innerWidth,height:innerHeight,visualWidth:v?.width,visualHeight:v?.height,offsetTop:v?.offsetTop,offsetLeft:v?.offsetLeft,scale:v?.scale};
    const points=[.25,.5,.75].flatMap(y=>[.2,.5,.8].map(x=>{
      const left=r.left+x*r.width,top=r.top+y*r.height;
      const hit=document.elementFromPoint(left,top);
      return {left,top,pass:e.contains(hit),hit:hit?{tag:hit.tagName,cls:hit.getAttribute('class'),label:hit.getAttribute('aria-label')}:null};
    }));
    const dock=document.querySelector('[aria-label="Открыть TrakBot"]');
    const d=dock?rect(dock):null;
    return {points,height:r.height,overlapX:d?Math.min(r.right,d.right)-Math.max(r.left,d.left):0,
      overflow:document.documentElement.scrollWidth>innerWidth,cookie:r,dock:d,viewport,scrollY,
      rootHeight:document.scrollingElement?.scrollHeight,footer:rect(e.closest('.site-footer'))};
   });
   if(!geom.points.every(x=>x.pass))await p.screenshot({path:shots+'/'+w+'-failed.png'});
   assert(geom.points.every(x=>x.pass),JSON.stringify({w,h,path,geom}));
   assert(geom.height>=44);assert(geom.overlapX<=0);assert.equal(geom.overflow,false);
   if(w===1363||w===390)await p.screenshot({path:shots+'/'+w+'-before.png'});
   // Use actual hit testing, not dispatchEvent: the original bug opened the bot.
   await cookie.click();await cookie.waitFor({state:'detached'});
   await bot.waitFor();assert.equal(await localCookie(p),'1');
   assert.equal(await p.getByRole('button',{name:'Закрыть TrakBot',exact:true}).count(),0);
   await bot.press('Enter');await p.getByRole('button',{name:'Закрыть TrakBot',exact:true}).first().waitFor();
   assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
   console.log('PASS guest cookie and fixed assistant remain independently operable',path,w,h);
  } finally {await c.close();}
 }
} finally {await b.close();}
function localCookie(p){return p.evaluate(()=>localStorage.getItem('traksos.cookie'));}
