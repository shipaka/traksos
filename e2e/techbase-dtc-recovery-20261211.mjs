import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,devices} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL, out=process.env.QA_CAPTURE_DIR??process.env.QA_LOG??'e2e/shots/techbase-dtc-recovery';
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
await mkdir(out,{recursive:true});
const auth=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket('owner',process.env.SANDBOX_SHARED_SECRET)})});
const {token}=await auth.json();if(!token)throw Error('fixture authentication');
const headers={authorization:'Bearer '+token,'content-type':'application/json'};
for(const kind of ['client','privacy']){
 const doc=await fetch(base+'/api/offers/current/'+kind,{headers}).then(r=>r.json());
 if(doc?.id)await fetch(base+'/api/offers/'+doc.id+'/accept',{method:'POST',headers,body:'{}'});
}
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
const luma=value=>value.match(/\d+/g).slice(0,3).map(v=>Number(v)/255)
 .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
async function readableSearch(button, width, state){
 const s=await button.evaluate(e=>{
  const c=getComputedStyle(e);
  return {background:c.backgroundColor,paint:c.backgroundImage,foreground:c.color,
   focus:e.matches(':focus-visible'),hover:e.matches(':hover'),disabled:e.disabled,
   ring:c.outlineStyle,ringWidth:parseFloat(c.outlineWidth),height:e.getBoundingClientRect().height};
 });
 assert.equal(s.paint,'none');assert.match(s.background,/^rgb\(/);assert.match(s.foreground,/^rgb\(/);
 const [lo,hi]=[luma(s.background),luma(s.foreground)].sort((a,b)=>a-b),ratio=(hi+.05)/(lo+.05);
 assert.ok(ratio>=4.5,JSON.stringify({width,state,ratio,s}));
 assert.ok(s.height>=44);
 if(state==='focus')assert.ok(s.focus&&s.ring!=='none'&&s.ringWidth>=2);
 if(state==='hover')assert.ok(s.hover);
 if(state==='disabled')assert.ok(s.disabled);
 else assert.equal(s.disabled,false);
 console.log('PASS TechBase search paint',width,state,ratio.toFixed(2));
}

for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(11000);
  await c.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');},token);
  await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  let held,release,variant='normal';const calls=[];
  await p.route('**/api/techbase/dtc?*',async r=>{
    const params=new URL(r.request().url()).searchParams;
    const page=Number(params.get('page')),group=params.get('group')||'';calls.push({page,group,code:params.get('code'),make:params.get('make'),model:params.get('model'),year:params.get('year')});
    if(page===2||group){await new Promise(resolve=>{release=resolve;held=true;});held=false;}
    if(group&&['temporary','denied'].includes(variant))return r.fulfill({status:variant==='denied'?403:503,json:{error:'fixture'}});
    if(page===2&&variant==='shrink')return r.fulfill({json:{records:[],page:2,total:1,unfilteredTotal:1,groups:[{id:'demo',make:'Scania',ecu:'Demo',system:'Двигатель',protocol:'J1939',count:1}],hasMore:false}});
    return r.fulfill({json:{records:[{id:'sample-'+page,revision:'qa',protocol:'J1939',make:'Scania',ecu:'Demo',code:'110:0',title_ru:'Учебный код '+page,title_en:'QA',applicability:[],source_url:'https://example.invalid/reference'}],page,total:2,unfilteredTotal:2,groups:[{id:'demo',make:'Scania',ecu:'Demo',system:'Двигатель',protocol:'J1939',count:2}],hasMore:page===1}});
  });

  try{
   await p.goto(base+'/#/techbase/driver');
   await p.getByRole('button',{name:'Коды',exact:true}).click();
   const region=p.getByRole('region',{name:'Коды неисправностей'});
   const format=region.getByLabel('Формат поиска кода');
   await format.selectOption('spn');
   const fitted=await format.evaluate(el=>{
     const style=getComputedStyle(el),ctx=document.createElement('canvas').getContext('2d');
     ctx.font=[style.fontWeight,style.fontSize,style.fontFamily].join(' ');
     const label=el.options[el.selectedIndex].text;
     return {label,width:ctx.measureText(label).width,
       space:el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-14};
   });
   assert.equal(fitted.label,'SPN:FMI — два поля');
   assert.ok(fitted.width<=fitted.space,'selected format must remain fully readable: '+JSON.stringify(fitted));
   console.log('PASS TechBase format label fits',width,height);
   const scope=region.getByRole('checkbox',{name:'Поиск по модели техники'});
   await scope.check();
   await region.getByLabel('Марка',{exact:true}).fill('Scania');
   await region.getByLabel('Модель',{exact:true}).fill('R450');
   await region.getByLabel('Год выпуска',{exact:true}).fill('2020');
   const modelOnly=region.getByRole('button',{name:'Показать коды модели'});
   await modelOnly.click();
   await region.getByText('Страница 1',{exact:true}).waitFor();
   assert.deepEqual(calls.map(x=>[x.code,x.make,x.model,x.year]),[[null,'Scania','R450','2020']]);
   const codeButton=region.getByRole('button',{name:'Найти расшифровку'});
   const spnInput=region.getByLabel('SPN',{exact:true}),fmiInput=region.getByLabel('FMI',{exact:true});
   await spnInput.pressSequentially('110');
   assert.ok(await codeButton.isEnabled(),'SPN on its own is a valid J1939 search');
   await fmiInput.pressSequentially('100');
   assert.ok(await codeButton.isDisabled());
   await readableSearch(codeButton,width,'disabled');
   assert.equal(await fmiInput.inputValue(),'100');
   assert.equal(await fmiInput.getAttribute('aria-invalid'),'true');
   await fmiInput.press('Enter');
   assert.equal(calls.length,1);
   assert.equal(await region.getByText('Страница 1',{exact:true}).count(),0);
   await region.getByText(/Запрос не отправлен/).waitFor();
   await p.screenshot({path:out+'/invalid-pair-'+width+'.png'});
   await spnInput.fill('5242879');
   assert.equal(await spnInput.inputValue(),'5242879');
   assert.equal(await spnInput.getAttribute('aria-invalid'),'true');
   await spnInput.press('Enter');
   assert.equal(calls.length,1);
   await fmiInput.fill('0');
   assert.ok(await codeButton.isDisabled());
   await scope.uncheck();
   calls.length=0;
   console.log('PASS model-only scope, raw SPN/FMI and no incorrect request',width,height);

   await region.getByLabel('SPN',{exact:true}).fill('110');
   await region.getByLabel('FMI',{exact:true}).fill('0');
   const hint=region.locator('#dtc-pair-hint');
   assert.match(await hint.innerText(),/^Точный код: 110:0/);
   assert.equal(await region.getByText('Ищем в ТехБазе…',{exact:true}).count(),0);
   assert.deepEqual(calls,[],'typing must not trigger a search');

   await codeButton.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
   await p.mouse.move(1,1);await p.waitForTimeout(190);
   await readableSearch(codeButton,width,'normal');
   if(width>=900){await codeButton.hover();await p.waitForTimeout(190);await readableSearch(codeButton,width,'hover');await p.mouse.move(1,1);}
   await p.keyboard.press('Tab');await codeButton.focus();await p.waitForTimeout(190);
   await readableSearch(codeButton,width,'focus');
   await p.screenshot({path:out+'/search-readable-'+width+'.jpg',type:'jpeg',quality:48});
   await codeButton.press('Enter');

   await region.getByText('Страница 1',{exact:true}).waitFor();
   assert.equal(await region.getByText('Ищем в ТехБазе…',{exact:true}).count(),0);
   assert.doesNotMatch(await hint.innerText(),/Ищем/);
   const more=region.getByRole('button',{name:'Далее'});
   const group=region.getByLabel('Система / электронный блок');
   const summary=region.getByRole('heading',{name:/Найдено:/});
   const waitHeld=async()=>{for(let i=0;i<100&&!held;i++)await p.waitForTimeout(20);assert.ok(held);};
   const focused=async l=>assert.equal(await l.evaluate(n=>document.activeElement===n),true);
   await more.focus();await more.press('Enter');await waitHeld();release();
   await region.getByText('Страница 2',{exact:true}).waitFor();await focused(summary);
   await p.screenshot({path:out+'/code-results-'+width+'.png'});
   await group.focus();await group.selectOption('demo');await waitHeld();await focused(group);release();
   await region.getByText('Страница 1',{exact:true}).waitFor();await focused(group);
   variant='temporary';
   await group.selectOption('');await region.getByText('Страница 1',{exact:true}).waitFor();
   await group.selectOption('demo');await waitHeld();release();
   await region.getByRole('alert').waitFor();await focused(group);
   assert.equal(await group.inputValue(),'demo');
   await group.selectOption('');await region.getByText('Страница 1',{exact:true}).waitFor();
   assert.equal(await group.inputValue(),'');
   variant='shrink';
   await more.focus();await more.press('Enter');await waitHeld();release();
   await region.getByText(/Эта страница больше недоступна/).waitFor();
   assert.equal(await region.getByText(/Опубликованных расшифровок/).count(),0);
   const first=region.getByRole('button',{name:'Вернуться на первую страницу'});
   await first.focus();await first.press('Enter');await region.getByText('Страница 1',{exact:true}).waitFor();await focused(summary);
   variant='normal';
   await more.focus();await more.press('Enter');await waitHeld();
   const spn=region.getByLabel('SPN',{exact:true});await spn.focus();release();
   await region.getByText('Страница 2',{exact:true}).waitFor();await focused(spn);
   variant='denied';
   await group.focus();await group.selectOption('demo');await waitHeld();release();
   await region.getByRole('alert').waitFor();assert.equal(await group.count(),0);
   await focused(region.getByRole('button',{name:'Повторить поиск'}));
   assert.ok(calls.every(x=>x.code==='110:0'));
   console.log(JSON.stringify({width,height,pageFocus:true,groupFocus:true,groupReset503:true,shrunkPage:true,noSteal:true,deniedClears:true,calls:calls.length}));

  }finally{if(held)release();await c.close();}
}
await browser.close();
