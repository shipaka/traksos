import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base=process.env.BASE_URL||'http://127.0.0.1:8080';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
try {
 for(const [w,h] of [[320,568],[390,844],[412,892],[430,932],[980,850],[1040,850],[1199,850],[1200,850],[1280,850],[1281,850],[1440,900],[1536,864]]){
  const c=await browser.newContext({viewport:{width:w,height:h},isMobile:w<1000,hasTouch:w<1000,serviceWorkers:'block'});
  const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(String(e)));
  await p.goto(base+'/#/');
  const home=p.locator('#public-home.owner20-home');await home.waitFor();
  assert.equal(await p.locator('main.public-landing').count(),0);
  assert.equal(await home.locator('.owner20-quick>a').count(),5);
  assert.equal(await home.locator('.owner20-features>a').count(),5);
  const geom=await home.evaluate(el=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,sos:el.querySelector('.owner20-alert').getBoundingClientRect().bottom,viewport:innerHeight}));
  assert.equal(geom.width,geom.scroll);
  const photo=await home.locator('.owner20-photo').evaluate(el=>{
   const r=el.getBoundingClientRect(), c=getComputedStyle(el,'::after');
   const lead=el.parentElement.querySelector('.owner20-lead').getBoundingClientRect();const sos=el.parentElement.querySelector('.owner20-alert').getBoundingClientRect();
   return {w:r.width,h:r.height,afterW:parseFloat(c.width),afterH:parseFloat(c.height),asset:c.backgroundImage,size:c.backgroundSize,pos:c.backgroundPosition,transform:c.transform,underLead:r.left<=lead.left+1&&r.right>=lead.right-1&&r.top<=lead.top+1&&r.bottom>=sos.bottom-1};
  });
  assert.ok(photo.asset.includes('owner20-photo-background-approved-retouched.webp'),JSON.stringify(photo));
  if(w<=1280){
   assert.ok(Math.abs(photo.afterW/photo.afterH-439/324)<.02,JSON.stringify(photo));
   assert.ok(photo.afterW<=photo.w+1&&photo.afterH<=photo.h+1&&photo.underLead,JSON.stringify(photo));
   assert.ok(Math.abs(parseFloat(photo.size)-349.8861)<.02&&photo.size.endsWith('100%'),JSON.stringify(photo));
   assert.ok(Math.abs(parseFloat(photo.pos)-49.68095)<.02&&photo.transform==='none',JSON.stringify(photo));
  }
  if(w<900){
   assert.ok(geom.sos<=geom.viewport);
   assert.ok(await p.locator('.owner20-mobile-search').isVisible());
   assert.equal(await p.locator('.owner20-compact-menu>nav').isVisible(),false);
   assert.equal(await p.locator('.owner20-compact-menu>nav').evaluate(e=>e.getBoundingClientRect().width),0);
   const search=p.getByRole('combobox',{name:'Поиск разделов и услуг'});
   await search.fill('запчасти');
   await search.press('Enter');
   await p.waitForURL('**/#/register');
   await p.getByRole('dialog').waitFor();await p.locator('.tr-auth-close').click();await p.waitForURL('**/#/');
   assert.ok(await p.locator('.owner20-mobile-register').isVisible());
   await p.locator('.owner20-compact-menu summary').click();
   for(const k of ['van','tow','sto','consult','parts','insurance','ecu','tech','inspection'])
    assert.ok(await p.locator('.owner20-mobile-menu-services a[href="#/explore/'+k+'"]').isVisible());
   await p.locator('.owner20-compact-menu summary').click();
   for(const [sel,url] of [['.owner20-signin','login'],['.owner20-mobile-register','register'],['.owner20-alert','explore/sos']]){
    await p.locator(sel).click();await p.waitForURL('**/#/'+url);await p.getByRole('dialog').waitFor();
    await p.locator('.tr-auth-close').click();await p.waitForURL('**/#/');
   }
  }else{
   assert.equal(await p.locator('.owner20-mobile-search').isVisible(),false);
   assert.equal(await p.locator('.owner20-mobile-register').isVisible(),false);
   if(w>=1200&&w<1400)assert.equal(await p.locator('.owner20-tagline').isVisible(),false);
   const headerWithin=await home.locator('.owner20-top').evaluate(el=>{const box=el.getBoundingClientRect();return [...el.querySelectorAll('a,summary,.owner20-tagline')].filter(e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0&&(!e.closest('details:not([open])')||e.matches('details:not([open])>summary'))).every(e=>{const r=e.getBoundingClientRect();return r.top>=box.top-2&&r.bottom<=box.bottom+2&&r.left>=box.left-2&&r.right<=box.right+2;});});
   assert.ok(headerWithin,'Desktop header controls leave header at '+w);
  }
  assert.equal(errors.length,0);
  await c.close();
 }
 console.log('Shared browser home: mobile catalogue, search, login/register/SOS, 5+5, wide desktop preservation, twelve responsive widths, approved photo crop and proportions.');
}finally{await browser.close();}
