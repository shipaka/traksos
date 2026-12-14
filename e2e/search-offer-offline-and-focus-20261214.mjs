import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const origin='http://sos-focus-fixture.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist'),pub=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const id='6328302d-e7a1-4d85-8fa0-0aaac2c92a04';
const order={id,number:6093,status:'searching',you:'client',service:'electric',isSos:true,createdAt:new Date().toISOString(),brand:'Scania',address:'Учебный адрес',lat:null,lng:null,search:{candidates:3},limits:{floor:300000,usual:450000,ceil:600000}};
const offer=(id,name,price)=>({id,name,price,eta_minutes:22,diffPct:0,status:'active',hour_price:180000});
const a=offer('a','Учебный Альфа',390000),b=offer('b','Учебный Бета',420000),c=offer('c','Учебный Гамма',480000);
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp'};
try{
 for(const [w,h,surface,motion] of [[1440,900,'pc','no-preference'],[390,844,'mobile','reduce'],[320,568,'mobile','no-preference'],[568,320,'mobile','reduce'],[980,780,'mobile-desktop','reduce']]){
  const isMobile=surface!=='pc';
  const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile,hasTouch:isMobile,userAgent:surface==='mobile'?devices['Pixel 7'].userAgent:undefined,locale:'ru-RU',serviceWorkers:'block',reducedMotion:motion});
  const p=await ctx.newPage();p.setDefaultTimeout(7500);
  let rows=[],ws,reads=0,orderReads=0,broken=false;
  const writes=[],errors=[],codes=[];
  p.on('pageerror',e=>errors.push(e.message));
  await ctx.addInitScript(()=>{localStorage.setItem('traksos.token','qa-only');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');});
  await ctx.routeWebSocket('**/ws?*',s=>{ws=s;});
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),path=u.pathname;
   if(u.origin!==origin)return r.abort();
   if(path==='/api/auth/realtime-ticket'&&q.method()==='POST')return r.fulfill({json:{ticket:'qa-only'}});
   if(q.method()!=='GET'){writes.push(path);return r.abort();}
   if(!path.startsWith('/api/')){
    for(const dir of [root,pub]){
     const file=resolve(dir,path==='/'?'index.html':'.'+path);
     if(!file.startsWith(dir+'/'))continue;
     try {return await r.fulfill({path:file,contentType:mime[extname(file)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   }
   if(path==='/api/me')return r.fulfill({json:{id:'qa-customer',roles:['client'],name:'Учебный клиент'}});
   if(path==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:'962b951b67f800da842101ce48899983854a50d6'}});
   if(path==='/api/orders/'+id){orderReads++;return r.fulfill({json:order});}
   if(path==='/api/orders/'+id+'/offers'){
    reads++;codes.push(broken?503:200);
    return broken?r.fulfill({status:503,json:{error:'Временный сбой'}}):r.fulfill({json:{offers:rows,autoPick:false}});
   }
   return r.fulfill({json:[]});
  });
  const inject=()=>ws.send(JSON.stringify({type:'order',orderId:id,status:'searching',offers:true}));
  const card=name=>p.locator('.offer').filter({hasText:name});
  const button=name=>card(name).getByRole('button',{name:'Посмотреть условия'});
  const dialog=p.getByRole('dialog',{name:'Условия отклика'});
  const confirm=dialog.getByRole('button',{name:'Подтвердить выбор'});
  const focus=()=>p.evaluate(()=>[document.activeElement?.tagName,document.activeElement?.className,String(document.activeElement?.textContent??'').trim().slice(0,40)]);
  try{
   const shot=async(name)=>{if(process.env.QA_SHOTS&&(w===390||w===1440))await card(name).screenshot({path:process.env.QA_SHOTS+'/'+w+'-'+name.split(' ').at(-1)+'.jpg',type:'jpeg',quality:40});};
   await p.goto(origin+'/#/order/'+id);
   await p.waitForFunction(()=>!!document.querySelector('.search-title'));
   for(let tries=0;!ws&&tries<50;tries++)await p.waitForTimeout(100);
   assert.ok(ws,'fixture WebSocket attached');
   rows=[a];inject();await button(a.name).waitFor();
   rows=[a,b,c];inject();await button(c.name).waitFor();
   assert.equal(await p.locator('.offer').count(),3);
   assert.equal(await card(a.name).locator('.offer-price').textContent().then(x=>x.replace(/\s/g,'')), '3900₽');
   const landscape=await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
   await button(a.name).focus();
   assert.equal((await focus())[0],'BUTTON');
   await shot(a.name);
   const beforeOrderRefresh=orderReads;
   rows=[b,c];inject();await button(a.name).waitFor({state:'detached'});
   assert.equal(orderReads,beforeOrderRefresh,'offer-only updates keep the existing authorized order surface');
   const afterRemoval=await focus();
   await p.getByText('Один из мастеров больше недоступен. Поиск продолжается.',{exact:true}).waitFor();
   assert.match(afterRemoval[1],/search-title/,'focus moves only from the removed active card');
   await shot(b.name);
   await button(b.name).click();await dialog.waitFor();
   assert.ok(await confirm.isEnabled());
   // Browser's actual offline event; network responses stay sandboxed.
   await ctx.setOffline(true);
   assert.equal(await p.evaluate(()=>navigator.onLine),false);
   await p.waitForTimeout(300);
   await dialog.getByText('Нет связи. Подтвердить выбор можно после проверки отклика.',{exact:true}).waitFor();
   assert.ok(await confirm.isDisabled(),'offline must block selection');
   await confirm.evaluate(button=>button.click());
   assert.deepEqual(writes,[],'no selection write offline');
   broken=true;await ctx.setOffline(false);
   await p.getByText('Не удалось получить свежие отклики.',{exact:false}).first().waitFor();
   assert.equal(await p.locator('.offer').count(),0);
   const dialogSurvived=await dialog.isVisible();
   if(!dialogSurvived)assert.match((await focus())[1],/search-title/,'reconnect read returns focus to the search');
   broken=false;rows=[c];
   if(dialogSurvived){
    await dialog.getByRole('button',{name:'Обновить отклик'}).click();
    await dialog.getByText('Этот отклик больше недоступен. Вернитесь к списку.').waitFor();
    assert.ok(await confirm.isDisabled());
    await dialog.getByRole('button',{name:'Назад к откликам'}).click();
   } else {
    inject(); // A subsequent server availability event supplies the fresh list.
   }
   await button(c.name).waitFor();
   assert.equal(await p.locator('.offer').count(),1);
   await shot(c.name);
   const parentRefresh=p.waitForResponse(response=>new URL(response.url()).pathname==='/api/orders/'+id&&response.status()===200);
   ws.send(JSON.stringify({type:'payment',orderId:id}));
   await parentRefresh;
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log(JSON.stringify({w,h,surface,motion,reads,codes,landscape,afterRemoval,dialogSurvived,returnFocus:(await focus()).slice(0,2)}));
  }catch(e){console.log('FAILSTATE',w,reads,codes,await dialog.count(),await p.locator('main').innerText().then(x=>x.slice(0,2000)));throw e;}finally{await ctx.close();}
 }
}finally{await browser.close();}
