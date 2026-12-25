import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base=process.env.BASE_URL||'http://127.0.0.1:8080';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
try {
 for(const [w,h] of [[390,844],[412,892],[430,932],[980,850],[1440,900],[1536,864]]){
  const c=await browser.newContext({viewport:{width:w,height:h},isMobile:w<1000,hasTouch:w<1000,serviceWorkers:'block'});
  const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(String(e)));
  await p.goto(base+'/#/');
  const home=p.locator('#public-home.owner20-home');await home.waitFor();
  assert.equal(await p.locator('main.public-landing').count(),0);
  assert.equal(await home.locator('.owner20-quick>a').count(),5);
  assert.equal(await home.locator('.owner20-features>a').count(),5);
  const geom=await home.evaluate(el=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,sos:el.querySelector('.owner20-alert').getBoundingClientRect().bottom,viewport:innerHeight}));
  assert.equal(geom.width,geom.scroll);
  if(w<900){
   assert.ok(geom.sos<=geom.viewport);
   assert.ok(await p.locator('.owner20-mobile-search').isVisible());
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
  }
  assert.equal(errors.length,0);
  await c.close();
 }
 console.log('Shared browser home: mobile catalogue, search, login/register/SOS, 5+5, wide desktop preservation, six responsive widths.');
}finally{await browser.close();}
