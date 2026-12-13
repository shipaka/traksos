import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://work-templates-qa.invalid',root=resolve('web/dist'),rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const res=[];const path='/api/master/work-templates';
const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0');
const revision=(n,title,rev,archived=false)=>({templateId:id(n),revision:rev,createdAt:'2026-12-13T10:00:00Z',title,unit:'работа',quantityMilli:1000,referenceUnitPriceKopecks:null,archived});
const one=revision(1,'Диагностика',3),two=revision(2,'Проверка электрики',2);
const archiveOne=revision(10,'Архивная диагностика',2,true),archiveTwo=revision(20,'Архивная электрика',2,true);
async function run(width,height,role){
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<800&&width!==620?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await ctx.newPage();p.setDefaultTimeout(7500);
 let rows=[one,two],initial='fail',second='fail', failAfterArchive=width===320||width===620;const errors=[],writes=[],reads=[];
 const m={width,height,role,writes,reads,errors};
 try{
 p.on('pageerror',e=>errors.push(String(e)));
 await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.token','fixture-templates-only');});
 await ctx.routeWebSocket('**/ws?*',()=>{});
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
  const fail=()=>r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой'}});
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
  if(q.method()==='POST'&&a===path+'/'+two.templateId+'/archive'){
   writes.push(q.postDataJSON());rows=[one];if(failAfterArchive)initial='fail';return ok({revision:{...two,revision:3,archived:true},replayed:false});
  }
  if(q.method()!=='GET')return r.abort();
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
  if(a==='/api/me')return ok({id:'qa-'+role,name:'Учебный исполнитель',roles:[role],performer:{kind:role,availability:'online'},masterWorkTemplatesEnabled:true});
  if(a.startsWith(path))reads.push(a+u.search);
  if(a===path)return initial==='fail'?fail():ok(rows);
  if(a===path+'/archive')return ok(u.searchParams.has('afterTemplateId')?{items:[archiveTwo],nextAfter:null}:{items:[archiveOne],nextAfter:archiveOne.templateId});
  if(a===path+'/'+one.templateId+'/history'){
   if(!u.searchParams.has('beforeRevision'))return ok({items:[one,{...one,revision:2}],nextBefore:2});
   return second==='fail'?fail():ok({items:[{...one,revision:1}],nextBefore:null});
  }
  if(a.startsWith('/api/'))return ok([]);
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
 });
 const section=p.getByRole('region',{name:'Личные шаблоны работ',exact:true});
 const btn=n=>section.getByRole('button',{name:n,exact:true});
 const field=section.getByLabel('Название',{exact:true});
 const expectFocus=id=>p.waitForFunction(id=>document.activeElement?.id===id,id);
 const focus=()=>p.evaluate(()=>{let e=document.activeElement;return e===document.body?'BODY':e?.textContent?.trim().slice(0,100);});
 const shot=s=>process.env.QA_SHOTS&&[320,1440].includes(width)?p.screenshot({path:process.env.QA_SHOTS+'/'+width+'-'+s+'.png'}):Promise.resolve();
 await p.goto(base+'/#/work/me/work-templates');
 if(role!=='master'){await p.waitForTimeout(380);m.noTemplate=await section.count()===0&&reads.length===0;assert.equal(m.noTemplate,true);res.push(m);return;}
 const load=btn('Загрузить шаблоны');await load.waitFor();
 await load.press('Enter');await section.getByText('Не удалось загрузить шаблоны. Повторите запрос.',{exact:true}).waitFor();await expectFocus('work-templates-load');
 m.firstFailFocus=await focus();initial='ok';await load.press('Enter');await field.waitFor();await expectFocus('work-templates-active-title');m.firstSuccessFocus=await focus();
 const btnScope=section.getByRole('button',{name:'Сохранить шаблон',exact:true});
 await btnScope.scrollIntoViewIfNeeded();m.button=await btnScope.evaluate(e=>{const s=getComputedStyle(e);return {color:s.color,img:s.backgroundImage,size:s.fontSize,background:s.backgroundColor};});assert.deepEqual(m.button,{color:'rgb(36, 32, 37)',img:'none',size:'16px',background:'rgb(255, 186, 104)'});await shot('edit-start');
 await btn('Загрузить архив').press('Enter');await section.getByText('Архив шаблонов · страница 1',{exact:true}).waitFor();
 await expectFocus('work-templates-archive-title');m.archiveOpenFocus=await focus();await btn('Следующая страница архива').press('Enter');
 await section.getByText('Архив шаблонов · страница 2',{exact:true}).waitFor();
 await expectFocus('work-templates-archive-title');m.archivePageFocus=await focus();await btn('Закрыть архив').press('Enter');
 await section.getByRole('region',{name:'Архив шаблонов'}).waitFor({state:'hidden'});await expectFocus('work-templates-load-archive');m.archiveCloseFocus=await focus();
 await btn('История Диагностика').press('Enter');await section.getByText('Версия 2',{exact:true}).waitFor();
 await btn('Ещё версии').press('Enter');const retry=btn('Повторить чтение истории');await retry.waitFor();await expectFocus('work-templates-retry-history');m.historyFail={kept:await section.getByText('Версия 2',{exact:true}).isVisible(),focus:await focus()};
 second='ok';await retry.press('Enter');await section.getByText('Версия 1',{exact:true}).waitFor();assert.equal(m.historyFail.kept,true);await expectFocus('work-templates-history-title');m.historyRetryFocus=await focus();await shot('history-last');
 await btn('Загрузить архив').press('Enter');await expectFocus('work-templates-archive-title');
 await btn('Закрыть архив').press('Enter');await expectFocus('work-templates-load-archive');
 assert.equal(await section.getByText('Версия 1',{exact:true}).isVisible(),true);
 await btn('Закрыть историю').press('Enter');await section.getByText('Версия 1',{exact:true}).waitFor({state:'hidden'});
 await btn('Редактировать Диагностика').press('Enter');
 await field.fill('Учебный несохранённый черновик');
 await section.getByLabel('Количество',{exact:true}).fill('2,75');
 let dialogs=0;p.on('dialog',async d=>{dialogs++;await d.dismiss();});
 await btn('В архив Проверка электрики').press('Enter');
 await btn('Подтвердить архивирование').press('Enter');
 await section.getByText('Шаблон в архиве.',{exact:true}).waitFor();await field.waitFor();
 if(failAfterArchive){
   await expectFocus('work-templates-refresh');
   assert.equal(await field.inputValue(),'Учебный несохранённый черновик');
   assert.equal(await btn('Сохранить шаблон').isDisabled(),true);
   initial='ok';await btn('Повторить загрузку списка').press('Enter');
 }
 await expectFocus('work-templates-editor-title');
 assert.equal(await section.getByLabel('Количество',{exact:true}).inputValue(),'2,75');
 assert.equal(await btn('Сохранить шаблон').isEnabled(),true);
 assert.deepEqual(writes,[{expectedRevision:2}]);assert.deepEqual(errors,[]);
 m.archiveOther={value:await field.inputValue(),dialogs,active:await btn('Редактировать Диагностика').isVisible(),removed:await btn('Редактировать Проверка электрики').count()===0,focus:await focus()};await shot('archive-other-draft');
 assert.equal(m.archiveOther.value,'Учебный несохранённый черновик');assert.equal(dialogs,0);assert.equal(m.archiveOther.active,true);assert.equal(m.archiveOther.removed,true);
 res.push(m);console.log(JSON.stringify(m));
 }catch(e){console.error(JSON.stringify({role,width,reads,writes,e:String(e),body:(await p.locator('body').innerText()).slice(-4000)}));throw e;}
 finally{await ctx.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[620,820],[1440,900]])await Promise.all(['master','tow'].map(role=>run(...dims,role)));}finally{if(process.env.QA_METRICS)await fs.writeFile(process.env.QA_METRICS,JSON.stringify(res,null,2));await browser.close();}
