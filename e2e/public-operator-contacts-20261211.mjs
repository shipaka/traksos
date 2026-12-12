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
// The login card uses a translucent gradient. Check the actual composited
// backdrop, not merely one CSS stop or a guessed background from the palette.
async function supportLinkContrast(link,decoder,mode){
 const foreground=await link.evaluate(e=>({
   color:getComputedStyle(e).color,underlined:getComputedStyle(e).textDecorationLine.includes('underline')
 }));
 assert.ok(foreground.underlined,mode+' support link must look like a link');
 const saved=await link.evaluate(e=>{
   const style=e.getAttribute('style');
   for(const [k,v] of [['color','transparent'],['text-decoration','none'],['outline-color','transparent']])
     e.style.setProperty(k,v,'important');
   return style;
 });
 let shot;
 try{shot=await link.screenshot({type:'png',animations:'disabled'});}
 finally{await link.evaluate((e,value)=>value===null?e.removeAttribute('style'):e.setAttribute('style',value),saved);}
 const ratio=await decoder.evaluate(async({png,color})=>{
   const picture=new Image();picture.src='data:image/png;base64,'+png;await picture.decode();
   const canvas=document.createElement('canvas');canvas.width=picture.width;canvas.height=picture.height;
   const cx=canvas.getContext('2d');cx.drawImage(picture,0,0);
   const rgb=color.match(/[\d.]+/g).map(Number),pixels=cx.getImageData(0,0,canvas.width,canvas.height).data;
   const light=a=>a.slice(0,3).reduce((s,v,i)=>s+[.2126,.7152,.0722][i]*(v/255<=.04045?v/255/12.92:((v/255+.055)/1.055)**2.4),0);
   const fg=light(rgb);let min=Infinity;
   for(let i=0;i<pixels.length;i+=4){
    const bg=light(pixels.subarray(i,i+3));
    min=Math.min(min,(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05));
   }
   return min;
 },{png:shot.toString('base64'),color:foreground.color});
 assert.ok(Number.isFinite(ratio)&&ratio>=4.5,mode+' support link contrast: '+ratio.toFixed(2)+':1');
 return Number(ratio.toFixed(2));
}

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
   const linkNames=[tel(help),mail(help)];
   const decoder=await c.newPage();
   const contrasts={normal:[],focus:[],hover:[]};
   try{
    await p.bringToFront();
    await p.mouse.move(0,0);
    for(const link of linkNames)contrasts.normal.push(await supportLinkContrast(link,decoder,'normal'));
    await help.getByText('Контакты поддержки загружены.',{exact:true}).focus();
    for(const link of linkNames){
     await p.keyboard.press('Tab');
     assert.ok(await link.evaluate(e=>e===document.activeElement&&e.matches(':focus-visible')));
     await p.waitForFunction(e=>parseFloat(getComputedStyle(e).outlineWidth)>=1.8,await link.elementHandle(),{timeout:1700});
     const ring=await link.evaluate(e=>{const s=getComputedStyle(e);return {style:s.outlineStyle,width:parseFloat(s.outlineWidth),color:s.outlineColor};});
     assert.ok(ring.style==='solid'&&ring.width>=1.8,JSON.stringify({width,ring}));
     contrasts.focus.push(await supportLinkContrast(link,decoder,'focus'));
    }
    if(width>=900){for(const link of linkNames){
     await p.evaluate(()=>document.activeElement.blur());
     await link.hover();
     assert.ok(await link.evaluate(e=>e.matches(':hover')));
     contrasts.hover.push(await supportLinkContrast(link,decoder,'hover'));
    }}
   }finally{await decoder.close();}
   if(width===568||width===1440){
    // Wait for any colour transition from the measurement mask to finish.
    await p.waitForFunction(el=>getComputedStyle(el).color==='rgb(227, 251, 255)',await mail(help).elementHandle());
    await p.screenshot({path:out+'/readable-support-'+width+'.png'});
   }
   current={};await p.reload();
   await p.locator('.guest-auth-support').getByText('Не удаётся войти?',{exact:true}).click();
   await p.getByText('Контакты поддержки пока не опубликованы.',{exact:true}).waitFor();
   assert.equal(await retry.count(),0);
   console.log(JSON.stringify({width,height,footerValid:true,footerInvalid:true,invalidState:true,partial:true,keyboardRetry:true,unpublished:true,contrasts}));
  }finally{await c.close();}
 }
}finally{await browser.close();}
