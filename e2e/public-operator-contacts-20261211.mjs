import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, devices } from 'playwright';

const base=process.env.SANDBOX_BROWSER_BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const out=process.env.QA_CAPTURE_DIR??process.env.QA_LOG??'e2e/shots/operator-contacts';
await mkdir(out,{recursive:true});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:undefined);
const clean={phone:'+7 (000) 000-00-00',email:'qa+support@example.invalid'};
const invalid={phone:'уточняется',email:'не настроена'};
const partial={phone:clean.phone,email:invalid.email};
const cases=[[320,568],[390,844],[568,320],[1440,900]];
try{
 for(const [width,height] of cases){
  const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  await c.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
  await c.route('**/*',r=>new URL(r.request().url()).origin===base&&r.request().method()==='GET'?r.continue():r.abort());
  const p=await c.newPage();p.setDefaultTimeout(9500);
  let current=clean;await p.route('**/api/legal',r=>r.fulfill({json:current}));
  const footer=p.getByRole('contentinfo').last();
  const tel=where=>where.locator('a[href="tel:+70000000000"]');
  const mail=where=>where.locator('a[href="mailto:qa+support@example.invalid"]');
  try{
   await p.goto(base+'/#/');
   await tel(footer).waitFor();await mail(footer).waitFor();
   await mail(footer).focus();
   assert.equal(await mail(footer).evaluate(e=>e===document.activeElement&&getComputedStyle(e).textDecorationLine.includes('underline')),true);
   await p.screenshot({path:out+'/footer-contacts-'+width+'.png'});
   current=invalid;
   await p.reload();
   await footer.getByText('Персональные данные',{exact:true}).waitFor();
   assert.equal(await footer.locator('a[href^="tel:"], a[href^="mailto:"]').count(),0);
   await p.goto(base+'/#/login');
   const help=p.locator('.guest-auth-support');
   await help.getByText('Не удаётся войти?',{exact:true}).click();
   await help.getByText('Опубликованные контакты поддержки пока недоступны.',{exact:true}).waitFor();
   assert.equal(await help.getByText(invalid.email,{exact:false}).count(),0);
   const retry=help.getByRole('button',{name:'Повторить загрузку контактов'});
   await p.screenshot({path:out+'/unusable-contacts-'+width+'.png'});
   current=partial;await retry.press('Enter');
   await tel(help).waitFor();
   await help.getByText('Один из контактов пока недоступен.',{exact:true}).waitFor();
   assert.equal(await help.locator('a[href^="mailto:"]').count(),0);
   current=clean;await retry.press('Enter');
   await mail(help).waitFor();
   await p.waitForFunction(()=>document.activeElement?.textContent==='Контакты поддержки загружены.');
   assert.equal(await retry.count(),0);
   current={};await p.reload();
   await p.locator('.guest-auth-support').getByText('Не удаётся войти?',{exact:true}).click();
   await p.getByText('Контакты поддержки пока не опубликованы.',{exact:true}).waitFor();
   assert.equal(await retry.count(),0);
   console.log(JSON.stringify({width,height,footerValid:true,footerInvalid:true,invalidState:true,partial:true,keyboardRetry:true,unpublished:true}));
  }finally{await c.close();}
 }
}finally{await browser.close();}
