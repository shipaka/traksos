import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const base='http://support-list-regression.invalid', rev='support-return-regression';
const root=await fs.mkdtemp(resolve(tmpdir(),'traksos-support-return-'));
const shots=process.env.QA_SHOTS;
if(shots)await fs.mkdir(shots,{recursive:true});
await build({entryPoints:['web/src/main.tsx'],bundle:true,format:'esm',target:['es2018','chrome69'],jsx:'automatic',
  outfile:resolve(root,'app.js'),logLevel:'error',define:{'process.env.NODE_ENV':'"production"','__API_URL__':'""','__TRAKSOS_BUILD_REV__':JSON.stringify(rev)},
  loader:{'.css':'css','.svg':'dataurl'},plugins:[{name:'fixture-static',setup(b){b.onResolve({filter:/.*/},a=>a.kind==='url-token'?{path:a.path,external:true}:null)}}]});
const html=await fs.readFile('web/index.html','utf8');
await fs.writeFile(resolve(root,'index.html'),html.replaceAll('%BUILD%',rev.slice(0,8)));
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png'};
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const viewports=[[320,568],[390,844],[568,320],[1440,900]];
const roles=['client','admin','moderator'];
const routes={client:'#/support',admin:'#/admin/section/support',moderator:'#/moderation/support'};
const uid=i=>'50d604cb-62a8-4528-9d8c-'+i.toString(16).padStart(12,'0');
const last=uid(31), open=uid(47),time='2026-12-11T14:00:00Z';
const makeRow=(n,status)=>({id:uid(n),number:7000+n,topic:'Учебный вопрос '+n,status,created_at:time,updated_at:time,
  first_pending:false,overdue:false,name:'Учебный участник'});
const detail=(id,status)=>({id,status,number:id===last?7031:7047,topic:'Учебная переписка',createdAt:time,messages:[{id:'m1',body:'Учебное сообщение'}]});
async function run([width,height],role,linked=false,ideas=false){
 const ctx=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',
   reducedMotion:width===568?'reduce':'no-preference',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],queries=[],checks=[];
 const id=width+'x'+height+'-'+role;
 const ideaOpen=uid(91),ideaClosed=uid(92),ideaTopic='Предложение по TrakSOS',ideaNote='Это обсуждение предложения. Закрытие обращения не означает, что идея принята или реализована.';
 const linkedId=uid(88), linkedText='Учебный вопрос о работе приложения.', reply='Учебный ответ специалиста о проверке обращения.', heading='№7088 · Другое';
 let created=false,linkedReads=0; const linkedWrites=[];
 page.on('pageerror',e=>errors.push(String(e)));
 let oldContract=false,closePhase='lost-before-server', actual='open', fail=false,shrink=false,closeReads=0,holdClose=null,holdVerify=null;
 const block=key=>{
  let done;const promise=new Promise(resolve=>{done=resolve;});
  if(key==='post')holdClose=promise; else holdVerify=promise;
  return ()=>{if(key==='post')holdClose=null;else holdVerify=null;done();};
 };
 try{
  await ctx.addInitScript(role=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',role);localStorage.setItem('traksos.token','qa-token');},role);
  await ctx.routeWebSocket('**/ws?*',()=>{});
  await ctx.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url()),p=u.pathname;
   if(u.origin!==base)return r.abort();
   // Realtime recovery is covered separately. Keep manual close/read counts deterministic here.
   if(req.method()==='POST'&&p==='/api/auth/realtime-ticket')
     return r.fulfill({status:503,json:{error:'fixture-realtime-offline'}});
   if(ideas&&req.method()!=='GET'){writes.push(p);return r.abort();}
   if(linked&&p==='/api/support'&&req.method()==='POST'){
     linkedWrites.push(req.postDataJSON());created=true;return r.fulfill({json:{id:linkedId}});
   }
   if(linked&&p==='/api/support/topics')return r.fulfill({json:['Другое']});
   if(linked&&p==='/api/support/technical-capability')return r.fulfill({json:{enabled:false}});
   if(linked&&p==='/api/support/'+linkedId){
     assert.ok(created);linkedReads++;
     if(linkedReads===3)return r.fulfill({status:503,json:{error:'fixture-offline'}});
     const messages=[{id:'first',sender_id:'qa-client',body:linkedText,created_at:time}];
     if(linkedReads>=2)messages.push({id:'answer',sender_id:'qa-specialist',from_staff:true,body:reply,created_at:time});
     return r.fulfill({json:{id:linkedId,status:'open',number:7088,topic:'Другое',createdAt:time,messages,
       slaDeadlineAt:'2026-12-11T15:00:00Z',firstStaffReplyAt:linkedReads>=2?time:null}});
   }
   if(req.method()==='POST'&&p==='/api/support/'+open+'/close'){
     writes.push(p);
     if(holdClose)await holdClose;
     if(closePhase==='lost-after-commit')actual='closed';
     return r.fulfill({status:503,json:{error:'fixture-lost-response',message:'Учебный сбой'}});
   }
   if(req.method()!=='GET'){writes.push(p);return r.abort();}
   if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
   if(p==='/api/me')return r.fulfill({json:{id:'qa-'+role,name:'Учебный участник',roles:[role]}});
   if(p==='/api/support/page'||p==='/api/admin/support/page'){
     const status=u.searchParams.get('status'), pn=Number(u.searchParams.get('page')), q=u.searchParams.get('q');
     const assignment=u.searchParams.get('assignment'),assigneeName=u.searchParams.get('assigneeName');queries.push([p,status,pn,q,assignment,assigneeName]);
     if(ideas){
       const rows=status==='open'?[makeRow(47,status),{...makeRow(91,status),topic:ideaTopic}]:[{...makeRow(92,status),topic:ideaTopic}];
       return r.fulfill({json:{status,page:pn,pageSize:30,total:rows.length,serverNow:time,items:rows}});
     }
     if(linked){
       const rows=created&&status==='open'?[{...makeRow(88,status),topic:'Другое',last:linkedText}]:[];
       return r.fulfill({json:{status,page:pn,pageSize:30,total:rows.length,serverNow:time,items:rows}});
     }
     const items=assignment==='mine'?[47]:assignment==='unassigned'?[31]:assigneeName?[47]:[31,47];
     return r.fulfill({json:{status,page:pn,pageSize:30,total:items.length,serverNow:time,items:items.map(i=>makeRow(i,status)),
       ...(assignment&&!oldContract?{staffFilters:{assignment,assigneeName}}:{})}});
   }
   if(ideas&&(p==='/api/support/'+ideaOpen||p==='/api/support/'+ideaClosed)){
     const isOpen=p==='/api/support/'+ideaOpen;
     return r.fulfill({json:{...detail(isOpen?ideaOpen:ideaClosed,isOpen?'open':'closed'),number:isOpen?7091:7092,
       topic:ideaTopic,order:null,delivery:null,entry:null,messages:[{id:'idea-message',sender_id:'qa-client',body:'Учебное предложение',created_at:time}]}});
   }
   if(p==='/api/support/'+last)return r.fulfill({json:detail(last,'closed')});
   if(p==='/api/support/'+open){
     closeReads++;
     if(holdVerify)await holdVerify;
     if(fail)return r.fulfill({status:503,json:{error:'fixture-verify'}});
     const thread=detail(open,actual);
     if(role==='admin'&&width===390)thread.messages=Array.from({length:12},(_,i)=>({id:'msg-'+i,body:'Учебный обмен сообщениями, запись '+(i+1)+' о проверке обращения.'}));
     return r.fulfill({json:thread});
   }
   if(p.startsWith('/api/'))return r.fulfill({json:[]});
   const file=resolve(root,p==='/'?'index.html':'.'+p);
   if(!file.startsWith(root+'/'))return r.abort();
   try{await fs.access(file);return r.fulfill({path:file,contentType:mime[extname(file)]});}
   catch{
    const staticPath=resolve('web/dist','.'+p);
    if(!staticPath.startsWith(resolve('web/dist')+'/'))return r.abort();
    try{await fs.access(staticPath);return r.fulfill({path:staticPath,contentType:mime[extname(staticPath)]});}
    catch{return r.fulfill({status:404,body:''});}
   }
  });
  const button=n=>page.getByRole('button',{name:n,exact:true});
  await page.goto(base+'/'+routes[role]);
  if(ideas){
   const list=page.locator('main.support-list-page'),thread=page.locator('main.support-thread');
   const row=id=>list.locator('a[href="#/support/'+id+'"]');
   await list.getByRole('link',{name:'Предложить улучшение',exact:true}).click();
   await page.waitForURL(u=>u.hash==='#/support/new?idea=1');
   await page.getByRole('heading',{name:'Предложить улучшение',exact:true}).waitFor();
   await page.getByText('Отправка предложения не означает, что оно будет реализовано.',{exact:false}).waitFor();
   assert.equal(await page.getByRole('textbox',{name:'Ваше предложение',exact:true}).inputValue(),'');
   assert.equal(await button('Отправить предложение').isDisabled(),true);
   await page.locator('main a[href="#/support"]').click();
   await page.waitForURL(u=>u.hash==='#/support');
   await row(open).click();
   await page.waitForURL(u=>u.hash==='#/support/'+open);
   await thread.getByRole('heading',{name:'№7047 · Учебная переписка',exact:true}).waitFor();
   await thread.getByText('Открыто',{exact:true}).waitFor();
   await thread.getByRole('button',{name:'Вопрос решён — закрыть',exact:true}).waitFor();
   assert.equal(await thread.getByText(ideaNote,{exact:true}).count(),0);
   assert.equal(await thread.getByRole('button',{name:'Закрыть обсуждение',exact:true}).count(),0);
   await thread.locator('a[href="#/support"]').click();
   await page.waitForURL(u=>u.hash==='#/support');
   await row(ideaOpen).click();
   await page.waitForURL(u=>u.hash==='#/support/'+ideaOpen);
   await thread.getByRole('heading',{name:'№7091 · '+ideaTopic,exact:true}).waitFor();
   await thread.getByText('Открыто',{exact:true}).waitFor();
   await thread.getByText('Учебное предложение',{exact:true}).waitFor();
   await thread.getByText(ideaNote,{exact:true}).waitFor();
   await thread.getByRole('button',{name:'Закрыть обсуждение',exact:true}).waitFor();
   assert.equal(await thread.getByRole('button',{name:'Вопрос решён — закрыть',exact:true}).count(),0);
   await thread.locator('a[href="#/support"]').click();
   await page.waitForURL(u=>u.hash==='#/support');
   await button('Закрытые').click();
   await row(ideaClosed).click();
   await page.waitForURL(u=>u.hash==='#/support/'+ideaClosed);
   await thread.getByRole('heading',{name:'№7092 · '+ideaTopic,exact:true}).waitFor();
   await thread.getByText('Закрыто',{exact:true}).waitFor();
   await thread.getByText('Учебное предложение',{exact:true}).waitFor();
   await thread.getByText(ideaNote,{exact:true}).waitFor();
   assert.equal(await thread.getByRole('button',{name:'Закрыть обсуждение',exact:true}).count(),0);
   assert.equal(await thread.getByRole('button',{name:'Вопрос решён — закрыть',exact:true}).count(),0);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS proposal discussion truth, ordinary support unchanged and no writes',width,height);
   return;
  }
  if(linked){
   // One synthetic identity, actual navigation. No real network or ticket sends.
   await button('Написать').click();await button('Другое').click();
   await page.getByRole('textbox',{name:'Описание проблемы'}).fill(linkedText);
   await button('Отправить').click();await page.waitForURL(u=>u.hash==='#/support/'+linkedId);
   const thread=page.locator('main.support-thread');
   await thread.getByRole('heading',{name:heading,exact:true}).waitFor();
   await thread.getByText(linkedText,{exact:true}).waitFor();
   assert.equal(linkedReads,1);
   await thread.locator('a[href="#/support"]').click();await page.waitForURL(u=>u.hash==='#/support');
   const row=page.locator('main.support-list-page a[href="#/support/'+linkedId+'"]');
   await row.waitFor();assert.equal(await row.count(),1);assert.ok((await row.innerText()).includes(heading));
   await row.click();await page.waitForURL(u=>u.hash==='#/support/'+linkedId);
   await thread.getByRole('heading',{name:heading,exact:true}).waitFor();
   const staffReply=thread.locator('.msgs .msg').filter({hasText:reply});
   await staffReply.getByText(reply,{exact:true}).waitFor();
   assert.equal(await staffReply.getByText('Поддержка',{exact:true}).count(),1);
   const draft=thread.getByRole('textbox',{name:'Сообщение поддержке'});
   await draft.fill('Учебный неотправленный черновик');
   await page.evaluate(()=>window.dispatchEvent(new Event('online')));
   const retry=button('Повторить обновление переписки');await retry.waitFor();
   assert.equal(linkedReads,3);assert.equal(await staffReply.count(),1);
   assert.equal(await draft.inputValue(),'Учебный неотправленный черновик');
   await retry.click();await retry.waitFor({state:'hidden'});
   assert.equal(linkedReads,4);assert.equal(await staffReply.count(),1);
   assert.equal(await staffReply.getByText(reply,{exact:true}).innerText(),reply);
   assert.equal(await draft.inputValue(),'Учебный неотправленный черновик');
   await thread.getByText('Первый ответ специалиста получен',{exact:false}).waitFor();
   assert.deepEqual(linkedWrites,[{topic:'Другое',text:linkedText}]);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS linked synthetic support receipt, personal history and read retry',width,height);
   return;
  }
  const assignment=page.getByLabel('Ответственный',{exact:true}), user=page.getByText('№7047 · Учебный вопрос 47',{exact:true}), empty=page.getByText('№7031 · Учебный вопрос 31',{exact:true});
  await user.waitFor();await empty.waitFor();
  assert.deepEqual(queries.at(-1).slice(4),[null,null],'default queue keeps the existing request contract');
  if(role==='client'){
   assert.equal(await assignment.count(),0);assert.deepEqual(queries.at(-1).slice(4),[null,null]);
  }else{
   await assignment.selectOption('mine');await empty.waitFor({state:'hidden'});await user.waitFor();
   assert.deepEqual(queries.at(-1).slice(4),['mine','']);
   const name=page.getByLabel('Имя ответственного',{exact:true});
   await name.fill('Учебный сотрудник');await button('Найти по имени').click();
   await user.waitFor();
   await page.getByText('Применено имя: Учебный сотрудник',{exact:true}).waitFor();
   assert.deepEqual(queries.at(-1).slice(4),['mine','Учебный сотрудник']);
   await name.fill('Другой учебный сотрудник');
   await page.getByText('Новое имя ещё не применено. Нажмите «Найти по имени».',{exact:true}).waitFor();
   assert.equal(await page.getByText('Применено имя: Учебный сотрудник',{exact:true}).count(),1);
   assert.deepEqual(queries.at(-1).slice(4),['mine','Учебный сотрудник']);
   await name.fill('Учебный сотрудник');
   await page.getByText('Новое имя ещё не применено. Нажмите «Найти по имени».',{exact:true}).waitFor({state:'hidden'});
   await user.click();await page.getByRole('heading',{name:/Учебная переписка/}).waitFor();await page.goBack();
   await user.waitFor();assert.equal(await assignment.inputValue(),'mine');assert.equal(await name.inputValue(),'Учебный сотрудник');
   await page.getByText('Применено имя: Учебный сотрудник',{exact:true}).waitFor();
   await button('Сбросить имя').press('Enter');
   await page.getByText('Применено имя: Учебный сотрудник',{exact:true}).waitFor({state:'hidden'});
   await page.waitForFunction(()=>document.activeElement?.getAttribute('type')==='search'&&document.activeElement?.getAttribute('maxlength')==='120');
   assert.equal(await name.inputValue(),'');
   await user.waitFor();assert.deepEqual(queries.at(-1).slice(4),['mine','']);
   oldContract=true;await assignment.selectOption('unassigned');
   await page.getByText('Не удалось загрузить обращения',{exact:true}).waitFor();await empty.waitFor({state:'hidden'});await user.waitFor({state:'hidden'});
   oldContract=false;await button('Повторить загрузку очереди').click();await empty.waitFor();await user.waitFor({state:'hidden'});
   assert.deepEqual(queries.at(-1).slice(4),['unassigned','']);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log(role,width,height,'scoped filters, readback and history; no writes');
 }catch(e){console.error(errors,queries);throw e;}finally{await ctx.close();}
}
try{
 for(const role of (process.env.ROLE?[process.env.ROLE]:roles)){
  const widths=process.env.WIDTH?[Number(process.env.WIDTH)]:[390,1440];
  for(const w of widths){
   await run([w,w<900?844:900],role);
   if(role==='client')await run([w,w<900?844:900],role,true);
  }
 }
 if(!process.env.ROLE||process.env.ROLE==='client')for(const size of viewports.filter(([w])=>!process.env.WIDTH||w===Number(process.env.WIDTH)))await run(size,'client',false,true);
}finally{await b.close();await fs.rm(root,{recursive:true,force:true});}
