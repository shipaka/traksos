import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const base='http://127.0.0.1:18668';
const id='50d604cb-62a8-4528-9d8c-19253f5c564e',shopOrderId='50d604cb-62a8-4528-9d8c-19253f5c564f',other='50d604cb-62a8-4528-9d8c-19253f5c5650';
const endpoint='/api/courier/jobs/'+id;
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const roots=[process.env.TRAKSOS_WEB_DIST??'web/dist','web/public'].map(x=>resolve(x));
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const until=async cb=>{for(let i=0;i<120&&!cb();i++)await new Promise(r=>setTimeout(r,36));if(!cb())throw Error('Missing fixture transition');};
const cases=[];
async function run(width,height){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const writes=[],errors=[],sockets=[];
 let reads=0,queueChanged=false,mode='initial',status='arrived';
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.token','synthetic-only');localStorage.setItem('traksos.mode','courier');localStorage.setItem('traksos.cookie','1');});
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),p=u.pathname;
   if(u.origin!==base)return r.abort();
   if(p==='/api/auth/realtime-ticket'&&q.method()==='POST')return r.fulfill({json:{ticket:'fixture-only'}});
   if(q.method()!=='GET'){writes.push(p);return r.abort();}
   if(p==='/api/me')return r.fulfill({json:{id:'fixture-courier',name:'Учебный курьер',roles:['courier']}});
   if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:process.env.TRAKSOS_BUILD_REV??'unknown'}});
   if(p==='/api/courier/presence')return r.fulfill({json:{online:true}});
   if(p==='/api/courier/jobs/page'){
    const view=u.searchParams.get('view'),page=Number(u.searchParams.get('page'));
    const items=queueChanged?[{id,shopOrderId,orderNumber:5509,status:'arrived',deliveryAddress:'Учебный адрес',items:[],codeAttemptsRemaining:5}]:[];
    return r.fulfill({json:{view,page,pageSize:30,total:items.length,totalUnits:0,items}});
   }
   if(p===endpoint){
    reads++;
    if(mode==='failure')return r.fulfill({status:503,json:{error:'Учебный 503 при чтении этой доставки'}});
    return r.fulfill({json:{id,shopOrderId,orderNumber:5509,status,deliveryAddress:'Учебный адрес, дом 1',codeAttemptsRemaining:5,
      receivedAt:status==='received'?'2026-12-11T22:30:00Z':undefined,
      items:[{productId:'example-item',name:'Учебный фильтр',article:status==='received'?'КОМПЛЕКТ'.repeat(19)+'КОНЕЦ':'AB-1234',qty:1}]}});
   }
   if(p.startsWith('/api/'))return r.fulfill({json:[]});
   for(const root of roots){const path=resolve(root,p==='/'?'index.html':'.'+p);if(!path.startsWith(root+'/'))continue;
    try{await fs.access(path);return r.fulfill({path,contentType:mime[extname(path)]});}catch{}}
   return r.fulfill({status:404,body:''});
  });
  const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
  const main=p.locator('main.courier-detail'),title=main.getByRole('heading',{name:'Доставка №5509'}),code=main.getByRole('textbox',{name:'Шестизначный код вручения'});
  const verify=main.getByRole('button',{name:'Проверить код вручения',exact:true}),retry=main.getByRole('button',{name:'Повторить загрузку',exact:true});
  const event=(id)=>sockets.at(-1).send(JSON.stringify({type:'shop',shopOrderId:id}));
  await p.goto(base+'/#/courier/jobs',{waitUntil:'domcontentloaded'});
  await p.getByText('В этом разделе доставок не найдено.',{exact:true}).waitFor();
  await until(()=>sockets.length>0);
  queueChanged=true;
  await event(shopOrderId);
  await p.getByText('Доставка №5509',{exact:true}).waitFor();
  await p.getByRole('link',{name:/Открыть доставку/}).click();
  await title.waitFor();
  assert.ok(await verify.isDisabled());
  await code.fill('123456');await code.focus();
  assert.ok(await verify.isEnabled());
  const before=reads;
  mode='failure';
  await event(other);await event(id);
  await p.waitForTimeout(360);
  assert.equal(reads,before,'neither an unrelated order nor the delivery ID identifies this shop order');
  assert.ok(await verify.isEnabled());
  assert.equal(await code.inputValue(),'123456');
  assert.equal(await code.evaluate(e=>document.activeElement===e),true);
  assert.equal(await main.getByText(/актуальность доставки не подтверждена/).count(),0);
  if(process.env.QA_SHOTS&&(width===390||width===1440))
    await p.screenshot({path:resolve(process.env.QA_SHOTS,width+'-other.png')});

  await event(shopOrderId);await retry.waitFor();
  assert.equal(reads,before+1);
  assert.equal(await verify.count(),0,'own 503 must lock writes and hide the stale detail');
  mode='normal';
  await retry.press('Enter');await title.waitFor();
  assert.equal(reads,before+2);
  assert.equal(await code.inputValue(),'123456');
  assert.ok(await verify.isEnabled());

  await event(undefined);await until(()=>reads===before+3);
  await p.waitForFunction(()=>![...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Проверить код вручения')?.disabled);
  assert.equal(await code.inputValue(),'123456');

  status='code_verified';await event(shopOrderId);
  await main.getByText('Курьер не может завершить заказ самостоятельно.',{exact:false}).waitFor();
  assert.equal(reads,before+4);
  assert.equal(await main.getByText('Вручение подтверждено покупателем',{exact:true}).count(),0);
  const old=sockets.length;
  status='received';await sockets.at(-1).close({code:1001,reason:'normal fixture reconnect'});
  await until(()=>sockets.length>old);
  await main.getByText('Вручение подтверждено покупателем',{exact:true}).waitFor();
  assert.equal(reads,before+5);
  assert.equal(await verify.count(),0);
  assert.match(await main.getByText(/Получено:/).textContent(),/12\.12\.2026, 01:30 МСК/);
  const textBox=main.getByText(/Артикул: КОМПЛЕКТ/);
  const bounds=await textBox.evaluate(el=>{
    const tail=el.firstChild,r=document.createRange(),idx=tail.textContent.indexOf('КОНЕЦ');r.setStart(tail,idx);r.setEnd(tail,idx+5);
    return {rootOverflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,boxRight:el.closest('.courier-trip').getBoundingClientRect().right,suffixRight:r.getBoundingClientRect().right};
  });
  assert.ok(bounds.rootOverflow<=1&&bounds.suffixRight<=bounds.boxRight+1);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  cases.push({width,height,passed:true});
 }catch(e){cases.push({width,height,error:String(e),writes,errors});}
 finally{await c.close();}
}
try{for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]])await run(w,h);}
finally{await b.close()}
console.log(JSON.stringify(cases,null,2));
assert.equal(cases.filter(x=>x.passed).length,4);
