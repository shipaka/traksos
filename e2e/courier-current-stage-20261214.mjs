import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://header-menu-test.invalid';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const shots=process.env.QA_SHOTS;
if(shots)await fs.mkdir(shots,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const roles={
 owner:['client','client'],driver:['driver','client'],master:['master','performer'],tow:['tow','performer'],
 service:['service','service'],insurer:['insurer','insurer'],inspection:['inspection_operator','inspection'],
 courier:['courier','courier'],moderator:['moderator','moderator'],admin:['admin','admin'],
};
async function run(role,width,height){
 const touch=width<900,[roleKey,mode]=roles[role];
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(touch?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 let stage="assigned";const writes=[],errors=[],id='11111111-2222-4333-8444-000000000001';
 const metrics={role,width,height,writes,errors};
 try{
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.text().includes('Section failed to render'))errors.push(m.text());});
  await ctx.addInitScript(m=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',m);localStorage.setItem('traksos.token','fixture-account-menu');},mode);
  await ctx.routeWebSocket('**/ws?*',()=>{});
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
   if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
   if(q.method()!=='GET'){writes.push(q.method()+' '+a);return r.abort();}
   if(a==='/api/support/topics')return ok(['Проблема с доставкой']);
   if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
   if(a==='/api/me')return ok({id,name:'Учебный пользователь',phone:'+79000000011',roles:[roleKey],owner_id:role==='driver'?'test-owner':null,
    ...(role==='master'||role==='tow'?{performer:{kind:role,availability:'offline'}}:{})});
   if(a==='/api/notifications/unread-count')return ok({count:0});
   if(a.startsWith("/api/services/"))return ok({name:"Учебная СТО",address:"Учебный адрес",closedToday:true,staff:{electric:"own"}});
   if(a==="/api/courier/jobs/"+id)return ok({id,shopOrderId:id,orderNumber:48,status:stage,items:[{productId:"training",name:"Учебная посылка",qty:1}],deliveryAddress:"Учебный адрес",codeVerified:false,receivedAt:null,updatedAt:"2026-12-13T21:40:00Z",codeAttemptsRemaining:3});
   if(a==="/api/vehicles")return ok([{id,brand:"КамАЗ",model:"54901",plate:"Учебный №10"}]);
   if(a==="/api/me/mini-trailers")return ok({items:[]});
   if(a.startsWith("/api/orders/"))return r.fulfill({status:503,json:{error:"unavailable",message:"Учебный сбой"}});
   if(a.startsWith('/api/'))return ok([]);
   const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
   return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
  });
  const pane=page.getByRole('main',{name:'Карточка курьерской доставки',exact:true});
  const track=page.getByRole('list',{name:'Этапы доставки'});
  const stages=[['assigned','Назначен'],['picked_up','Забрал'],['en_route','В пути'],['arrived','На месте'],['code_verified','Код проверен'],['received','Вручено'],['cancelled','Отменено']];
  for(const [key,label] of stages){
    stage=key;
    await page.goto(base+'/#/courier/jobs/'+id);
    const freshRead=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/api/courier/jobs/'+id&&r.ok());
    await page.reload();
    assert.equal((await (await freshRead).json()).status,key,'fresh fixture read must match the requested stage');
    await pane.getByRole('heading',{name:'Доставка №48',exact:true}).waitFor();
    const current=track.locator('[aria-current=step]');
    await current.getByText(label,{exact:true}).waitFor();
    assert.equal(await current.count(),1);
    const pickupIssue=pane.getByText('Не удалось забрать отправление',{exact:true});
    // Rendering the current stage can precede completion of the fresh-read UI guard.
    // Wait for the real action to appear; never substitute a fixed sleep or skip the assertion.
    if(key==='assigned')await pickupIssue.waitFor({state:'visible'});
    assert.equal(await pickupIssue.count(),key==='assigned'?1:0);
    assert.equal((await current.locator('small').innerText()).trim(),label);
    const rows=track.locator(':scope > li');
    assert.equal(await rows.count(),key==='cancelled'?1:6);
    assert.equal(await rows.filter({has:page.locator('small').filter({hasText:/^Назначен$/})}).count(),key==='cancelled'?0:1);
    assert.equal(await rows.locator('.passed').count(),0);
    const idx=stages.findIndex(x=>x[0]===key);
    assert.equal(await track.locator('li.passed').count(),key==='cancelled'?0:idx);
    const fits=await track.evaluate(el=>Array.from(el.querySelectorAll('li')).every(li=>{
      const label=li.querySelector('small'),dots=li.firstElementChild;
      return label.scrollWidth<=label.clientWidth+1&&label.getBoundingClientRect().width<=li.getBoundingClientRect().width+1
        &&getComputedStyle(label).fontSize==='11px'&&dots.getBoundingClientRect().width<=li.getBoundingClientRect().width;
    })&&document.documentElement.scrollWidth<=innerWidth+1);
    assert.ok(fits,'track fits width '+width+' '+key);
    if(process.env.QA_SHOTS&&key==='assigned'){
     await track.scrollIntoViewIfNeeded();
     await page.screenshot({path:process.env.QA_SHOTS+'/'+width+'-assigned.png'});
    }
  }
  stage='assigned';
  const restoredRead=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/api/courier/jobs/'+id&&r.ok());
  await page.reload();
  assert.equal((await (await restoredRead).json()).status,'assigned','fresh fixture read must restore the assigned stage');
  await pane.getByRole('heading',{name:'Доставка №48',exact:true}).waitFor();
  await track.locator('[aria-current=step]').getByText('Назначен',{exact:true}).waitFor();
  await pane.getByText('Не удалось забрать отправление',{exact:true}).click();
  await pane.getByRole('link',{name:'Товара нет на складе',exact:true}).click();
  const description=page.getByRole('textbox',{name:'Описание проблемы'});
  await page.getByText('Обращение по доставке №48',{exact:true}).waitFor();
  const value=await description.inputValue();
  assert.equal(value,'Не удалось забрать отправление: товара нет на складе.');
  await description.fill(value+' Уточните повторный забор.');
  assert.deepEqual(writes,[],'opening a pickup issue and editing the draft do not write');
  await page.getByRole('link',{name:'← Вернуться к доставке',exact:true}).click();
  await pane.getByRole('heading',{name:'Доставка №48',exact:true}).waitFor();
  stage='picked_up';
  await page.goto(base+'/#/support/new?delivery='+id+'&pickupIssue=missing');
  await page.getByText('Этап доставки изменился.',{exact:false}).waitFor();
  assert.ok(await description.isDisabled());
  assert.equal(await description.inputValue(),'');
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log(width,height,'all seven delivery states: readable single current stage, no writes');
 }catch(e){console.error(String(e),(await page.locator('body').innerText()).slice(0,2000));throw e;}
 finally{await ctx.close();}
}
try{for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]])await run('courier',w,h);}finally{await browser.close();}
