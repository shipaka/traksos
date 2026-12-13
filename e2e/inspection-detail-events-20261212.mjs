import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const base='http://127.0.0.1:18664';
const id='50d604cb-62a8-4528-9d8c-19253f5c564e',other='50d604cb-62a8-4528-9d8c-19253f5c564f';
const kind='/api/insurer/inspections/'+id;
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const roots=[process.env.TRAKSOS_WEB_DIST??'web/dist','web/public'].map(x=>resolve(x));
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const until=async cb=>{for(let i=0;i<120&&!cb();i++)await new Promise(r=>setTimeout(r,36));if(!cb())throw Error('Missing fixture transition');};
const cases=[];
const suffix='КОНЕЦОТЧЁТА', longResult='ШИФР'.repeat(45)+suffix;
async function run(width,height,role){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const writes=[],errors=[],sockets=[];
 let reads=0,queueReads=0,queuePopulated=false,mode='initial',status='sent_to_partner';
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.token','synthetic-only');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');});
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),p=u.pathname;
   if(u.origin!==base)return r.abort();
   if(p==='/api/auth/realtime-ticket'&&q.method()==='POST')return r.fulfill({json:{ticket:'fixture-only'}});
   if(q.method()!=='GET'){writes.push(p);return r.abort();}
   if(p==='/api/me')return r.fulfill({json:{id:'fixture-'+role,name:'Учебный оператор',roles:[role]}});
   if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:process.env.TRAKSOS_BUILD_REV??'unknown'}});
   if(p==='/api/insurer/finance')return r.fulfill({json:{entries:[],totals:[]}});
   if(p.startsWith('/api/insurer/')&&p.endsWith('/page')){
    const inspection=p==='/api/insurer/inspections/page';
    if(inspection)queueReads++;
    const active=inspection&&queuePopulated?1:0;
    const items=active?[{id:other,kind:'inspection',brand:'DAF',model:'Проверочная очередь',created_at:'2026-12-12T12:00:00Z',status:'sent_to_partner'}]:[];
    return r.fulfill({json:{items,active,history:0,action:active,working:0,completed:0,page:1,pageSize:30,stages:{}}});
   }
   if(p===kind){
    reads++;
    if(mode==='failure')return r.fulfill({status:503,json:{error:'Учебный 503 при чтении этой карточки'}});
    return r.fulfill({json:{id,kind:'inspection',status,case_number:'55124',brand:'DAF',model:'XF 106',year:2020,plate:'А555ВС47',
      customer_name:'Учебный клиент',comment:'Проверка отметок и безопасного повторного чтения карточки.',staff_note:status==='completed'?longResult:status==='rejected'?'Учебный отказ':undefined}});
   }
   if(p.startsWith('/api/'))return r.fulfill({json:[]});
   for(const root of roots){const path=resolve(root,p==='/'?'index.html':'.'+p);if(!path.startsWith(root+'/'))continue;
    try{await fs.access(path);return r.fulfill({path,contentType:mime[extname(path)]});}catch{}}
   return r.fulfill({status:404,body:''});
  });
  const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
  const main=p.locator('main.and20-inspection-detail');
  const title=main.getByRole('heading',{name:/Техосмотр №/}),note=main.getByRole('textbox',{name:'Комментарий / результат осмотра'});
  const check=main.getByRole('checkbox',{name:'Проверка документов'}),retry=main.getByRole('button',{name:'Повторить загрузку',exact:true});
  const form=p.getByRole('button',{name:'Внести результат техосмотра'});
  const event=(requestId)=>sockets.at(-1).send(JSON.stringify({type:'vehicle_service',kind:'inspection',requestId}));
  await p.goto(base+'/#/inspections/processing',{waitUntil:'domcontentloaded'});
  await p.getByRole('heading',{name:'Техосмотров пока нет',exact:true}).waitFor();
  await until(()=>sockets.length>0&&queueReads>0);
  const started=queueReads;
  queuePopulated=true;
  await event(other);
  await p.getByText('DAF Проверочная очередь',{exact:true}).waitFor();
  assert.ok(queueReads>started,'a newly assigned case still appears in the list');
  await p.goto(base+'/#/inspections/'+id,{waitUntil:'domcontentloaded'});
  await title.waitFor();
  assert.ok(await form.isDisabled());
  await check.check();
  await note.fill('Учебный черновик, не отправляем');
  await note.evaluate(e=>{e.focus();e.setSelectionRange(2,7);});
  const initialReads=reads,titleText=await title.innerText();
  const keptDraft=async()=>await note.inputValue()==='Учебный черновик, не отправляем'&&await check.isChecked();
  const capture=async (tag)=>{if(process.env.QA_SHOTS&&(width===390||width===1440)&&role==='inspection_operator')
    await p.screenshot({path:resolve(process.env.QA_SHOTS,width+'-'+tag+'.png')});};
  mode='failure';
  await event(other);await p.waitForTimeout(360);
  assert.equal(reads,initialReads,'another case must not reload the open inspection');
  assert.equal(await title.innerText(),titleText);
  assert.equal(await retry.count(),0);
  assert.deepEqual(await note.evaluate(e=>[e===document.activeElement,e.selectionStart,e.selectionEnd]),[true,2,7]);
  assert.ok(await keptDraft());
  await capture('other-case');
  await event(id);await retry.waitFor();
  assert.equal(reads,initialReads+1,'the same case must reload once');
  assert.equal(await note.count(),0,'failed read hides stale privileged detail');
  mode='normal';
  await retry.press('Enter');await note.waitFor();
  assert.ok(await keptDraft(),'confirmed read restores the same draft and checkbox');
  assert.equal(await title.innerText(),titleText);
  assert.equal(reads,initialReads+2);
  const oldConnections=sockets.length;
  status='completed';await sockets.at(-1).close({code:1001,reason:'normal fixture reconnect'});
  await until(()=>sockets.length>oldConnections);
  await main.getByText('Заявка завершена в TrakSOS',{exact:true}).waitFor();
  assert.equal(reads,initialReads+3);
  assert.equal(await form.count(),0);
  assert.equal(await main.getByText(/результат не является картой/).count(),1);
  const result=main.locator('p').filter({hasText:'Результат / причина оператора:'});
  assert.ok((await result.textContent()).endsWith(suffix));
  const bounds=await result.evaluate(el=>{
    const tail=el.lastChild;const r=document.createRange();r.setStart(tail,tail.textContent.length-11);r.setEnd(tail,tail.textContent.length);
    return {last:r.getBoundingClientRect().right,right:el.getBoundingClientRect().right,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
  });
  assert.ok(bounds.last<=bounds.right+1&&bounds.overflow<=1,JSON.stringify(bounds));
  await result.scrollIntoViewIfNeeded();
  await capture('wrapped-result');
  status='rejected';await event(id);
  await main.getByText('Учебный отказ',{exact:false}).waitFor();
  assert.equal(reads,initialReads+4);
  assert.equal(await form.count(),0);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  cases.push({width,height,role,passed:true});
 }catch(e){cases.push({width,height,role,error:String(e),writes,errors});}
 finally{await c.close();}
}
try{for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]])await Promise.all(['inspection_operator','insurer'].map(x=>run(w,h,x)));}
finally{await b.close()}
console.log(JSON.stringify(cases,null,2));
assert.equal(cases.filter(x=>x.passed).length,8);
