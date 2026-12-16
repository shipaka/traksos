import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const origin='http://mini-status-qa.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const id='11111111-2222-4333-8444-000000000022',base='/api/me/mini-shared-reports';
const item={id,order_id:'11111111-2222-4333-8444-000000000031',shared_at:'2026-12-13T10:00:00Z',summary:{observedAt:'2026-12-13T09:00:00Z',blockLabel:'Учебный блок',maker:'Учебный производитель',model:'Модель A',format:'SPN_FMI',outcome:'observed',details:['Учебное пояснение']}};
try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
 ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-mini-shared');});
  await c.routeWebSocket('**/ws?*',()=>{});
  let state='initial',deleted=0,release;
  const waitInitial=new Promise(r=>{release=r;});
  const unexpected=[];
  await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==origin)return r.abort();
    const ok=json=>r.fulfill({json});
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
    if(q.method()==='DELETE'&&a===base+'/'+id){deleted++;return r.fulfill({status:503,json:{error:'fixture',message:'Учебная потеря ответа'}});}
    if(q.method()!=='GET'){unexpected.push(q.method()+' '+a);return r.abort();}
    if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
    if(a==='/api/me')return ok({id:'mini-client-fixture',name:'Учебный владелец',roles:['client']});
    if(a==='/api/notifications/unread-count')return ok({count:0});
    if(a===base){
      if(state==='initial')await waitInitial;
      if(state==='fail')return r.fulfill({status:503,json:{error:'fixture',message:'Учебный отказ чтения'}});
      return ok({items:state==='empty'?[]:[item],next:null});
    }
    if(a==='/api/me/mini-subscription')return ok(null);
    if(a.startsWith('/api/me/mini-'))return ok({items:[],next:null});
    if(a.startsWith('/api/'))return ok([]);
    const p=resolve(root,a==='/'?'index.html':'.'+a);if(!p.startsWith(root+'/'))return r.abort();
    return r.fulfill({path:p,contentType:mime[extname(p)]}).catch(()=>r.fulfill({status:404}));
  });
  const p=await c.newPage();p.setDefaultTimeout(7500);const errors=[];p.on('pageerror',e=>errors.push(String(e)));
  await p.goto(origin+'/#/mini-diagnostic');
  const pane=p.getByRole('region',{name:'Диагностики от мастеров'});
  await pane.getByText('Обновляем полученные сводки…',{exact:true}).waitFor();
  state='hit';release();
  await pane.getByText(/Учебный блок/).click();
  state='fail';p.once('dialog',d=>d.accept());
  await pane.getByRole('button',{name:'Удалить полученную сводку'}).click();
  await pane.getByText(/Не удалось перечитать список. Повторите загрузку/).waitFor();
  assert.equal(await pane.getByText(/Список перечитан/).count(),0);
  const unlock=pane.getByRole('button',{name:'Снять блокировку после сверки'});
  assert.equal(await unlock.isDisabled(),true);
  assert.equal(await pane.getByText(/Последняя полученная копия/).count(),1);
  state='empty';
  await pane.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
  await pane.getByText(/Список перечитан. Отсутствие сводки/).waitFor();
  assert.equal(await unlock.isEnabled(),true);
  assert.equal(deleted,1);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log(width,height,'initial loading, uncertain receipt, failed GET, explicit successful retry');
 }finally{await c.close();}
}}finally{await browser.close();}
