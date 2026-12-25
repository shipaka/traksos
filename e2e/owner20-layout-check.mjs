// TrakSOS 20 Nov desktop owner layout & route contract. The 19 Nov mobile
// assertions live in their own tests, not applied to the newly approved PC.
import { chromium } from 'playwright';
import {mkdir} from 'node:fs/promises';
const BASE=process.env.BASE_URL||'http://127.0.0.1:8080';
if(!['localhost','127.0.0.1'].includes(new URL(BASE).hostname)) throw Error('Local CI only');
await mkdir('e2e/shots/owner20-pc',{recursive:true});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {});
try {
 for(const width of [900,1024,1280,1440,1536,1672,1920]){
  const ctx=await browser.newContext({viewport:{width,height:width===1920?1080:width===1536?864:900},locale:'ru-RU'});
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
   await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
   const root=page.locator('.owner20-home');await root.waitFor();
   if(await page.locator('.app > header.top, .desktop-sidebar').count()!==0)
     throw Error(width+': legacy header/sidebar mounted on approved PC page');
   const footer=page.locator('.guest-home-standalone > .site-footer');
   if(await footer.count()!==1||!await footer.isVisible())
     throw Error(width+': existing legal/footer block missing beneath final 617 page');
   if(!await footer.getByText('Маркетплейс выездной помощи грузовому транспорту').count())
     throw Error(width+': footer heading missing');
   for(const href of ['#/company','#/offers','#/offer/privacy','#/rules']){
     if(await footer.locator('a[href="'+href+'"]').count()!==1)
       throw Error(width+': footer route missing '+href);
   }
   if(await page.locator('header.owner20-top').count()!==1)
     throw Error(width+': approved header should appear exactly once');
   const cards=await page.locator('.owner20-quick>a').count();
   const features=await page.locator('.owner20-features>a').count();
   const bottom=await page.locator('.owner20-bottom>.owner20-bottom-card').count();
   // Owner 22 Nov: balanced five shortcuts. ECU stays only in the illustrated
   // specialist row; TrakBot opens the existing assistant, not another page.
   if(cards!==5||features!==5||bottom!==4)throw Error(width+': wrong approved rows '+cards+'/'+features+'/'+bottom);
   const quickTitles=await page.locator('.owner20-quick>a b').allInnerTexts();
   const featureTitles=await page.locator('.owner20-features>a b').allInnerTexts();
   if(quickTitles.some(title=>/ЭБУ|Шиномонтаж/i.test(title))||
      quickTitles.filter(title=>title.includes('TrakBot')).length!==1 ||
      quickTitles[4] !== 'TrakBot · ИИ' ||
      featureTitles.filter(title=>title==='Специалисты ЭБУ').length!==1)
     throw Error(width+': duplicate ECU or unwanted tire service in promoted tiles');
   const heading=await page.locator('.owner20-lead h1').innerText();
   if(!heading.includes('Помощь в дороге.')||!heading.includes('для грузового транспорта'))throw Error('Wrong owner headline');
   const overflow=await page.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
   if(overflow.scroll>overflow.client+3)throw Error(width+': desktop overflow '+JSON.stringify(overflow));
   if(errors.length)throw Error(width+': JS error '+errors.join('; '));
   // Visual contract from the real 1536x864 617.png, not a later assistant sketch.
   // Verify source imagery comes from the owner's bundled crop sprite and the
   // former 19 Nov truck cannot creep back through a CSS fallback.
   const art=await page.evaluate(async () => {
     const photo=document.querySelector('.owner20-photo');
     const map=document.querySelector('.owner20-map-source');
     const logo=document.querySelector('.owner20-mark');
     const sceneKeys=['tech','ecu','parts','insurance','inspection'];
     const renderedScenes=await Promise.all(sceneKeys.map(async key=>{
       const card=document.querySelector('.owner20-feature-'+key);
       const picture=card?.querySelector('.traksos-feature-art');
       const image=picture?.querySelector('img');
       if(image && !image.complete) await image.decode().catch(()=>{});
       const frame=card?.getBoundingClientRect();
       const title=card?.querySelector('.owner20-feature-title')?.getBoundingClientRect();
       const body=card?.querySelector('p')?.getBoundingClientRect();
       return {key,src:image?.getAttribute('src')||'',display:image?getComputedStyle(image).display:'none',
         loaded:!!image?.naturalWidth,imageW:image?.naturalWidth||0,imageH:image?.naturalHeight||0,
         picture:!!picture,gradient:getComputedStyle(card,'::before').backgroundImage,
         frameWidth:frame?.width||0,titleRight:title?.right||0,bodyRight:body?.right||0,
         frameLeft:frame?.left||0,oldSprite:!!card?.querySelector('.owner20-feature-illustration')};
     }));
     const pick=(el,pseudo)=>el?getComputedStyle(el,pseudo).backgroundImage:'';
     const measure=async (path)=>{
       const res=await fetch(path);
       if(!res.ok) return {status:res.status,w:0,h:0};
       const image=await createImageBitmap(await res.blob()).catch(()=>null);
       return {status:res.status,w:image?.width??0,h:image?.height??0};
     };
     const [sprite,approvedHero,approvedLogo]=await Promise.all([
       measure('/owner20-artwork-sprite-retouched.webp'),
       measure('/owner20-photo-background-approved-retouched.webp'),
       measure('/traksos-brand-logo-approved-618.png'),
     ]);
     const rect=(selector)=>{const r=document.querySelector(selector)?.getBoundingClientRect();return r&&{x:r.x,y:r.y,w:r.width,h:r.height};};
     return {
       photo:pick(photo,'::after'),photoStyle:{w:parseFloat(getComputedStyle(photo,'::after').width),h:parseFloat(getComputedStyle(photo,'::after').height),size:getComputedStyle(photo,'::after').backgroundSize,position:getComputedStyle(photo,'::after').backgroundPosition,transform:getComputedStyle(photo,'::after').transform},map:pick(map),renderedScenes,
       logo:logo?.querySelector('img')?.getAttribute('src')||'',sprite,approvedHero,approvedLogo,
       head:rect('.owner20-top'),hero:rect('.owner20-hero'),
       quick:rect('.owner20-quick'),features:rect('.owner20-features'),
       bottom:rect('.owner20-bottom'),bottomFirst:rect('.owner20-bottom-air'),appBanner:rect('.owner20-bottom-app'),coverage:rect('.owner20-map'),
     };
   });
   const expectedHero='owner20-photo-background-approved-retouched.webp';
   if(width<=1280 && (Math.abs(art.photoStyle.w/art.photoStyle.h-439/324)>.02 || Math.abs(parseFloat(art.photoStyle.size)-349.8861)>.02 || Math.abs(parseFloat(art.photoStyle.position)-49.68095)>.02 || art.photoStyle.transform!=='none'))throw Error(width+': approved photograph is distorted or includes baked side matte '+JSON.stringify(art.photoStyle));
   if(!art.photo.includes(expectedHero) ||
      !art.map.includes('owner20-artwork-sprite-retouched.webp') ||
      !art.logo.includes('traksos-brand-logo-approved-618.png') ||
      art.photo.includes('tracksos-approved-hero-owner-20261119') ||
      art.sprite?.w!==1018 || art.sprite?.h!==446 ||
      art.approvedHero?.w!==1536 || art.approvedHero?.h!==324 ||
      art.approvedLogo?.w!==274 || art.approvedLogo?.h!==46)
     throw Error(width+': approved 617.png image or loaded size regressed '+JSON.stringify(art));
   const expectedScenes=['tech','ecu','parts','insurance','inspection'];
   if(art.renderedScenes?.length!==expectedScenes.length)throw Error(width+': feature card image count incorrect');
   for(const scene of art.renderedScenes){
     if(!expectedScenes.includes(scene.key)||!scene.picture||!scene.loaded||
        scene.imageW!==512||scene.imageH!==300||
        !scene.src.includes('/feature-art/traksos-feature-'+scene.key+'-desktop-20261122.webp')||
        scene.oldSprite||
        !scene.gradient.includes('linear-gradient')||
        scene.titleRight>scene.frameLeft+scene.frameWidth*.84 ||
        scene.bodyRight>scene.frameLeft+scene.frameWidth*.8)
       throw Error(width+': clipped/overlapping/missing canonical service art '+JSON.stringify(scene));
   }
   // Narrow PC is still the approved four-card strip. Check that the
   // extra community imagery is full-bleed and does NOT paste bitmap
   // captions over the text. The fifth "Почему" line must fit above
   // the card bottom; app release text must stay separate from the phone.
   {
     const bottomReading=await page.locator('.owner20-bottom>.owner20-bottom-card').evaluateAll(cards=>cards.map(card=>{
       const bounds=card.getBoundingClientRect();
       const title=card.querySelector('b')?.getBoundingClientRect();
       const summary=card.querySelector('p')?.getBoundingClientRect();
       const action=card.querySelector(':scope > span:not(.owner20-store)')?.getBoundingClientRect();
       const store=card.querySelector('.owner20-store')?.getBoundingClientRect();
       const lastBullet=[...card.querySelectorAll('li')].at(-1)?.getBoundingClientRect();
       const bg=getComputedStyle(card).backgroundImage;
       const after=getComputedStyle(card,'::after');
       return {className:card.className,height:bounds.height,
         headingOk:!!title&&title.bottom<=bounds.bottom-8,
         copyOk:!summary||summary.bottom <= (action?.top??store?.top??bounds.bottom)+2,
         actionOk:!action||action.bottom<=bounds.bottom-6,
         storeOk:!store||store.bottom<=bounds.bottom-5,
         bulletsOk:!lastBullet||lastBullet.bottom<=bounds.bottom-8,
         fullBleed:!card.classList.contains('owner20-bottom-air')&&!card.classList.contains('owner20-bottom-club')||
           (bg.includes('traksos-service-scenes-desktop-hq.webp')&&after.display==='none')
       };
     }));
     if(bottomReading.length!==4||bottomReading.some(x=>!x.fullBleed||
         (width<=1024&&(!x.headingOk||!x.copyOk||!x.actionOk||!x.storeOk||!x.bulletsOk))))
       throw Error(width+': bottom strip has clipped text, extra photo slice or hidden CTA: '+JSON.stringify(bottomReading));
   }
   // Both 617 and 618 now use the same real DOM phone/TrakSOS app icon.
   // No pseudo-phone may return; keep floating TrakBot outside the artwork.
   const phoneBot=await page.evaluate(async()=>{
     const card=document.querySelector('.owner20-bottom-app');
     const phone=card?.querySelector('.traksos-app-phone');
     const img=phone?.querySelector('.traksos-app-phone-icon');
     const mark=phone?.querySelector('.traksos-app-phone-mark');
     const bot=document.querySelector('.trakbot-dock-launcher');
     if(!card||!phone||!img||!bot||!mark)return {missing:true};
     await mark.decode();
     if(!img.complete)await img.decode().catch(()=>{});
     const c=card.getBoundingClientRect(),p=phone.getBoundingClientRect(),
       b=bot.getBoundingClientRect();
     const textCollision=[...card.querySelectorAll('.traksos-app-preview-copy > b, .traksos-app-preview-copy > p, .traksos-app-preview-copy > .traksos-app-preview-store')].some(el=>{
       const range=document.createRange();
       range.selectNodeContents(el);
       return [...range.getClientRects()].some(r=>r.left<p.right && r.right>p.left && r.top<p.bottom && r.bottom>p.top);
     });
     // Geometric phone checks alone missed severe 1280px word splitting and
     // the RuStore badge printed over the description. Guard actual text flow.
     const heading=card.querySelector('.traksos-app-preview-copy > b');
     const copy=card.querySelector('.traksos-app-preview-copy > p');
     const store=card.querySelector('.traksos-app-preview-copy > .traksos-app-preview-store');
     const headingRange=document.createRange();
     if(heading)headingRange.selectNodeContents(heading);
     const headingLines=heading?[...new Set([...headingRange.getClientRects()]
       .filter(r=>r.width>0).map(r=>Math.round(r.top)))].length:0;
     const copyRect=copy?.getBoundingClientRect();
     const storeRect=store?.getBoundingClientRect();
     const copyStoreCollision=!!(copyRect&&storeRect&&
       copyRect.left<storeRect.right&&copyRect.right>storeRect.left&&
       copyRect.top<storeRect.bottom&&copyRect.bottom>storeRect.top);
     const screen=phone.querySelector('.traksos-app-phone-screen');
     const screenRect=screen?.getBoundingClientRect();
     const iconRect=img.getBoundingClientRect(),markRect=mark.getBoundingClientRect();
     const withinScreen=r=>!!screenRect&&r.left>=screenRect.left-1&&r.right<=screenRect.right+1&&r.top>=screenRect.top-1&&r.bottom<=screenRect.bottom+1;
     return {textCollision,headingLines,copyStoreCollision,
       portrait:p.height>=p.width*1.45, screenFits:withinScreen(iconRect)&&withinScreen(markRect),
       noTinyCaption:!phone.querySelector('.traksos-app-phone-caption'),
       phone:[p.x,p.y,p.width,p.height],dock:[b.x,b.y,b.width,b.height],
       assetLoaded:img.naturalWidth>30,branded:mark.getAttribute('src')==='/traksos-brand-logo-approved-618.png' &&
         mark.naturalWidth>0 && mark.clientWidth>0 && mark.clientHeight>0,
       rustore:!!store?.textContent?.includes('RuStore') && !!copy?.textContent?.trim() && headingLines>=1,
       pseudoHidden:['::before','::after'].every(side=>getComputedStyle(card,side).display==='none'),
       phoneCount:card.querySelectorAll('.traksos-app-phone').length,
       inside:p.left>=c.left-2&&p.right<=c.right+2&&p.top>=c.top-2&&p.bottom<=c.bottom+2,
       overlaps:p.left<b.right&&p.right>b.left&&p.top<b.bottom&&p.bottom>b.top};
   });
   if(phoneBot.missing||phoneBot.phoneCount!==1||!phoneBot.assetLoaded||!phoneBot.branded||
      !phoneBot.rustore||!phoneBot.pseudoHidden||!phoneBot.inside||phoneBot.overlaps||phoneBot.textCollision||
      !phoneBot.portrait||!phoneBot.screenFits||!phoneBot.noTinyCaption||phoneBot.phone[2]<106||phoneBot.phone[3]<175||
      (width>=1200&&(phoneBot.headingLines>2||phoneBot.copyStoreCollision)))
     throw Error(width+': app-card copy clipped, broken or overlapping branded phone/RuStore/TrakBot: '+JSON.stringify(phoneBot));
   if(width===1536){
     const near=(got,expected)=>Math.abs(got-expected)<=7;
     if(!art.head||!art.hero||!art.quick||!art.features||!art.bottom||!art.coverage||
        !near(art.head.y,0)||!near(art.head.h,66)||
        !near(art.hero.y,66)||!near(art.hero.h,324)||
        !near(art.quick.y,391)||!near(art.quick.h,85)||
        !near(art.features.y,493)||!near(art.features.h,144)||
        !near(art.bottom.y,654)||!art.bottomFirst||!art.appBanner||!near(art.bottomFirst.h,177)||
        art.appBanner.y<art.bottomFirst.y+art.bottomFirst.h+10||
        Math.abs(art.appBanner.w-art.bottom.w)>2||art.appBanner.h<204||
        !near(art.coverage.x,986)||!near(art.coverage.y,96))
       throw Error('1536x864 approved 617.png geometry regressed: '+JSON.stringify(art));
   }
   // #432 HOME-02/03/04/05: validate map crop, independent labels and real click hit-testing on short PCs.
   const mapGeometry=await page.locator('.owner20-map-shape').evaluate(el=>{
     const source=el.querySelector('.owner20-map-source'),tag=el.querySelector('.owner20-map-demo-tag'),label=el.querySelector('.owner20-map-expand-label');
     const s=source.getBoundingClientRect(),t=tag.getBoundingClientRect(),l=label.getBoundingClientRect(),r=el.getBoundingClientRect();
     const overlap=t.left<l.right&&t.right>l.left&&t.top<l.bottom&&t.bottom>l.top;
     return {ratio:s.width/s.height,contained:s.left>=r.left-1&&s.right<=r.right+1,overlap};
   });
   if(!mapGeometry.contained||Math.abs(mapGeometry.ratio-332/165)>.03||mapGeometry.overlap)
     throw Error(width+': HOME map geometry '+JSON.stringify(mapGeometry));
   if(!await page.locator('.owner20-feature-inspection .owner20-feature-cta').getByText(/Войти для записи/).count())
     throw Error(width+': inspection entry must explain sign-in');
   if([900,1024,1280].includes(width)){
     const prior=page.viewportSize();
     await page.setViewportSize({width,height:width===1024?600:width===900?700:720});
     const hit=await page.locator('.owner20-feature-inspection').evaluate(el=>{
       const r=el.getBoundingClientRect();
       const x=Math.min(innerWidth-2,r.right-8),y=Math.min(innerHeight-2,r.bottom-8);
       return {inViewport:y>=r.top&&y<r.bottom,hit:el.contains(document.elementFromPoint(x,y)),dock:getComputedStyle(document.querySelector('.trakbot-dock')).position};
     });
     if(hit.dock!=='relative'||(hit.inViewport&&!hit.hit))throw Error(width+': dock obscures inspection '+JSON.stringify(hit));
     await page.setViewportSize(prior);
   }
   await page.screenshot({path:'e2e/shots/owner20-pc/home-'+width+'.png',fullPage:true,animations:'disabled'});
   // The approved 617 compact Russia graphic remains intact. The owner has
   // separately approved a real ~70% partner-network modal. Test actual
   // keyboard, close/focus, visible map and honest network source; no mock pins.
   const launchMap=page.getByRole('button',{name:'Развернуть карту партнёров'});
   await launchMap.waitFor({state:'visible'});
   await launchMap.click();
   const network=page.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
   await network.waitFor({state:'visible'});
   const modalBox=await network.boundingBox();
   if(!modalBox || modalBox.width<width*.62 || modalBox.width>width*.96 ||
      modalBox.height<900*.57 || modalBox.height>900*.94)
     throw Error(width+': network modal is not around 70vw×70vh '+JSON.stringify(modalBox));
   // The modal must keep keyboard navigation inside the map, even when
   // there are no opted-in partners to draw. No synthetic public pins.
   const mapClose=network.getByRole('button',{name:'Закрыть карту'});
   if(!await mapClose.evaluate(node=>document.activeElement===node))
     throw Error(width+': expanded map did not focus its Close control');
   await page.keyboard.press('Shift+Tab');
   if(!await network.evaluate(dialog=>dialog.contains(document.activeElement)))
     throw Error(width+': Shift+Tab escaped the expanded map dialog');
   await mapClose.focus();
   const zoomButton=network.getByRole('button',{name:'Приблизить карту'});
   await zoomButton.click();
   const tiles=network.locator('.tr-network-tiles img');
   if(await tiles.count()<3)throw Error(width+': interactive map has no geographic base');
   await network.getByRole('button',{name:'Показать Россию'}).click();
   const actual=await page.evaluate(async()=>{
     try{const response=await fetch('/api/public/partner-map');
       if(!response.ok)return {ok:false,points:[]};
       const body=await response.json();
       return {ok:body.source==='verified_stationary_opt_in',points:body.points||[]};
     }catch{return {ok:false,points:[]};}
   });
   if(actual.ok && actual.points.length===0 && await network.locator('.tr-network-marker').count()!==0)
     throw Error(width+': visual map invented yellow partner pins absent from real backend');
   // Network consent can change while the dialog remains open. Revalidate from
   // the REAL backend on window focus; this check never creates mock partners.
   if(width===1440){
     // Some visual-proof jobs serve only static web assets. A missing API
     // remains a valid honest empty/error state, but focus MUST re-fetch it.
     // Focus an existing control BEFORE the refresh, then verify that the
     // asynchronous response leaves keyboard focus exactly where it was.
     await zoomButton.focus();
     const refresh=page.waitForResponse(response=>
       response.url().includes('/api/public/partner-map'),{timeout:15_000});
     await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
     const response=await refresh;
     const stillFocused=await zoomButton.evaluate(node=>document.activeElement===node);
     if(!stillFocused)throw Error(width+': map focus was lost before refresh verification');
     // A static Vite preview may serve index.html with HTTP 200 for
     // unavailable API routes; only JSON is a real public-map contract.
     if(response.ok() && (response.headers()['content-type']||'').includes('application/json')){
       const body=await response.json();
       if(body.source!=='verified_stationary_opt_in')
         throw Error('Partner map focus refresh accepted an unverified source');
     }
   }
   if(width===1440){
     // A transient failure must be recoverable without closing the map,
     // reloading 617, waiting a full minute, or inventing a partner pin.
     let calls=0;
     await page.route('**/api/public/partner-map',async route=>{
       calls++;
       await route.fulfill({status:calls===1?503:200,
         contentType:'application/json',body:calls===1
           ? JSON.stringify({error:'temporarily_unavailable'})
           : JSON.stringify({source:'verified_stationary_opt_in',points:[]})});
     });
     const firstError=page.waitForResponse(response=>
       response.url().includes('/api/public/partner-map')&&response.status()===503);
     await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
     await firstError;
     const retryButton=network.getByRole('button',{name:'Повторить загрузку',exact:true});
     await retryButton.waitFor({state:'visible'});
     const recovery=page.waitForResponse(response=>
       response.url().includes('/api/public/partner-map')&&response.status()===200);
     await retryButton.click();
     await recovery;
     await retryButton.waitFor({state:'detached'});
     if(calls!==2 || await network.locator('.tr-network-marker').count()!==0 ||
        !await network.getByText('Пока нет СТО, разрешивших показывать').count())
       throw Error('Explicit map retry did not recover honestly without synthetic pins');
     await page.unroute('**/api/public/partner-map');
   }
   // Interaction-only DOM probe, not a fake partner or a map screenshot:
   // the pan handler must not capture pointer events from actual links nested
   // in the map (the verified workshop detail uses a native <a>).
   await network.evaluate(dialog=>{
     const surface=dialog.querySelector('.tr-network-viewport');
     if(!surface)throw Error('Missing interactive map viewport');
     const link=document.createElement('a');
     link.textContent='Pointer accessibility probe';
     link.href='#/login';
     link.dataset.mapLinkProbe='1';
     link.style.cssText='position:absolute;top:65px;left:40px;z-index:200;min-height:44px;padding:10px;background:#152b42;color:white';
     link.addEventListener('pointerdown',event=>{link.dataset.pointerId=String(event.pointerId);});
     link.addEventListener('click',event=>{event.preventDefault();link.dataset.clicked='yes';});
     surface.append(link);
   });
   const probe=network.locator('a[data-map-link-probe]');
   const probeBox=await probe.boundingBox();
   if(!probeBox)throw Error(width+': map link probe not rendered');
   await page.mouse.move(probeBox.x+probeBox.width/2,probeBox.y+probeBox.height/2);
   await page.mouse.down();
   const stolen=await probe.evaluate(link=>{
     const surface=link.closest('.tr-network-viewport');
     return surface.hasPointerCapture(Number(link.dataset.pointerId));
   });
   await page.mouse.up();
   const activated=await probe.getAttribute('data-clicked');
   await probe.evaluate(link=>link.remove());
   if(stolen || activated!=='yes')
     throw Error(width+': map drag intercepted a nested link (captured='+stolen+', clicked='+activated+')');
   // Real pointer capture must still allow map dragging. Interactions are
   // verified only when the real API has no pins at the drag target.
   if(await network.locator('.tr-network-marker').count()===0){
     const mapView=network.locator('.tr-network-viewport');
     const rect=await mapView.boundingBox();
     if(!rect)throw Error(width+': map viewport missing for drag proof');
     const x=rect.x+rect.width*.73,y=rect.y+rect.height*.7;
     const beforePan=await network.locator('.tr-network-tiles img').first()
       .evaluate(img=>getComputedStyle(img).left);
     await page.mouse.move(x,y);
     await page.mouse.down();
     const beforeOtherFinger=await network.locator('.tr-network-tiles img').first()
       .evaluate(img=>getComputedStyle(img).left);
     // Dispatch a distinct secondary touch while the real mouse pointer is
     // captured. It must NOT jump the map or terminate the active drag.
     await mapView.evaluate((element,point)=>{
       element.dispatchEvent(new PointerEvent('pointermove',{
         bubbles:true,pointerId:9999,pointerType:'touch',isPrimary:false,
         clientX:point.x+160,clientY:point.y-120
       }));
       element.dispatchEvent(new PointerEvent('pointerup',{
         bubbles:true,pointerId:9999,pointerType:'touch',isPrimary:false,
         clientX:point.x+160,clientY:point.y-120
       }));
     },{x,y});
     const afterOtherFinger=await network.locator('.tr-network-tiles img').first()
       .evaluate(img=>getComputedStyle(img).left);
     if(beforeOtherFinger!==afterOtherFinger)
       throw Error(width+': secondary touch corrupted an active map pan');
     await page.mouse.move(x+45,y+25,{steps:5});
     await page.mouse.up();
     const afterPan=await network.locator('.tr-network-tiles img').first()
       .evaluate(img=>getComputedStyle(img).left);
     if(beforePan===afterPan)
       throw Error(width+': physical map drag did not pan geographic tiles');
     await network.getByRole('button',{name:'Показать Россию'}).click();
   }
   // All touch controls on the expanded map remain operable without tiny
   // 30–36px hit targets. The compact approved 617 map is not modified.
   const touchHit=await network.evaluate(dialog=>{
     const temp=document.createElement('button');
     temp.className='tr-network-marker';
     temp.style.cssText='position:fixed;left:-200px;top:-200px';
     dialog.append(temp);
     const style=getComputedStyle(temp);
     const markerMin=Math.min(parseFloat(style.minWidth),parseFloat(style.minHeight));
     temp.remove();
     return {markerMin};
   });
   if(touchHit.markerMin<44)
     throw Error(width+': public map partner hit target below 44px');
   await page.screenshot({path:'e2e/shots/owner20-pc/partner-network-'+width+'.png',
     fullPage:false,animations:'disabled'});
   await page.keyboard.press('Escape');
   await network.waitFor({state:'detached'});
   if(!await launchMap.evaluate(node=>document.activeElement===node))
     throw Error(width+': network ESC did not restore keyboard focus');
   const footerMap=page.getByRole('button',{name:'Подробнее о покрытии →'});
   await footerMap.click();
   await network.waitFor({state:'visible'});
   await page.mouse.click(3,3);
   await network.waitFor({state:'detached'});

    const botShortcut=page.locator('.owner20-quick-trakbot');
    if(await botShortcut.count()!==1) throw Error('TrakBot shortcut missing');
    const mascotFits=await botShortcut.evaluate(tile=>{
      const mascot=tile.querySelector('.trakbot-mascot-truck.trakbot-guide-frame').getBoundingClientRect();
      const title=document.createRange();
      title.selectNodeContents(tile.querySelector('b'));
      return mascot.left>=tile.getBoundingClientRect().left && mascot.right<=title.getBoundingClientRect().left;
    });
    if(!mascotFits)throw Error(width+'px: fifth tile clips TrakBot or overlaps its label');
    const launcher=page.locator('.trakbot-dock-launcher');
    const launcherArt=()=>launcher.evaluate(button=>{
      const mascot=button.querySelector('.trakbot-mascot');
      const art=mascot.querySelector('.trakbot-mascot-truck.trakbot-guide-frame');
      const style=getComputedStyle(art);
      const b=mascot.getBoundingClientRect(), a=art.getBoundingClientRect();
      return {pose:mascot.dataset.pose, image:style.backgroundImage,
        size:style.backgroundSize, animation:style.animationName,
        contained:a.left>=b.left-.5&&a.right<=b.right+.5&&a.top>=b.top-.5&&a.bottom<=b.bottom+.5};
    });
    const beforeArt=await launcherArt();
    if(beforeArt.pose!=='idle'||!beforeArt.image.includes('trakbot-model02-atlas.webp')||!beforeArt.contained)
      throw Error(width+': launcher must use the contained model 02: '+JSON.stringify(beforeArt));
    await botShortcut.click();
    await page.getByRole('dialog',{name:'TrakBot — личный помощник'}).waitFor();
    const openArt=await launcherArt();
    if(openArt.pose!=='smile'||openArt.image!==beforeArt.image||openArt.size!==beforeArt.size||!openArt.contained)
      throw Error(width+': opening the dock changed its artwork or bounds: '+JSON.stringify(openArt));
    if(!page.url().endsWith('/#/')) throw Error('TrakBot shortcut navigated off 617 landing');
    if(await page.locator('.trakbot-dock-panel').count()!==1) throw Error('Duplicate TrakBot panels');
    await page.locator('.trakbot-dock-close').click();
    if(await page.locator('.trakbot-dock-panel').count()!==0) throw Error('TrakBot shortcut did not close');
    if(!await botShortcut.evaluate(node=>node===document.activeElement))
      throw Error(width+': closing TrakBot lost focus on the fifth tile');
    await page.keyboard.press('Enter');
    await page.locator('.trakbot-dock-panel').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.trakbot-dock-panel').waitFor({state:'detached'});
    if(!await botShortcut.evaluate(node=>node===document.activeElement))
      throw Error(width+': Escape did not return to the fifth tile');
   const header=page.locator('header.owner20-top');
   const region=header.locator('.owner20-region > summary');
   const sections=header.locator('.owner20-compact-menu > summary:visible, .owner20-topnav summary:visible').first();
   if(await region.isVisible() && await sections.isVisible()){
     await sections.press('Enter');
     await region.press('Enter');
     const expanded=header.locator('details[open]');
     if(await expanded.count()!==1 || !await expanded.evaluate(menu=>menu.classList.contains('owner20-region')))
       throw Error(width+': region and section menus did not switch by keyboard');
     await region.locator('..').getByRole('link').press('Escape');
     if(await expanded.count() || !await region.evaluate(node=>node===document.activeElement))
       throw Error(width+': Escape from region link did not close menu and return focus');
   }
   if(width===1536){
    // All native drop-downs are mutually exclusive, including keyboard Escape.
    const menus=page.locator('.owner20-topnav details');
    await menus.nth(0).locator('summary').click();
    if(!(await menus.nth(0).evaluate(el=>el.open))) throw Error('Platform menu did not open');
    await menus.nth(1).locator('summary').click();
    if((await menus.nth(0).evaluate(el=>el.open)) ||
      !(await menus.nth(1).evaluate(el=>el.open)))
      throw Error('Top menus overlap rather than switching');
    await menus.nth(1).locator('summary').press('Escape');
    if(await menus.nth(1).evaluate(el=>el.open)) throw Error('Escape did not close services menu');
    for(const key of ['sos','van','tow','sto','ecu','consult','tech','parts','insurance','inspection','air','club']){
     await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
     const selector=key==='sos'?'.owner20-alert[href="#/explore/sos"]':key==='van'?'.owner20-quick-van[href="#/explore/van"]':'.owner20-home a[href="#/explore/'+key+'"]:visible';
     const link=page.locator(selector).first();
     await link.waitFor();await link.click();
     await page.waitForURL('**/#/explore/'+key);
     if(key==='tech'){
       await page.getByRole('heading',{name:'ТехБаза TrakSOS',exact:true}).waitFor();
       continue;
     }
     await page.getByRole('dialog',{name:'Вход по номеру телефона'}).waitFor();
     if(!await page.locator('.owner20-home').isVisible())throw Error(key+': lost approved 617 home in service auth');
     if(key==='sos'||key==='van'){
       const context=key==='sos'?'Вы выбрали: Помощь SOS':'Вы выбрали: Выездной мастер';
       if(!await page.getByRole('dialog',{name:'Вход по номеру телефона'}).getByText(context,{exact:true}).isVisible())throw Error(key+': incorrect service context');
     }
    }
    for(const [selector,target] of [['.owner20-signin','#/login'],['.owner20-topnav a[href="#/join"]','#/join']]){
     await page.goto(BASE+'/#/');
     if(selector.includes('topnav')){await page.locator('.owner20-topnav summary').nth(3).click();}
     const l=page.locator(selector);await l.waitFor();await l.click();await page.waitForURL('**/'+target);
    }
   }
  }finally{await ctx.close();}
 }
 console.log('Approved 20 Nov PC: 6 desktop widths, 5+5+4 content, no overflow, 12 working service routes, real screenshots');
 // #225: real narrow-browser guest layout and shared preview, including
 // hidden SVG duplicates which used to shadow the visible icon gradients.
 // Keep the existing desktop route/visual assertions above unchanged.
 for(const [width,height] of [[320,740],[360,780],[390,844],[412,892],[430,932],[568,320],[899,850],[900,700],[980,850],[1040,850],[1199,850],[1200,850],[1536,864]]){
  const narrow=width<900;
  const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',
    ...(narrow?{isMobile:true,hasTouch:true}:{})});
  const page=await ctx.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
  try{
   await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
   const home=page.locator('#public-home.owner20-home');
   await home.waitFor();const phone=home.locator('.traksos-app-phone');
   await phone.scrollIntoViewIfNeeded();
   const result=await home.evaluate(async root=>{
    const phone=root.querySelector('.traksos-app-phone'),screen=phone.querySelector('.traksos-app-phone-screen');
    const icons=[...phone.querySelectorAll('svg.traksos-service-icon')];
    const images=[...phone.querySelectorAll('img')];await Promise.all(images.map(image=>image.decode()));
    const allIds=[...document.querySelectorAll('svg.traksos-service-icon [id]')].map(node=>node.id);
    const ownReferences=icons.every(svg=>{
     const local=new Set([...svg.querySelectorAll('[id]')].map(node=>node.id));
     return [...svg.querySelectorAll('[fill],[stroke]')].every(node=>['fill','stroke'].every(attr=>{
      const match=(node.getAttribute(attr)||'').match(/^url\(#(.+)\)$/);return !match||local.has(match[1]);
     }));
    });
    const main=document.querySelector('main.owner20-home'),footer=document.querySelector('.site-footer'),dock=document.querySelector('.trakbot-dock');
    const rect=node=>node.getBoundingClientRect();
    const inside=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1;
    const cardBodies=[...root.querySelectorAll('.owner20-feature,.owner20-quick>a')].every(card=>
     [...card.children].filter(child=>{const style=getComputedStyle(child),box=rect(child);return box.width>0&&box.height>0&&style.display!=='none'&&style.visibility!=='hidden'&&style.position!=='absolute';}).every(child=>inside(rect(child),rect(card))));
    const cols=selector=>{const node=root.querySelector(selector);return node?getComputedStyle(node).gridTemplateColumns.split(' ').length:0;};
    return {client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,
      phoneWidth:rect(phone).width,screenFits:screen.scrollHeight<=screen.clientHeight+1,
      icons:icons.length,iconSize:Math.min(...icons.map(icon=>rect(icon).width)),
      images:images.every(image=>image.naturalWidth>0),ownReferences,uniqueIds:new Set(allIds).size===allIds.length,cardBodies,
      labels:[...phone.querySelectorAll('.traksos-app-phone-services > span')].every(node=>node.scrollWidth<=node.clientWidth+1&&parseFloat(getComputedStyle(node).fontSize)>=10),
      cols:cols('.owner20-features'),quickCols:cols('.owner20-quick'),
      mainPadding:main?parseFloat(getComputedStyle(main).paddingBottom):null,footerPadding:parseFloat(getComputedStyle(footer).paddingBottom),
      dockMargin:parseFloat(getComputedStyle(dock).marginBottom),dockPosition:getComputedStyle(dock).position,
      mapLinkColor:root.querySelector('.owner20-map-footer-open')?getComputedStyle(root.querySelector('.owner20-map-footer-open')).color:null};
   });
   if(result.scroll>result.client+1||!result.screenFits||result.phoneWidth<178||result.icons!==4||result.iconSize<24||
      !result.images||!result.ownReferences||!result.uniqueIds||!result.cardBodies||!result.labels||errors.length)
     throw Error(width+': guest responsive layout, phone or SVG references regressed '+JSON.stringify(result));
   if(narrow&&(result.mainPadding!==24||result.footerPadding!==18||result.dockMargin!==16||result.mapLinkColor!=='rgb(255, 153, 77)'||result.cols!==1||result.quickCols!==1))
     throw Error(width+': obsolete guest bottom reserve or map link returned '+JSON.stringify(result));
   if(!narrow){
     const columns=width<1040?2:width<1200?3:5;
     if(result.cols!==columns||result.quickCols!==columns||(width<1200&&result.dockPosition!=='relative'))
      throw Error(width+': intermediate rich home does not reflow '+JSON.stringify(result));
   }
   await page.screenshot({path:'e2e/shots/owner20-pc/guest-responsive-phone-'+width+'.png',animations:'disabled'});
  }finally{await ctx.close();}
 }
 console.log('Guest responsive: 13 widths, no horizontal overflow, phone and gradient identities correct, guest spacing only');
 // Android Chrome desktop-site mode can expose a wide CSS viewport while
 // keeping touch input. Exercise that combination independently of the width.
 {
  const ctx=await browser.newContext({viewport:{width:980,height:850},locale:'ru-RU',isMobile:true,hasTouch:true,serviceWorkers:'block',
   userAgent:'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'});
  const page=await ctx.newPage();
  try{
   await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
   const home=page.locator('#public-home.owner20-home');await home.waitFor();
   const geometry=await home.evaluate(root=>({
    touch:navigator.maxTouchPoints>0,viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,
    phones:[...root.querySelectorAll('.traksos-app-phone')].filter(el=>el.getBoundingClientRect().width>0).length,
    columns:getComputedStyle(root.querySelector('.owner20-features')).gridTemplateColumns.split(' ').length}));
   if(!geometry.touch||geometry.viewport<900||geometry.scroll>geometry.viewport+1||geometry.phones!==1||geometry.columns!==2)
    throw Error('Android desktop-site fixture regressed '+JSON.stringify(geometry));
   const service=home.locator('.owner20-quick-van[href="#/explore/van"]');
   await service.tap();await page.waitForURL('**/#/explore/van');
   await page.getByRole('dialog',{name:'Вход по номеру телефона'}).waitFor();
   await page.goBack();await home.waitFor();
   await home.locator('.traksos-app-preview-link[href="#/company"]').tap();await page.waitForURL('**/#/company');
   await page.goBack();await home.waitFor();
   for(const target of [page.locator('.site-footer a[href="#/company"]').first(),page.locator('.trakbot-dock-launcher')]){
    await target.scrollIntoViewIfNeeded();
    const hit=await target.evaluate(node=>{const r=node.getBoundingClientRect();return node.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));});
    if(!hit)throw Error('Desktop-site touch guest footer/dock hit target obscured');
   }
  }finally{await ctx.close();}
 }
 console.log('Android desktop-site touch fixture: real service and company routes; Back and footer/dock hit targets');
}finally{await browser.close();}
