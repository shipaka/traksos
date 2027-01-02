import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://performer-nav-qa.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const dims=[[320,568],[390,844],[568,320],[1440,900]];
const orderPath='/api/performer/orders/page';
const url=(suffix)=>'90000000-0000-4000-8000-0000000000'+suffix;
const IDs={active:url('01'),history:url('02'),page2:url('03'),query:url('04')};
const day='2026-12-13';
const carRows=[
 ['11','working','electric','solved'],['12','cancelled','electric','solved'],
 ['13','completed','electric','solved'],['14','completed','diag','cause_found'],['15','completed','air','not_found'],
 ['16','completed','electric',null],['17','completed','consult','consult'],['18','completed','tow','solved'],
 ['19','completed','electric','unknown'],
].map(([key,status,service,result])=>({id:url(key),number:81000+Number(key),status,service,result,vehicle_id:url('31'),v_brand:'DAF',v_model:'XF',v_year:2020,client_name:'Учебный клиент',created_at:day+'T04:30:01Z'}));
async function run(role,[width,height]){
 const performer=role!=='client';const mobile=width<900;
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(mobile?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);const sockets=[],reads=[],writes=[],errors=[];
 let revision=0;
 p.on('pageerror',e=>errors.push(String(e)));
 try{
  await c.addInitScript(role=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',role==='client'?'client':'performer');localStorage.setItem('traksos.token','qa-work-history');},role);
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),path=u.pathname;
   if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
   if(q.method()==='POST'&&path==='/api/auth/realtime-ticket')return ok({ticket:'qa-only'});
   if(q.method()!=='GET'){writes.push(path);return r.abort();}
   if(path==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
   if(path==='/api/me')return ok({id:'qa-'+role,name:'Учебный участник',roles:[role],...(performer?{performer:{kind:role,id:'qa-performer',active:true}}:{})});
   if(path.endsWith('/calendar'))return ok({timezone:'Europe/Moscow',from:u.searchParams.get('from'),to:u.searchParams.get('to'),truncated:false,items:[{
     id:'planned-reservation',order_id:url('05'),number:80105,kind:'roadside',service:'electric',day,brand:'DAF',model:'XF',confirmation:'confirmed',
     starts_at:day+(performer?'T07:30:00Z':'T08:00:00Z'),ends_at:day+(performer?'T10:20:00Z':'T10:00:00Z'),
     work_starts_at:day+'T08:00:00Z',work_ends_at:day+'T10:00:00Z',
   }]});
   if(path===orderPath){
    const view=u.searchParams.get('view'),n=Number(u.searchParams.get('page')),search=u.searchParams.get('q');
    reads.push({view,n,search});
    const id=view==='active'?IDs.active:search?IDs.query:n===2?IDs.page2:IDs.history;
    return ok({items:[{id,number:search?Number(search):view==='active'?80100+revision:80100+n,status:view==='active'?'accepted':'completed',
       service:'electric',created_at:'2026-12-13T04:30:01Z',address:'Учебный адрес'}],page:n,pageSize:30,hasNext:view==='history'&&n===1&&!search});
   }
   if(path==='/api/orders'&&u.searchParams.get('as')==='performer')return ok(carRows);
   if(path.startsWith('/api/'))return ok([]);
   const f=resolve(root,path==='/'?'index.html':'.'+path);
   if(!f.startsWith(root+'/'))return r.abort();
   try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{return r.fulfill({status:404});}
  });
  const calendar=performer?'#/work/jobs/calendar/':'#/orders/calendar/';
  await p.goto(base+'/'+calendar+day);
  const tabs=p.getByRole('tablist',{name:'Разделы заявок'}),cal=tabs.getByRole('tab',{name:'Календарь'});
  const other=tabs.getByRole('tab',{name:performer?'История':'Сейчас'});
  const appointment=p.getByRole('link',{name:/80105/});
  await appointment.getByText(/Согласованное окно работ.*11:00.*13:00/).waitFor();
  assert.equal(await appointment.getAttribute('href'),'#/order/'+url('05'));
  if(performer)await appointment.getByText(/Резерв:.*10:30.*13:20/).waitFor();
  else assert.equal(await appointment.getByText(/Резерв|10:30|13:20/).count(),0);
  await cal.waitFor();assert.equal(await tabs.locator('[tabindex="0"]').count(),1);
  assert.equal(await cal.getAttribute('tabindex'),'0');assert.equal(await other.getAttribute('tabindex'),'-1');
  await cal.press('ArrowLeft');assert.equal(await other.evaluate(e=>document.activeElement===e),true);
  assert.equal(await cal.getAttribute('aria-selected'),'true');assert.equal(await cal.getAttribute('tabindex'),'-1');
  await p.keyboard.press('End');assert.equal(await cal.evaluate(e=>document.activeElement===e),true);
  await p.keyboard.press('Home');assert.equal(await other.evaluate(e=>document.activeElement===e),true);
  await p.keyboard.press('Tab');
  assert.equal(await p.getByRole('button',{name:'День',exact:true}).evaluate(e=>document.activeElement===e),true);
  assert.equal(await cal.getAttribute('tabindex'),'0');assert.equal(await other.getAttribute('tabindex'),'-1');
  await p.keyboard.press('Shift+Tab');assert.equal(await cal.evaluate(e=>document.activeElement===e),true);
  if(performer){
   await p.goto(base+'/#/work/jobs');
   const section=p.getByRole('region',{name:'Заявки исполнителя'});
   const active=section.getByRole('link',{name:/80100/});
   await active.waitFor();
   const socket=sockets.at(-1),start=reads.length;
   revision=1;
   await socket.close({code:1012,reason:'Изолированный перезапуск'});
   await section.getByRole('link',{name:/80101/}).waitFor();assert.notEqual(sockets.at(-1),socket);
   assert.equal(reads.length,start+1);
   const hist=section.getByRole('button',{name:'История',exact:true}),next=section.getByRole('button',{name:'Далее',exact:true});
   const input=section.getByPlaceholder('Номер заявки');
   const row=id=>section.locator('a[href="#/order/'+id+'"]');
   const exactBack=async (id,view,n,search)=>{
    await row(id).press('Enter');await p.waitForURL(u=>u.hash==='#/order/'+id);
    await p.evaluate(()=>history.back());await p.waitForURL(u=>u.hash==='#/work/jobs');
    await row(id).waitFor();
    assert.deepEqual(reads.at(-1),{view,n,search});
    assert.equal(await hist.getAttribute('aria-pressed'),'true');
    assert.equal(await input.inputValue(),search);
    assert.equal(await row(id).evaluate(e=>document.activeElement===e),true);
   };
   await hist.press('Enter');await row(IDs.history).waitFor();
   await next.press('Enter');await row(IDs.page2).waitFor();
   await exactBack(IDs.page2,'history',2,'');
   await input.fill('9075');await section.getByRole('button',{name:'Найти',exact:true}).press('Enter');
   await row(IDs.query).waitFor();await exactBack(IDs.query,'history',1,'9075');
   const historySocket=sockets.at(-1),historyReads=reads.length;
   await historySocket.close({code:1012,reason:'Изолированный перезапуск истории'});
   for(let i=0;i<100&&reads.length===historyReads;i++)await p.waitForTimeout(25);
   assert.equal(reads.length,historyReads+1);assert.deepEqual(reads.at(-1),{view:'history',n:1,search:'9075'});
   const applied=section.getByRole('status').filter({hasText:'Применённый поиск:'});
   await applied.getByText('Применённый поиск: №9075',{exact:true}).waitFor();
   const beforeDraft=reads.length;
   await input.fill('9076');
   await applied.getByText('Поиск изменён. Нажмите «Найти», чтобы обновить список.').waitFor();
   await applied.getByText('Применённый поиск: №9075',{exact:true}).waitFor();
   assert.match(await row(IDs.query).innerText(),/№9075/);
   assert.equal(reads.length,beforeDraft,'editing the draft does not submit a request');
   await section.getByRole('button',{name:'Найти',exact:true}).press('Enter');
   await row(IDs.query).getByText(/№9076/).waitFor();
   await applied.getByText('Применённый поиск: №9076',{exact:true}).waitFor();
   assert.equal(await applied.getByText(/Поиск изменён/).count(),0);
   assert.deepEqual(reads.at(-1),{view:'history',n:1,search:'9076'});
   await section.getByRole('button',{name:'Сбросить',exact:true}).press('Enter');
   await row(IDs.history).waitFor();
   await applied.getByText('Применённый поиск: все номера',{exact:true}).waitFor();
   assert.equal(await applied.getByText(/Поиск изменён/).count(),0);
   assert.deepEqual(reads.at(-1),{view:'history',n:1,search:''});
   await p.getByRole('button',{name:'По машинам',exact:true}).click();
   const summary=p.getByRole('button',{name:/DAF XF 2020/});
   await summary.getByText('Заявок: 9',{exact:true}).waitFor();
   await summary.click();
   const car=p.locator('.card').filter({has:summary});
   const carRow=(key)=>car.locator('li').filter({has:p.locator('a[href="#/order/'+url(key)+'"]')});
   for(const [key,outcome] of [['13','Решено'],['14','Причина найдена, на месте не исправить'],['15','Причина не найдена'],['16','не указан или не распознан'],['19','не указан или не распознан']]){
     await carRow(key).getByText('Исход со слов исполнителя: '+outcome,{exact:true}).waitFor();
     await carRow(key).getByText(/Заявка завершена/).waitFor();
   }
   for(const key of ['11','12','17','18']){
     await carRow(key).waitFor();assert.equal(await carRow(key).getByText(/Исход со слов исполнителя/).count(),0);
   }
   await carRow('11').getByText(/Работает/).waitFor();
   await carRow('12').getByText(/Отменена/).waitFor();
   await carRow('17').getByText(/Заявка завершена/).waitFor();
   await carRow('18').getByText(/Заявка завершена/).waitFor();
   await p.getByText(/Количество заявок не равно числу успешных ремонтов/).waitFor();
   console.log('PASS car summary counts requests and separates reported roadside outcomes',role,width,height);
  }
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS calendar roving, performer Back and actual reconnect',role,width,height);
 }catch(e){console.error(JSON.stringify({role,width,error:String(e),url:p.url(),reads,body:(await p.locator('body').innerText()).slice(0,1100)}));throw e;}
 finally{await c.close();}
}
try{for(const viewport of dims)await Promise.all(['client','master','tow'].map(role=>run(role,viewport)));}
finally{await browser.close();}
