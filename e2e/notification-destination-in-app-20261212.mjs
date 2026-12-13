import {chromium,devices} from 'playwright';
import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
const base='http://notification-destination.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp',
 '.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]])for(const role of ['moderator','admin','owner']){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);
 const owner=role==='owner', id='qa-notice-target', reads=[],writes=[],errors=[];
 const word=owner?'Учебная цена ЭБУ':'Учебное дело';
 let release,postSettled=false;const pending=new Promise(r=>release=r);
 const dest=owner?'/api/ecu/handoffs/'+id:'/api/mod/cases/'+id;
 try{
 p.on('pageerror',e=>errors.push(e.message));
 await c.addInitScript(({origin,mode})=>{if(location.origin!==origin)return;
   localStorage.setItem('traksos.token','qa-notifications');localStorage.setItem('traksos.mode',mode);
   localStorage.setItem('traksos.cookie','1');
 },{origin:base,mode:owner?'client':role});
 await c.routeWebSocket('**/ws?*',()=>{});
 await c.route('**/*',async r=>{
  const q=r.request(),url=new URL(q.url()),a=url.pathname;if(url.origin!==base)return r.abort();
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
  if(q.method()!=='GET'){
   writes.push(a);
   if(q.method()==='POST'&&a==='/api/me/notifications/800/read'){
    await pending;postSettled=true;return r.fulfill({json:{ok:true}});
   }
   return r.abort();
  }
  if(!a.startsWith('/api/')){
    const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:'Not found'});}
  }
  const ok=json=>r.fulfill({json});
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
  if(a==='/api/me')return ok({id:'qa-'+role,roles:owner?['client','owner']:[role],name:'Учебный пользователь'});
  if(a==='/api/me/notifications')return ok({unread:1,items:[{id:800,title:word,body:'Учебная запись',
      kind:owner?'ecu_handoff':'normal',created_at:'2026-12-01T10:00:00Z',read_at:null,
      data:owner?{handoffId:id}:{caseId:id,orderId:'road-qa'}}]});
  if(a===dest){
   reads.push(a);
   if(owner)return ok({id,number:701,sourceNumber:49,state:'pending',summary:'Учебная диагностика',
    disclaimer:'Не оплата',actor:'owner',quotes:[{id:'quote',version:1,diagnosis_price:120000,explanation:'Учебное предложение',
      performer_name:'Учебный специалист'}],vehicle:{brand:'Scania',model:'R450',year:2021}});
   return ok({id,number:709,kind:'dispute',kindName:'Разбор',title:word,status:'open',priority:2,createdAt:'2026-12-01T10:00:00Z',
     order:{id:'road-qa',number:49,service:'electric',call_out_amount:0,work_amount:0},chat:[],log:[],decisions:{resolve:'Решение'}});
  }
  return ok(/notifications|legal|offers|vehicles|incoming|summaries/.test(a)?[]:{});
 });
 await p.goto(base+'/#/notifications');
 const notice=p.getByRole('button',{name:new RegExp(word)});
 await notice.waitFor();await notice.press('Enter');
 await p.getByRole('heading',{name:owner?/Передача ЭБУ №701/:/Разбор №709/}).waitFor();
 assert.equal(new URL(p.url()).hash,owner?'#/ecu-handoff/'+id:'#/admin/case/'+id);
 assert.deepEqual(reads,[dest]);
 assert.deepEqual(writes,['/api/me/notifications/800/read']);
 assert.equal(postSettled,false,'destination must open while the read acknowledgement is held');
 if(!owner)assert.equal(await p.getByRole('link',{name:/№49/}).getAttribute('href'),'#/order/road-qa');
 else assert.ok(await p.getByText('Учебное предложение · версия 1',{exact:true}).isVisible());
 release();assert.deepEqual(errors,[]);
 console.log('PASS actual notification destination',role,width,height);
 }catch(e){console.error(role,width,reads,writes,errors,await p.locator('body').innerText());throw e;}
 finally{release();await c.close();}
}}finally{await b.close();}
