import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';import {chromium,devices} from 'playwright';
const base='http://direct-call-fixture.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-direct-call';
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css'};
const sizes=[[1440,900],[390,844],[320,568],[568,320]];
try{
 for(const [width,height] of sizes){
  for(const scenario of ['accept','uncertain','gone','active','expire']){
   const context=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
   const page=await context.newPage();page.setDefaultTimeout(7500);
   const writes=[],errors=[],seq=[],id='11111111-2222-4333-8444-000000000022';
   const order={id,number:1919,status:'accepted',you:'performer',service:'electric',events:[],actions:[],estimate:{},performer:{id:'fixture-master'},client:null};
   const row={order_id:id,number:1919,service:'electric',brand:'Учебный грузовик',is_sos:true,ring_until:new Date(Date.now()+45000).toISOString(),estimate:{callOut:150000}};
   let sent=0,exact=0,reads=0,finishPost;
   const pendingPost=new Promise(resolve=>{finishPost=resolve;});
   try{
    if(scenario==='expire')await page.clock.install({time:new Date()});
    page.on('pageerror',e=>errors.push(String(e)));
    await context.addInitScript(()=>{localStorage.setItem('traksos.token','fixture');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');});
    await context.routeWebSocket('**/ws?*',()=>{});
    await context.route('**/*',async r=>{
     const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
     const ok=json=>r.fulfill({json});
     if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
     if(q.method()!=='GET'){
      writes.push(a);
      if(a==='/api/orders/'+id+'/accept'){sent++;seq.push('POST');if(scenario==='expire')await pendingPost;return r.fulfill({status:503,json:{error:'fixture_lost'}});}
      return r.abort();
     }
     if(!a.startsWith('/api/')){
      const file=resolve(root,a==='/'?'index.html':'.'+a);if(!file.startsWith(root+'/'))return r.abort();
      return r.fulfill({path:file,contentType:mime[extname(file)]}).catch(()=>r.fulfill({status:404,body:''}));
     }
     if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
     if(a==='/api/me')return ok({id:'fixture-master',name:'Учебный мастер',roles:['master'],performer:{kind:'master',line_status:'offline',verification:'approved',extras:{}}});
     if(a==='/api/performer/incoming'){reads++;if(sent)seq.push('QUEUE');return ok(!sent||scenario==='active'?[row]:[]);}
     if(a==='/api/orders/'+id){
      exact++;seq.push('EXACT');
      if(scenario==='uncertain'&&exact===1)return r.fulfill({status:503,json:{error:'fixture_read'}}); 
      if(scenario==='gone'||scenario==='expire')return r.fulfill({status:404,json:{error:'not_found'}});
      if(scenario==='active')return ok({...order,status:'searching',you:'candidate'});
      return ok(order);
     }
     return ok([]);
    });
    await page.goto(base+'/#/work');
    const dlg=page.getByRole('alertdialog',{name:'Входящая заявка'});
    const answer=dlg.getByRole('button',{name:'Беру',exact:true});await answer.waitFor();
    await answer.evaluate(el=>{el.click();el.click();});
    if(scenario==='uncertain'){
     await dlg.getByRole('button',{name:'Проверить вызов'}).click();await page.waitForURL('**/#/order/'+id);
     assert.deepEqual(seq.slice(0,3),['POST','EXACT','EXACT']);
    }else if(scenario==='accept'){
     await page.waitForURL('**/#/order/'+id);
     assert.deepEqual(seq.slice(0,2),['POST','EXACT']);
    }else if(scenario==='gone'||scenario==='expire'){
     if(scenario==='expire'){
      await dlg.getByText('Отправляем ответ…',{exact:true}).waitFor();
      await page.clock.fastForward(46000);
      assert.ok(await dlg.isVisible(),'timer must not dismiss an unresolved write');
      finishPost();
     }
     await dlg.getByText('Этот вызов больше не активен. Назначение не подтверждено.',{exact:true}).waitFor();
     assert.equal(await answer.count(),0);assert.deepEqual(seq,['POST','EXACT','QUEUE']);
     assert.ok((await page.url()).endsWith('#/work'));
    }else{
     await dlg.getByText('Вызов ещё активен. Можно ответить заново.',{exact:true}).waitFor();
     assert.ok(await answer.isEnabled());assert.deepEqual(seq,['POST','EXACT','QUEUE']);
    }
    assert.equal(sent,1);assert.deepEqual(writes,['/api/orders/'+id+'/accept']);assert.ok(reads>0);
    // Order rendering beyond navigation is outside the fixture; the direct
    // invitation itself must never throw when the response is lost.
    assert.deepEqual(errors,[]);
   }finally{await context.close();}
  }
  console.log('PASS direct call',width,'5 scenarios');
 }
}finally{await browser.close();}
