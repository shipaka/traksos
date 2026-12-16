import { watchPageErrors } from './visual-page-errors.mjs';
// Real rendered desktop cabinet evidence. Synthetic accounts ONLY on local CI,
// never a production token, never a synthetic design/mock image.
import { chromium } from 'playwright';
import { mkdir,writeFile } from 'node:fs/promises';
const BASE=process.env.BASE_URL||'http://127.0.0.1:8080';
if(!['localhost','127.0.0.1'].includes(new URL(BASE).hostname))throw Error('Local CI only');
const out='e2e/shots/owner20-cabinets';
await mkdir(out,{recursive:true});
const cases=[
 {id:'owner',phone:'+79990000341',accountType:'owner',mode:'client',url:'#/',inside:'#/garage'},
 {id:'driver',phone:'+79990000342',accountType:'driver',mode:'client',url:'#/',inside:'#/orders'},
 {id:'master',phone:'+79990000343',accountType:'master',mode:'performer',url:'#/work',inside:'#/work/me'},
 {id:'tow',phone:'+79990000344',accountType:'tow',mode:'performer',url:'#/work',inside:'#/work/jobs'},
 {id:'service',phone:'+79990000345',accountType:'service',mode:'service',url:'#/base',inside:'#/base/me'},
 {id:'master_service',phone:'+79990000346',accountType:'master_service',mode:'service',url:'#/base',inside:'#/base/money'},
 {id:'insurer',phone:'+79990000347',accountType:'insurer',mode:'insurer',url:'#/insurance',inside:'#/profile'},
 {id:'admin',phone:'+79990000348',accountType:'owner',mode:'admin',url:'#/admin',inside:'#/admin/section/orders',needs:'admin'},
 {id:'moderator',phone:'+79990000349',accountType:'owner',mode:'moderator',url:'#/moderation',inside:'#/profile',needs:'moderator'}
];
async function post(path,body,token){
 const r=await fetch(BASE+path,{method:'POST',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
 const data=await r.json().catch(()=>null);if(!r.ok)throw Error(path+' HTTP '+r.status+' '+JSON.stringify(data));return data;
}
async function get(path,token){
 const r=await fetch(BASE+path,{headers:{authorization:'Bearer '+token}});
 const data=await r.json().catch(()=>null);
 if(!r.ok)throw Error(path+' HTTP '+r.status+' '+JSON.stringify(data));
 return data;
}
async function put(path,body,token){
 const r=await fetch(BASE+path,{method:'PUT',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body)});
 const data=await r.json().catch(()=>null);
 if(!r.ok)throw Error(path+' HTTP '+r.status+' '+JSON.stringify(data));
 return data;
}
/** Prepare genuine role dashboards using LOCAL synthetic accounts.
 * Avoid publishing fixture accounts, implying real partners or altering live data.
 * No job/order/payment is created by this visual test. */
async function ensureConfiguredWorkspace(c,token){
 if(['master','tow','master_service'].includes(c.id)){
  const profile=await get('/api/performer/profile',token);
  const kind=c.id==='tow'?'tow':'master';
  if(!profile){
   await put('/api/performer/profile',{
    kind,name:c.id==='tow'?'Тестовый эвакуаторщик — локальный стенд':'Тестовый мастер — локальный стенд',
    specialties:kind==='tow'?[]:['electric','diag'],brands:{},tier:'eco'
   },token);
  }
 }
 if(['service','master_service'].includes(c.id)){
  const data=await get('/api/base',token);
  if(!data?.center){
   await put('/api/base',{
    name:'Тестовая СТО TrakSOS — локальный стенд',
    address:'Санкт-Петербург, только тестовый стенд',
    brands:['Scania','Volvo'],accepts:['quick','day']
   },token);
  }
 }
}
const browser=await chromium.launch();
const results=[];
let localAdminToken=null;
try{
 for(const c of cases){
  try{
   const sms=await post('/api/auth/code',{phone:c.phone});
   if(!/^\d{4,6}$/.test(sms?.devCode||''))throw Error('Dev SMS code not provided');
   const account=await post('/api/auth/verify',{phone:c.phone,code:sms.devCode,accountType:c.accountType,password:'Visual-Local-2026!'});
   if(!account?.token)throw Error('No session token');
   let token=account.token;
   if(c.id==='admin' && account.user?.roles?.includes('admin'))localAdminToken=token;
   // A moderator role is NEVER granted by SMS possession. Use the real
   // administrator-only role assignment, then log in again because the
   // backend correctly invalidates prior sessions on privilege changes.
   if(c.id==='moderator' && !account.user?.roles?.includes('moderator')){
     if(!localAdminToken)throw Error('Local admin account must be created first');
     await post('/api/admin/users/'+account.user.id+'/roles',{roles:['moderator']},localAdminToken);
     const fresh=await post('/api/auth/login',{phone:c.phone,password:'Visual-Local-2026!'});
     if(!fresh.token)throw Error('Moderator password login failed after role assignment');
     token=fresh.token;
   }
   const identity=await get('/api/me',token);
   if(c.needs && !identity.roles?.includes(c.needs))throw Error('Staff role not confirmed by live /api/me: '+c.needs);
   await ensureConfiguredWorkspace(c,token);
   for(const width of (c.id==='admin'?[1440,1672,390]:[1440,390])){
    const context=await browser.newContext({viewport:{width,height:width===390?844:width===1672?941:900},locale:'ru-RU',deviceScaleFactor:c.id==='owner'?2:1});
    const page=await context.newPage();
    const assertClean=watchPageErrors(page);
    await page.addInitScript(({token,mode})=>{localStorage.setItem('traksos.token',token);localStorage.setItem('traksos.mode',mode)}, {token,mode:c.mode});
    try {
     await page.goto(BASE+'/'+c.url,{waitUntil:'domcontentloaded'});
     await page.locator('.app').waitFor();
     // Accept the current local offer through the real UI if required.
     const offers=await fetch(BASE+'/api/me/offers',{headers:{authorization:'Bearer '+token}}).then(r=>r.ok?r.json():[]);
     const legalAudiences={client:['client'],performer:['performer'],
       service:['performer'],insurer:['insurer'],admin:[],moderator:[]}[c.mode]??[];
     for(const o of offers.filter(x=>x.current&&!x.accepted &&
       (x.audience==='privacy'||legalAudiences.includes(x.audience)))){
       const dlg=page.getByRole('dialog',{name:o.name});
       await dlg.waitFor({state:'visible',timeout:12000});
       await dlg.locator('input[type=checkbox]').check();
       await dlg.getByRole('button',{name:'Принимаю'}).click();
       await dlg.waitFor({state:'detached',timeout:12000});
     }
     await page.locator('.account-menu > summary').waitFor({timeout:14000});
     await page.evaluate(()=>document.fonts.ready);
     await page.waitForTimeout(650);
     const dims=await page.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
     if(dims.scroll>dims.client+3){
       const offenders=await page.evaluate(()=>Array.from(document.querySelectorAll('body *'))
         .filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.right>innerWidth+5;})
         .slice(0,10).map(el=>({tag:el.tagName,cls:String(el.className).slice(0,100),
           right:Math.round(el.getBoundingClientRect().right),
           width:Math.round(el.getBoundingClientRect().width)})));
       throw Error('Horizontal overflow '+JSON.stringify({dims,offenders}));
     }
     await assertClean(c.id+' '+width+' workdesk');
     if(c.id==='admin' && width===390) {
       // 618 Chrome and Android must share the same mobile admin fallback.
       if(await page.locator('.approved-pc').count())
         throw Error('390px mobile admin incorrectly rendered the PC 617 workdesk');
       if(!await page.locator('.tabbar a[href="#/admin"]').isVisible())
         throw Error('Mobile admin has no working home navigation');
     }
     if(c.id==='moderator'&&await page.locator('.trakbot-dock').count())
       throw Error('Moderator workdesk unexpectedly shows floating TrakBot: '+width);
     if(c.id==='owner' && width===390){
       // The 618.png phone dashboard uses four SVG service actions and
       // genuine vehicle/order links, not the retired desktop crop atlas.
       const desk=page.locator('main .and19-workspace.and19-client');
       await desk.waitFor({state:'visible',timeout:14_000});
       const visual=await page.evaluate(()=>{
         const logo=document.querySelector('.top .tr-approved-brand-logo img');
         const services=Array.from(document.querySelectorAll('.and19-client .and19-services>a'));
         return {
           logo:logo?.getAttribute('src'),
           logoLoaded:!!logo?.complete && logo.naturalWidth===274 && logo.naturalHeight===46,
           logoWidth:logo?.getBoundingClientRect().width ?? 0,
           icons:document.querySelectorAll('.and19-client .and19-service-symbol svg').length,
           routes:services.map(a=>a.getAttribute('href')),
           oldCards:document.querySelectorAll('.desktop-quick-links,.desktop-quick-card,.desktop-hero').length,
           tabs:Array.from(document.querySelectorAll('.tabbar a')).map(a=>a.getAttribute('href')),
         };
       });
       const expected=['#/sos','#/new/tow','#/services','#/new/consult'];
       const tabs=['#/','#/orders','#/air','#/garage','#/menu'];
       if(visual.logo!=='/traksos-brand-logo-approved-618.png'||!visual.logoLoaded||
          visual.logoWidth>274.5||visual.icons!==4||visual.oldCards!==0||
          JSON.stringify(visual.routes)!==JSON.stringify(expected)||
          JSON.stringify(visual.tabs)!==JSON.stringify(tabs))
         throw Error('Owner-approved 618 phone actions, logo or navigation broken: '+JSON.stringify(visual));
       console.log('Approved owner 618.png mobile workspace: real SVG services, links and logo PASS');
     }
     if(width>=1440) {
       // 20 Nov owner-approved desktop contracts: real React workdesk, not an image.
       const workdesk=page.locator('.approved-pc');
       await workdesk.waitFor({timeout:14000});
       const roleExpected=c.id==='master_service'?'service':c.id;
       const roleClass='approved-pc-'+(roleExpected==='owner'||roleExpected==='driver'?'client':roleExpected==='tow'||roleExpected==='master'?'performer':roleExpected==='insurer'?'insurance':roleExpected);
       if(!await workdesk.evaluate((node,cls)=>node.classList.contains(cls),roleClass))
         throw Error('Wrong approved role workdesk: '+c.id+' expected '+roleClass);
       const roleArtKey={owner:'owner',driver:'driver',master:'master',
         tow:'tow',service:'service',master_service:'service',
         insurer:'insurer',moderator:'moderator',admin:'admin'}[c.id];
       if(roleArtKey){
         const art=await workdesk.locator('.approved-pc-heading').evaluate(el=>{
           const style=getComputedStyle(el,'::after');
           const old=el.querySelector(':scope>img');
           const feature=el.querySelector(':scope>.traksos-feature-art');
           return {key:el.getAttribute('data-role-art'),image:style.backgroundImage,
             mask:style.maskImage,backgroundPos:style.backgroundPosition,
             oldDisplay:old?getComputedStyle(old).display:'none',
             featureDisplay:feature?getComputedStyle(feature).display:'none'};
         });
         if(art.key!==roleArtKey||
           !art.image.includes('traksos-role-banners-approved-atlas-20261122.webp')||
           !art.mask.includes('linear-gradient')||
           art.oldDisplay!=='none'||art.featureDisplay!=='none')
           throw Error('Approved role banner lost or second image reappeared: '+c.id+' '+JSON.stringify(art));
       }
       const symbolRoles={master:'master',tow:'tow',service:'service',
         master_service:'service',insurer:'insurer'};
       const symbolKind=symbolRoles[c.id];
       if(symbolKind){
         const roleSymbol=workdesk.locator('.approved-pc-heading-role-icon');
         if(await roleSymbol.count()!==1||
            await roleSymbol.getAttribute('data-role-icon')!==symbolKind||
            await roleSymbol.locator('svg[aria-hidden="true"]').count()!==1)
           throw Error('Desktop cabinet role icon differs from public/partner shared SVG for '+c.id);
         const geom=await roleSymbol.evaluate(el=>{
           const r=el.getBoundingClientRect();
           const heading=el.closest('.approved-pc-heading')?.getBoundingClientRect();
           return {right:r.right,bottom:r.bottom,left:r.left,
             headingRight:heading?.right,headingBottom:heading?.bottom};
         });
         if(geom.right>geom.headingRight+2||geom.bottom>geom.headingBottom+2)
           throw Error('Cabinet icon overlays outside its banner: '+JSON.stringify(geom));
       }
       const columns=page.locator('.approved-pc-three');
       if(await columns.count()!==1)throw Error('Exactly one full-size workdesk expected: '+c.id);
       const realTabs=page.locator(['owner','driver'].includes(c.id)
         ?'.approved-pc-active-order-nav .approved-pc-tabs [role="tab"]'
         :'.approved-pc > .approved-pc-tabs [role="tab"]');
       // A brand-new driver/fleet owner with zero active jobs has no fake order tab.
       if(!['driver','owner','admin'].includes(c.id)&&await realTabs.count()<1)
         throw Error('Desktop tabs missing: '+c.id);
       if(['driver','owner'].includes(c.id)&&await page.locator('.approved-pc-order-heading').count()!==1)
         throw Error('Owner/driver active orders heading missing');
       if(['master','tow'].includes(c.id)){
         if(await realTabs.count()!==2)throw Error('Expected current work and new offers modes: '+c.id);
         await realTabs.nth(1).click();
         if((await realTabs.nth(1).getAttribute('aria-selected'))!=='true')throw Error('New offers mode did not change');
         await realTabs.nth(0).click();
       }
       if(c.id==='insurer') {
         // A verified empty queue must use the SAME canonical insurance
         // picture as the public tile, not the old rectangular shield cutout.
         const pane=page.locator('.approved-pc-insurance-empty-visual');
         if(await pane.count()){
           const decoration=await pane.evaluate(el=>({
             background:getComputedStyle(el,'::before').backgroundImage,
             mask:getComputedStyle(el,'::before').maskImage,
           }));
           if(!decoration.background.includes('traksos-feature-insurance-desktop-20261122.webp')||
              !decoration.mask.includes('linear-gradient')||
              decoration.background.includes('owner20-artwork-sprite-retouched.webp'))
             throw Error('Insurer empty queue still has a pasted shield rectangle: '+JSON.stringify(decoration));
         }
       }
       if(c.id==='admin'){
         await page.locator('.approved-pc-geo-compact, .approved-pc-geo-live').first().waitFor({timeout:14000});
         // The decorative outline was a regression: it showed an imaginary
         // geography regardless of real server data.
         if(await page.locator('.approved-pc-russia').count())
           throw Error('Admin still displays the static fake Russia map');
         const geoApi=await fetch(BASE+'/api/admin/summary',{
           headers:{authorization:'Bearer '+token}
         }).then(r=>r.json());
         const count=geoApi.coverage?.centers?.length||0;
         const compact=page.locator('.approved-pc-geo-compact');
         const live=page.locator('.approved-pc-geo-live');
         if(count===0){
           if(await compact.count()!==1||await live.count()||
             await compact.getAttribute('open')!==null)
             throw Error('No real coordinates: admin coverage must be one collapsed line');
         }else{
           await live.locator('.roadside-map-load').waitFor({timeout:14000});
           if(await live.count()!==1 || await live.locator('.roadside-map iframe').count()!==0)
             throw Error('Verified coordinates must be behind explicit third-party map consent');
         }
       }
       if(c.id==='admin'&&width===1440){
         // Strictly SYNTHETIC LOCAL browser fixture. Prove that a new verified
         // coordinate opens the REAL map and that it disappears again when
         // the fixture is removed. Never include mocked points in screenshots.
         const fixture='**/api/admin/summary';
         const replaceCoverage=async(route)=>{
           const response=await route.fetch();
           const actual=await response.json();
           await route.fulfill({response,json:{...actual,coverage:{centers:[{
             id:'synthetic-ci-sto',name:'Тестовая СТО — только CI',
             address:'Синтетические координаты, не реальный партнёр',
             lat:59.9343,lng:30.3351
           }]}}});
         };
         const externalMap='https://www.openstreetmap.org/**';
         const requested=[];
         const isolateMap=async route=>{
           requested.push(route.request().url());
           // No synthetic or genuine private location leaves this CI process.
           await route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Local map consent test</title>'});
         };
         await page.route(externalMap,isolateMap);
         await page.route(fixture,replaceCoverage);
         try{
           await page.reload({waitUntil:'domcontentloaded'});
           const map=page.locator('.approved-pc-geo-live .roadside-map');
           const load=map.getByRole('button',{name:'Загрузить карту OpenStreetMap'});
           await load.waitFor({timeout:14000});
           if(await page.locator('.approved-pc-geo-compact').count())
             throw Error('New confirmed point did not expand verified partner map');
           if(await map.locator('iframe').count()||requested.length)
             throw Error('Admin map sent coordinates before explicit consent');
           await load.click();
           await map.locator('iframe').waitFor({timeout:14000});
           await page.waitForFunction(()=>!!document.querySelector('.approved-pc-geo-live iframe')?.getAttribute('src'));
           const mapUrl=await map.locator('iframe').getAttribute('src');
           if(!mapUrl?.includes('59.934300')||!mapUrl.includes('30.335100'))
             throw Error('Admin map did not use API-confirmed coordinates');
         }finally{
           await page.unroute(fixture,replaceCoverage);
           // Restore genuine backend state before taking any evidence PNG.
           // Keep the external request isolated through reload.
           try{
             await page.reload({waitUntil:'domcontentloaded'});
             await page.locator('.approved-pc-geo-compact, .approved-pc-geo-live').first().waitFor({timeout:14000});
             if(await page.locator('.approved-pc-geo-live iframe').count())
               throw Error('Admin map reused consent after reload');
           }finally{await page.unroute(externalMap,isolateMap);}
         }
       }
       if(c.id==='moderator'&&await workdesk.locator('.approved-pc-bot').count())
         throw Error('Moderator workdesk must not force TrakBot');
       if(!['moderator','admin'].includes(c.id)&&await workdesk.locator('.approved-pc-bot').count()!==1)
         throw Error('Expected original TrakBot launch for '+c.id);
       // The desktop must show ONE onboarding prompt, not two stacked panels.
       const prompts=await page.locator('.tr-training-invite:visible, section.card[aria-label="Знакомство с TrakSOS"]:visible').count();
       if(prompts>1)throw Error('Duplicate desktop training prompts: '+prompts);
     }
     await page.screenshot({path:out+'/'+c.id+'-home-'+width+'-viewport.png',fullPage:false,animations:'disabled',scale:'css'});
     await page.screenshot({path:out+'/'+c.id+'-home-'+width+'.png',fullPage:true,animations:'disabled',scale:'css'});
     if(c.id==='owner')await page.screenshot({
       path:out+'/'+c.id+'-home-'+width+'-retina2x.png',fullPage:false,animations:'disabled',scale:'device'
     });
     if(width===390&&c.id==='owner'){
       const emptyPhoto=page.locator('.and19-empty .tr-approved-empty-scene--orders img');
       if(await emptyPhoto.count()){
         const fillsScene=await emptyPhoto.evaluate(async img=>{
           await img.decode();
           const frame=img.parentElement;
           const idealHeight=frame.clientWidth*img.naturalHeight/img.naturalWidth;
           return Math.abs(frame.clientHeight-idealHeight)<=1 &&
             Math.abs(img.clientWidth-frame.clientWidth)<=1;
         });
         if(!fillsScene)throw Error('Empty orders photo leaves unused space or crops the truck');
       }
       const notice=page.locator('footer.site-footer > .banner');
       await notice.waitFor({state:'visible'});
       const dismiss=notice.getByRole('button',{name:'Понятно'});
       await dismiss.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
       const buttonRect=await dismiss.boundingBox();
       const tabRect=await page.locator('.tabbar').boundingBox();
       if(!buttonRect||!tabRect||buttonRect.y+buttonRect.height>=tabRect.y-4)
         throw Error('Cookie dismiss button lies under fixed role tabbar');
       const clickable=await dismiss.evaluate(el=>{
         const box=el.getBoundingClientRect();
         const hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
         return !!hit&&(hit===el||el.contains(hit));
       });
       if(!clickable)throw Error('Cookie dismiss button intercepted by overlay');
       const floatingBot=page.locator('.trakbot-dock-launcher');
       if(await floatingBot.count()&&await floatingBot.isVisible())
         throw Error('Floating TrakBot overlaps mobile cookie consent');
       await page.screenshot({path:out+'/owner-cookie-consent-390-viewport.png',
         fullPage:false,animations:'disabled'});
       await dismiss.click();
       await notice.waitFor({state:'detached'});
       if(await floatingBot.count())await floatingBot.waitFor({state:'visible'});
     }
     // Desktop primary links must lead to the same working sections as mobile.
     const workLinks={
       master:[['#/work/chats','Чат']],
       tow:[['#/work/chats','Чат']],
       service:[['#/base/inbox','Входящие заявки']],
       master_service:[['#/base/inbox','Входящие заявки']],
       insurer:[['#/insurance/requests','Заявки'],['#/insurance/chats','Чат']]
     }[c.id]??[];
     for(const [href,label] of workLinks){
       const nav=page.locator(width>=1440?'.desktop-sidebar':'.tabbar');
       const link=nav.locator('a[href="'+href+'"]');
       if(await link.count()!==1 || !await link.isVisible())
         throw Error(c.id+' '+width+': missing or duplicate primary work link '+href);
       if(width>=1440 && !(await link.textContent()).includes(label))
         throw Error(c.id+' '+width+': ambiguous desktop work link '+href);
       await link.click();
       await page.waitForURL(url=>url.hash===href);
       await page.locator('main').first().waitFor({state:'visible'});
       // Hash navigation precedes React's route commit. Wait for the real
       // selected class rather than sampling the previous screen immediately.
       if(width>=1440)
         await nav.locator('a.active[href="'+href+'"]').waitFor({state:'visible',timeout:12000});
       if(await page.getByText('Не удалось открыть раздел',{exact:true}).count())
         throw Error(c.id+' '+width+': work route crashed '+href);
       await assertClean(c.id+' '+width+' '+href);
       await page.goto(BASE+'/'+c.url,{waitUntil:'domcontentloaded'});
       await page.locator('.account-menu > summary').waitFor({timeout:12000});
     }
     await assertClean(c.id+' '+width+' workdesk interactions');
     await page.goto(BASE+'/'+c.inside,{waitUntil:'domcontentloaded'});
     await page.locator('.account-menu > summary').waitFor({timeout:12000});
     await page.waitForTimeout(500);
     if(await page.getByText('Не удалось открыть раздел').count())throw Error('Inner route crashed');
     if(width===1440&&['owner','driver'].includes(c.id)){
       const roleText=await page.locator('.tr-inner-overline').first().textContent();
       const expected=c.id==='owner'?'Кабинет владельца автопарка':'Кабинет водителя автопарка';
       if(!roleText?.includes(expected))throw Error('Inner page lost role-specific header: '+c.id);
       if(await page.locator('.tr-inner-rail a[href="'+c.inside+'"]').count())
         throw Error('Inner quick links contain current-route self-link: '+c.id);
     }
     if(width===1440&&c.id==='master'&&
       await page.locator('.tr-inner-back').count())
       throw Error('Master inner profile has duplicate back navigation');
     if(c.id==='moderator'&&await page.locator('.trakbot-dock').count())
       throw Error('Moderator inner page unexpectedly shows floating TrakBot: '+width);
     if(c.id==='admin') await page.locator('.admin-stage-content .admin-orders-zero, .admin-stage-content .list-item').first().waitFor({timeout:12000});
     if(c.id==='owner'){
       const savedVehicles=await fetch(BASE+'/api/vehicles',{headers:{
         authorization:'Bearer '+token
       }}).then(r=>r.json());
       if(Array.isArray(savedVehicles)&&savedVehicles.length===0){
         await page.locator('.tr-approved-garage-compact').waitFor();
         if(await page.locator('.tr-approved-empty-scene--fleet').count()||
            await page.locator('.tr-approved-garage-empty').count())
           throw Error('Empty garage still shows a fictional truck and route');
         if(await page.locator('.tr-approved-garage-compact-link').count()!==1)
           throw Error('Empty owner garage lost Add Vehicle action');
         if(width===390){
           const geometry=await page.locator('.tr-approved-garage-compact').evaluate(el=>{
             const copy=el.querySelector('.tr-approved-garage-compact-copy').getBoundingClientRect();
             const action=el.querySelector('.tr-approved-garage-compact-link').getBoundingClientRect();
             return {copyWidth:copy.width,copyBottom:copy.bottom,
               actionTop:action.top,actionRight:action.right,
               viewportWidth:document.documentElement.clientWidth};
           });
           if(geometry.copyWidth<170||geometry.actionTop<geometry.copyBottom-2||
              geometry.actionRight>geometry.viewportWidth+2)
             throw Error('Phone empty garage text wraps into a thin column or overlaps button: '+JSON.stringify(geometry));
         }
       }
       // The new 617 inner hero owns the section title. The retired garage
       // heading remains in React for compatibility, but must not be visible.
       const header=page.locator('.client-garage-page>.client-section-hero');
       await header.waitFor({state:'attached'});
       if(await header.isVisible())
         throw Error('Old garage hero duplicates approved inner heading');
       await page.locator('.desktop-content > .tr-inner-hero[data-traksos-inner-ui="approved-617-618"]')
         .waitFor({state:'visible'});
     }
     await page.screenshot({path:out+'/'+c.id+'-inside-'+width+'-viewport.png',fullPage:false,animations:'disabled',scale:'css'});
     await page.screenshot({path:out+'/'+c.id+'-inside-'+width+'.png',fullPage:true,animations:'disabled',scale:'css'});
     await assertClean(c.id+' '+width+' inner page');
     // The inspection API accepts both insurers and inspection operators.
     // Verify the partner UI applies the SAME role policy on direct navigation.
     if(c.id==='insurer'){
       if(!identity.roles.includes('insurer'))throw Error('Insurer role was not seeded');
       if(width>=1440){
         // The last 100 closed records must not hide three older open cases.
         const oldAction={id:'00000000-0000-4000-8000-000000000910',kind:'insurance',
           number:'LOCAL-INS-ACTION',status:'sent_to_partner',insurance_stage:'sent_to_partner',
           brand:'Scania',model:'R440',plate:'ТЕСТ',created_at:'2025-01-01T10:00:00Z'};
         const secondAction={...oldAction,id:'00000000-0000-4000-8000-000000000911',number:'LOCAL-INS-ACTION-2'};
         const working={...oldAction,id:'00000000-0000-4000-8000-000000000912',number:'LOCAL-INS-WORK',insurance_stage:'offers_sent'};
         const history=Array.from({length:102},(_,i)=>({...oldAction,id:'local-ins-closed-'+i,
           number:'LOCAL-INS-CLOSED-'+i,status:'completed',insurance_stage:'completed',policy_expires_on:'2027-12-10',created_at:'2026-01-01T10:00:00Z'}));
         const reads=[];
         let failHistoryPageTwo=false;
         const legacyMatch=url=>url.pathname==='/api/insurer/requests';
         const pageMatch=url=>url.pathname==='/api/insurer/requests/page';
         const detailMatch=url=>url.pathname.startsWith('/api/insurance/requests/');
         await page.route(legacyMatch,route=>route.fulfill({json:history.slice(0,100)}));
         await page.route(pageMatch,route=>{
           const params=new URL(route.request().url()).searchParams;
           const view=params.get('view'),group=params.get('group'),p=Number(params.get('page'));
           reads.push({view,group,page:p});
           if(view==='history'&&p===2&&failHistoryPageTwo)return route.fulfill({status:503,json:{error:'fixture',message:'Учебный отказ страницы'}});
           const rows=view==='history'?history:view==='all'?[oldAction,secondAction,working,...history]:
             group==='action'?[oldAction,secondAction]:group==='working'?[working]:[oldAction,secondAction,working];
           return route.fulfill({json:{items:rows.slice((p-1)*30,p*30),active:3,history:102,action:2,working:1,
             completed:102,stages:{sent_to_partner:2,offers_sent:1,completed:102},page:p,pageSize:30}});
         });
         await page.route(detailMatch,route=>route.fulfill({json:{request:oldAction,proposals:[]}}));
         await page.goto(BASE+'/#/insurance',{waitUntil:'domcontentloaded'});
         const desk=page.locator('.approved-pc-insurance');
         await desk.locator('a[href="#/insurance/request/'+oldAction.id+'"]').first().waitFor({state:'visible'});
         await desk.getByText('Страница 1 из 1 · Всего: 2',{exact:true}).waitFor();
         const caseRows=desk.locator('button[aria-controls="partner-pc-selected-case"]');
         await caseRows.nth(1).click();
         if(await caseRows.nth(1).getAttribute('aria-pressed')!=='true'||await caseRows.nth(0).getAttribute('aria-pressed')!=='false')
           throw Error('Insurance selection must expose the exact selected row');
         await desk.locator('#partner-pc-selected-case a[href="#/insurance/request/'+secondAction.id+'"]').first().waitFor({state:'visible'});
         await desk.getByRole('tab',{name:/В работе/}).click();
         await desk.locator('a[href="#/insurance/request/'+working.id+'"]').first().waitFor({state:'visible'});
         await desk.getByText('Страница 1 из 1 · Всего: 1',{exact:true}).waitFor();
         await desk.getByRole('tab',{name:/Все/}).click();
         await desk.getByText('Страница 1 из 4 · Всего: 105',{exact:true}).waitFor();
         await desk.getByRole('tab',{name:/История/}).click();
         await desk.getByText('Страница 1 из 4 · Всего: 102',{exact:true}).waitFor();
         await desk.locator('#partner-pc-selected-case').getByText(/Срок полиса: 10\.12\.2027/).waitFor();
         await desk.locator('#partner-pc-selected-case').getByText(/Госномер: ТЕСТ/).waitFor();
         failHistoryPageTwo=true;
         const next=desk.getByRole('button',{name:'Далее',exact:true});
         const prev=desk.getByRole('button',{name:'Назад',exact:true});
         await next.press('Enter');
         await desk.getByText(/Ошибка загрузки данных: Учебный отказ страницы/).first().waitFor();
         if(!await prev.isEnabled()||!await next.isDisabled()||await caseRows.count()!==0)
           throw Error('Failed insurance page must preserve back but not stale cases');
         await prev.press('Enter');
         await desk.getByText('Страница 1 из 4 · Всего: 102',{exact:true}).waitFor();
         await next.press('Enter');
         await desk.getByText(/Ошибка загрузки данных: Учебный отказ страницы/).first().waitFor();
         failHistoryPageTwo=false;
         await desk.getByRole('button',{name:'Обновить',exact:true}).first().press('Enter');
         await desk.getByText('Страница 2 из 4 · Всего: 102',{exact:true}).waitFor();
         await page.waitForFunction(()=>document.activeElement?.textContent==='Результаты · страница 2');
         await desk.getByRole('tab',{name:/Требуют действий/}).click();
         await desk.getByText('Страница 1 из 1 · Всего: 2',{exact:true}).waitFor();
         if(!reads.some(r=>r.group==='action'&&r.page===1)||!reads.some(r=>r.group==='working'&&r.page===1)||
            !reads.some(r=>r.view==='all'&&r.page===1)||!reads.some(r=>r.view==='history'&&r.page===2))
           throw Error('Desktop insurance queue did not use authoritative filters and pages');
         await desk.getByText('Расписание страховых дел пока не подключено. Дата подачи заявки и срок полиса не являются датой визита.',{exact:true}).waitFor();
         if(await desk.getByText(/Календарь показывает только дела текущей страницы/).count())
           throw Error('Insurance queue must not claim dates of requests or policies are visits');
         await page.unroute(legacyMatch);await page.unroute(pageMatch);await page.unroute(detailMatch);
       }
       // A fictitious assigned case is served ONLY to this local Chromium page.
       // It exercises the exact detail link that was broken on the approved PC.
       const assignedId='00000000-0000-4000-8000-000000000999';
       const assignedInspection={id:assignedId,kind:'inspection',number:'LOCAL-TO-999',status:'sent_to_partner',
         brand:'Scania',model:'R440',year:2014,plate:'ТЕСТ',client_name:'Локальный клиент CI',
         comment:'Учебный осмотр — никаких реальных документов',created_at:new Date().toISOString()};
       // The legacy latest-100 list deliberately excludes the old active case.
       // Only the authoritative paginated endpoint may expose it.
       const closedInspection={...assignedInspection,id:'00000000-0000-4000-8000-000000000998',
         number:'LOCAL-TO-HISTORY',status:'completed',brand:'DAF',model:'XF'};
       await page.route(url=>url.pathname==='/api/insurer/inspections',
         route=>route.fulfill({status:200,contentType:'application/json',
           body:JSON.stringify([closedInspection])}));
       const inspectionReads=[];
       // Both layouts read an authoritative page and an independently authorized detail.
       await page.route(url=>url.pathname==='/api/insurer/inspections/page',
         route=>{
           const query=new URL(route.request().url()).searchParams;
           const page=Number(query.get('page')||'1');
           const search=(query.get('q')||'').trim().toLowerCase();
           const matches=!search||JSON.stringify(assignedInspection).toLowerCase().includes(search);
           const view=query.get('view');
           inspectionReads.push({view,page});
           const items=view==='history'&&page<=4?[closedInspection]:page===1&&view!=='history'&&matches?[assignedInspection]:[];
           const active=matches?1:0;
           return route.fulfill({status:200,contentType:'application/json',
             body:JSON.stringify({items,active,history:105,action:active,working:0,completed:105,
               stages:active?{sent_to_partner:1,completed:105}:{completed:105},page,pageSize:30})});
         });
       const detailRequests=[];
       await page.route(url=>url.pathname.startsWith('/api/insurer/inspections/')&&url.pathname!=='/api/insurer/inspections/page',
         route=>{
           const id=new URL(route.request().url()).pathname.split('/').at(-1);
           detailRequests.push(id);
           if(route.request().method()!=='GET')return route.continue();
           return route.fulfill({status:id===assignedId?200:404,contentType:'application/json',
             body:JSON.stringify(id===assignedId?assignedInspection:{error:'not_found',message:'Назначенный техосмотр не найден'})});
         });
       await page.goto(BASE+'/#/inspections',{waitUntil:'domcontentloaded'});
       await page.locator('.account-menu > summary').waitFor({timeout:14000});
       if(await page.getByText('Нет прав оператора техосмотра').count())
         throw Error('Insurer cannot access the inspection workspace despite server authorization');
       await page.locator(width>=1440?'.approved-pc-insurance':'.partner-workspaces')
         .first().waitFor({state:'visible',timeout:14000});
       if(width>=1440){
         const desk=page.locator('.approved-pc-insurance');
         await desk.locator('a[href="#/inspections/'+assignedId+'"]').waitFor({state:'visible'});
         if(!inspectionReads.some(r=>r.view==='active'&&r.page===1))
           throw Error('Desktop inspection queue did not use authoritative active page');
         await desk.getByRole('tab',{name:/История/}).click();
         await desk.getByText('Страница 1 из 4 · Всего: 105',{exact:true}).waitFor();
         await desk.getByRole('button',{name:'Далее',exact:true}).click();
         await desk.getByText('Страница 2 из 4 · Всего: 105',{exact:true}).waitFor();
         if(!inspectionReads.some(r=>r.view==='history'&&r.page===2))
           throw Error('Desktop inspection history did not read page 2');
         await desk.getByRole('tab',{name:/Осмотры в работе/}).click();
         await desk.locator('a[href="#/inspections/'+assignedId+'"]').waitFor({state:'visible'});
         await desk.getByText('Страница 1 из 1 · Всего: 1',{exact:true}).waitFor();
         await desk.getByText(/Расписание визитов пока не подключено/).waitFor();
       }
       await page.screenshot({path:out+'/insurer-inspection-'+width+'-viewport.png',
         fullPage:false,animations:'disabled',scale:'css'});
       await assertClean(c.id+' '+width+' inspection list');
       // The selected assigned case MUST open its own detail, not return the
       // entire queue or a stale desktop workspace.
       const assignedLink=page.locator('a[href="#/inspections/'+assignedId+'"]').first();
       await assignedLink.waitFor({state:'visible',timeout:14000});
       await assignedLink.click();
       await page.locator('.and20-inspection-detail h1').getByText(/LOCAL-TO-999/).waitFor({timeout:14000});
       if(!detailRequests.includes(assignedId))throw Error('Assigned detail was not read independently');
       if(await page.locator('.approved-pc').count())
         throw Error('Selected inspection was not opened as its case detail');
       await assertClean(c.id+' '+width+' inspection detail');
       // Both submenu routes must resolve to their proper contents, rather
       // than the general approved dashboard or a fake missing inspection.
       await page.goto(BASE+'/#/inspections/processing',{waitUntil:'domcontentloaded'});
       await page.locator('.partner-workspaces').waitFor({state:'visible',timeout:14000});
       if(await page.locator('.and20-inspection-detail').count())
         throw Error('Inspection processing list was parsed as an inspection ID');
       await assertClean(c.id+' '+width+' inspection processing');
       const unknownId='00000000-0000-4000-8000-000000000001';
       await page.goto(BASE+'/#/inspections/'+unknownId,{waitUntil:'domcontentloaded'});
       await page.locator('.and20-inspection-detail [role="alert"]').getByText(/Назначенный техосмотр не найден/).waitFor({timeout:14000});
       if(!detailRequests.includes(unknownId))throw Error('Unknown detail was not checked by the scoped endpoint');
       if(await page.locator('.and20-inspection-detail h1').count())throw Error('Unknown detail rendered a case heading');
       if(await page.locator('.approved-pc').count())
         throw Error('A direct inspection detail route incorrectly showed the generic desktop dashboard');
     }
     await assertClean(c.id+' '+width+' final');
     results.push({role:c.id,width,height:width===390?844:width===1672?941:900,result:'screens saved',files:[
       c.id+'-home-'+width+'-viewport.png',
       c.id+'-home-'+width+'.png',
       c.id+'-inside-'+width+'-viewport.png',
       c.id+'-inside-'+width+'.png',
       ...(c.id==='owner'?[c.id+'-home-'+width+'-retina2x.png']:[]),
     ]});
    }finally{await context.close()}
   }
  }catch(error){
   results.push({role:c.id,result:'FAILED',error:String(error)});
   console.error(c.id+': '+String(error));
  }
 }
}finally{await browser.close();}
await writeFile(out+'/capture-report.json',JSON.stringify(results,null,2));
console.log('Owner PC cabinet evidence (real Chromium):',JSON.stringify(results));
const failures=results.filter(x=>x.result==='FAILED');
if(failures.length)process.exitCode=1;
