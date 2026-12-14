import { watchPageErrors } from './visual-page-errors.mjs';
// Native TrakSOS welcome. A PHONE is not a scaled-down PC page.
// Browser tests use an Android-like bridge, touch, and real local routes only.
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
const BASE=process.env.BASE_URL??'http://127.0.0.1:8080';
if(!['localhost','127.0.0.1'].includes(new URL(BASE).hostname))
  throw Error('Android guest proof may only target an isolated local CI server');
await mkdir('e2e/shots/android-guest',{recursive:true});
const browser=await chromium.launch();
try {
  for(const width of [320,360,390,412,900,960,1200]){
    const height=width===320?640:width===360?800:844;
    const ctx=await browser.newContext({viewport:{width,height},isMobile:true,
      hasTouch:true,deviceScaleFactor:1,locale:'ru-RU'});
    try {
      const page=await ctx.newPage();
      const assertClean=watchPageErrors(page);
      await page.addInitScript(()=>{
        Object.defineProperty(window,'TrakSOSNative',{configurable:true,value:{
          isApp:()=>true,setSession:()=>{},pushToken:()=>'',performerOnline:()=>{},
          appLockEnabled:()=>false,setAppLockEnabled:()=>false
        }});
      });
      await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
      const welcome=page.locator('main.tr-native-welcome.public-landing');
      await welcome.waitFor({state:'visible',timeout:15000});
      const hero=await page.evaluate(async()=>{
        const img=document.querySelector('.tr-native-welcome-photo img');
        if(img&&!img.complete)await img.decode().catch(()=>{});
        const photo=img?.getBoundingClientRect();
        const title=document.querySelector('.tr-native-welcome-stage h1')?.getBoundingClientRect();
        return {
          native:document.documentElement.classList.contains('traksos-native'),
          viewport:document.documentElement.clientWidth,
          scroll:document.documentElement.scrollWidth,
          natural:img?.naturalWidth,source:img?.getAttribute('src'),
          fit:img?getComputedStyle(img).objectFit:null,
          centered:img?getComputedStyle(img).objectPosition:null,
          photo:photo&&{x:photo.x,y:photo.y,w:photo.width,h:photo.height},
          title: title&&{y:title.y,w:title.width}
        };
      });
      if(!hero.native||hero.scroll>hero.viewport+3||!hero.natural||
        !hero.source?.includes('tracksos-approved-hero-owner-20261119-retouched')||
        hero.fit!=='contain'||hero.centered!=='50% 50%'||
        !hero.photo||!hero.title||hero.photo.w<140||hero.photo.h<110||
        hero.photo.y+hero.photo.h>hero.title.y+2)
        throw Error(width+'px native truck clipped or overlaps title: '+JSON.stringify(hero));
      if(await page.locator('.owner20-home, .public-hero-carousel, .public-demo-map').count())
        throw Error(width+'px Android guest leaks a PC or old marketing page');
      const login=welcome.getByRole('link',{name:'Войти',exact:true});
      const register=welcome.getByRole('link',{name:'Зарегистрироваться',exact:true});
      if(!await login.isVisible()||!await register.isVisible())
        throw Error(width+'px Android has no first-screen authentication actions');
      for(const action of ['Войти','Зарегистрироваться']){
        if(await page.getByRole('link',{name:action,exact:true}).count()!==1)
          throw Error(width+'px: duplicate native welcome action '+action);
      }
      const controls=await Promise.all([login,register].map(x=>x.evaluate(el=>{
        const rect=el.getBoundingClientRect();
        return {w:rect.width,h:rect.height};
      })));
      if(controls.some(x=>x.w<90||x.h<48))
        throw Error(width+'px login/register are not finger-friendly: '+JSON.stringify(controls));
      // QA P1: actual Android 15 APK at 320px painted
      // "Зарегистрироваться" across the adjacent golden login button.
      // A viewport scrollWidth check cannot detect OVERLAPPING siblings.
      // Measure the text glyph ranges, button bounds, hit targets and real
      // side-by-side/stacked breakpoint; preserve actual clickable anchors.
      const actionsGeometry=await welcome.locator('.tr-native-welcome-actions')
        .evaluate(group=>{
          const links=[...group.querySelectorAll('a')];
          return links.map(link=>{
            const rect=link.getBoundingClientRect();
            const text=link.firstChild;
            const range=document.createRange();
            if(text)range.selectNodeContents(text);
            const lines=[...range.getClientRects()].map(x=>({
              left:x.left,right:x.right,top:x.top,bottom:x.bottom}));
            const point=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
            return {
              href:link.getAttribute('href'),left:rect.left,right:rect.right,
              top:rect.top,bottom:rect.bottom,width:rect.width,height:rect.height,
              lines,hit:point===link || link.contains(point),
              whiteSpace:getComputedStyle(link).whiteSpace
            };
          });
        });
      if(actionsGeometry.length!==2 ||
         actionsGeometry[0].href!=='#/login' ||
         actionsGeometry[1].href!=='#/register' ||
         actionsGeometry.some(x=>x.height<44 || x.width<90 || !x.hit || !x.lines.length))
        throw Error(width+'px Android native CTA geometry invalid '+JSON.stringify(actionsGeometry));
      const [loginRect,registerRect]=actionsGeometry;
      if(loginRect.left<registerRect.right-0.5 &&
         registerRect.left<loginRect.right-0.5 &&
         loginRect.top<registerRect.bottom-0.5 &&
         registerRect.top<loginRect.bottom-0.5)
        throw Error(width+'px login and register clickable bounds overlap '+JSON.stringify(actionsGeometry));
      for(const action of actionsGeometry){
        for(const line of action.lines){
          if(line.left<action.left+2 || line.right>action.right-2 ||
             line.top<action.top+2 || line.bottom>action.bottom-2)
            throw Error(width+'px native CTA text spills outside clickable button: '+
              JSON.stringify({action,line}));
        }
      }
      if(actionsGeometry.some(action=>new Set(action.lines.map(line=>Math.round(line.top))).size!==1))
        throw Error(width+'px native CTA label breaks onto multiple lines '+JSON.stringify(actionsGeometry));
      if(width<=400 && !(registerRect.top>=loginRect.bottom+2))
        throw Error(width+'px native CTA stack missing on narrow phone');
      if(width>=412 && Math.abs(registerRect.top-loginRect.top)>3)
        throw Error(width+'px native CTA pair lost its wide approved layout');
      const sos=welcome.locator('.public-guest-sos');
      if(!await sos.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.height>=44 && r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth &&
          el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      })) throw Error(width+'px native guest SOS is hidden or covered on the first screen');
      await sos.tap();
      await page.waitForURL('**/#/explore/sos');
      await page.getByText('После входа выберите выездного мастера, эвакуатор или СТО.',{exact:false}).waitFor();
      await page.waitForFunction(()=>sessionStorage.getItem('traksos.pendingLandingAction')==='sos');
      await page.goBack();
      await welcome.waitFor({state:'visible'});
      await page.waitForFunction(()=>sessionStorage.getItem('traksos.pendingLandingAction')===null);
      await assertClean(width+'px native SOS and system Back');

      const services=welcome.locator('details.tr-native-welcome-services');
      if(await services.evaluate(e=>e.open))
        throw Error(width+'px native services must be collapsed by default');
      if(await services.locator('a.public-service-tile').count()!==6)
        throw Error(width+'px lost six existing server-backed guest actions');
      await page.screenshot({path:'e2e/shots/android-guest/native-'+width+'-viewport.png'});
      await services.getByText('Показать все',{exact:true}).waitFor();
      await services.locator('summary').click();
      await services.getByText('Свернуть',{exact:true}).waitFor();
      if(!await services.evaluate(e=>e.open) ||
        !await services.getByRole('navigation',{name:'Услуги TrakSOS'}).isVisible())
        throw Error(width+'px native service drawer did not open');
      const touch=await services.locator('a.public-service-tile').first().evaluate(el=>{
        const r=el.getBoundingClientRect();
        return {w:r.width,h:r.height};
      });
      if(touch.h<48||touch.w<100)
        throw Error(width+'px services not touchable '+JSON.stringify(touch));
      const serviceGeometry=await services.locator('a.public-service-tile').evaluateAll(tiles=>tiles.map(tile=>{
        const box=tile.getBoundingClientRect(),icon=tile.firstElementChild.getBoundingClientRect(),label=tile.querySelector('strong').getBoundingClientRect(),arrow=tile.lastElementChild.getBoundingClientRect();
        const range=document.createRange();range.selectNodeContents(tile.querySelector('strong'));
        return {name:tile.textContent,box:box.width,label:label.width,valid:icon.right<=label.left+1&&label.right<=arrow.left+1&&arrow.right<=box.right+1&&[...range.getClientRects()].every(r=>r.left>=label.left-1&&r.right<=label.right+1)};
      }));
      if(serviceGeometry.some(g=>g.label<55||!g.valid))throw Error(width+'px service label clipped or overlaps '+JSON.stringify(serviceGeometry));
      await page.screenshot({path:'e2e/shots/android-guest/native-'+width+'-full.png',fullPage:true});
      await assertClean(width+'px native service drawer');
      await services.locator('a[href="#/explore/air"]').click();
      await page.getByRole('heading',{name:'Вход по номеру телефона'}).waitFor();
      if(await page.evaluate(()=>sessionStorage.getItem('traksos.pendingLandingAction'))!=='air')
        throw Error(width+'px: native guest lost the selected Air destination');
      await assertClean(width+'px Air sign-in');
      // Hardware/system Back bypasses the dialog's Back button. Returning to
      // the public home must cancel a service that was never submitted.
      await page.goBack();
      await welcome.waitFor({state:'visible'});
      await page.waitForFunction(()=>sessionStorage.getItem('traksos.pendingLandingAction')===null);
      await page.waitForFunction(()=>document.activeElement?.getAttribute('data-native-service')==='air');
      if(!await services.evaluate(e=>e.open))throw Error(width+'px system Back collapsed the services drawer');
      await services.getByText('Свернуть',{exact:true}).waitFor();
      await services.locator('a[href="#/explore/ecu"]').click();
      await page.getByRole('heading',{name:'Вход по номеру телефона'}).waitFor();
      await page.getByRole('button',{name:'Назад',exact:true}).click();
      await welcome.waitFor({state:'visible'});
      await page.waitForFunction(()=>document.activeElement?.getAttribute('data-native-service')==='ecu');
      if(!await services.evaluate(e=>e.open))throw Error(width+'px form Back collapsed the services drawer');
      await page.waitForFunction(()=>sessionStorage.getItem('traksos.pendingLandingAction')===null);
      await services.locator('summary').click();
      await services.getByText('Показать все',{exact:true}).waitFor();
      await assertClean(width+'px system/form Back');
      await login.click();
      await page.waitForURL('**/#/login');
      await page.getByRole('heading',{name:'Вход по номеру телефона'}).waitFor();
      await assertClean(width+'px login');
      await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
      await page.locator('.tr-native-welcome-register').click();
      await page.waitForURL('**/#/register');
      await page.getByRole('heading',{name:'Регистрация в TrakSOS'}).waitFor();
      await assertClean(width+'px registration');
      await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
      await page.locator('.tr-native-welcome-partner').click();
      await page.waitForURL('**/#/join');
      await page.getByRole('heading',{name:'Работать с TrakSOS'}).waitFor();
      await assertClean(width+'px partner registration');
      for(const path of ['help','explore/guide','explore/pricing','explore/club',
        'explore/van','explore/ecu','explore/parts',
        'explore/garage','explore/training','explore/trakbot']){
        await page.goto(BASE+'/#/'+path);
        await page.getByRole('heading',{name:'Вход по номеру телефона'}).waitFor();
        if(await page.locator('main.guest-explore').count())
          throw Error(width+'px: obsolete native guest page at '+path);
        if(['explore/van','explore/ecu','explore/parts',
          'explore/garage','explore/training','explore/trakbot'].includes(path)){
          const service=path.split('/')[1];
          if(await page.evaluate(()=>sessionStorage.getItem('traksos.pendingLandingAction'))!==service)
            throw Error(width+'px: Android deep link lost selected service '+service);
        }
        await assertClean(width+'px '+path);
      }
      await assertClean(width+'px native guest final');
      console.log('PASS Android welcome '+width+'px: entire approved truck, touch targets, real auth, no fake desktop');
    } finally {await ctx.close();}
  }
} finally {await browser.close();}
