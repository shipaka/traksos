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
  external:['/*.webp','/*.png','/*.svg','/vehicles/*','/role-art/*','/feature-art/*'],loader:{'.css':'css','.svg':'dataurl'}});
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
async function run([width,height],role){
 const ctx=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',
   reducedMotion:width===568?'reduce':'no-preference',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],queries=[],checks=[];
 const id=width+'x'+height+'-'+role;
 page.on('pageerror',e=>errors.push(String(e)));
 let closePhase='lost-before-server', actual='open', fail=false,shrink=false,closeReads=0,holdClose=null,holdVerify=null;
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
     queries.push([p,status,pn,q]);
     const total=status==='closed'?(shrink?30:31):1;
     const n=status==='closed'?Array.from({length:total},(_,i)=>i+1).slice((pn-1)*30,pn*30):[47];
     return r.fulfill({json:{status,page:pn,pageSize:30,total,serverNow:time,items:n.map(i=>makeRow(i,status))}});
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
  const search=page.getByRole('searchbox',{name:'Номер обращения, заявки или доставки'});
  const row=page.locator('a[href="#/support/'+last+'"]');
  await page.goto(base+'/'+routes[role]);await button('Закрытые').click();
  await search.fill('700');await search.press('Enter');
  await button('Следующая страница').press('Enter');await row.waitFor();
  assert.equal(queries.at(-1)[0],role==='client'?'/api/support/page':'/api/admin/support/page');
  assert.deepEqual(queries.at(-1).slice(1),['closed',2,'700']);
  const href='#/support/'+last;
  const returnCheck=async()=>{
   await page.waitForURL(base+'/'+routes[role]);await row.waitFor();
   assert.equal(await search.inputValue(),'700');
   assert.equal(await button('Закрытые').getAttribute('aria-pressed'),'true');
   assert.deepEqual(queries.at(-1).slice(1),['closed',2,'700']);
   await page.waitForFunction(h=>document.activeElement?.getAttribute('href')===h,href);
   assert.equal(await page.evaluate(()=>JSON.stringify(history.state??{}).includes('#/support/')),false);
  };
  await row.press('Enter');await page.waitForURL(base+'/'+href);await page.getByRole('heading',{name:/Учебная переписка/}).waitFor();await page.goBack();await returnCheck();
  await row.press('Enter');await page.waitForURL(base+'/'+href);await page.getByRole('heading',{name:/Учебная переписка/}).waitFor();
  await page.getByRole('link',{name:/Назад/}).first().press('Enter');await returnCheck();
  await row.press('Enter');await page.waitForURL(base+'/'+href);await page.getByRole('heading',{name:/Учебная переписка/}).waitFor();shrink=true;
  await page.goBack();
  await page.getByText(/Ранее открытое обращение больше не в этой выдаче/).waitFor();
  assert.equal(await search.inputValue(),'700');assert.equal(await row.count(),0);
  assert.equal(await button('К первой доступной странице').isVisible(),true);
  checks.push('both Back routes restore closed filter, page and exact focus; missing row not substituted');

  const focused=async target=>{
   await target.waitFor();
   const el=await target.elementHandle();
   try{await page.waitForFunction(e=>{
    const r=e.getBoundingClientRect();
    return document.activeElement===e&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   },el,{timeout:3500});}finally{await el.dispose();}
  };
  const measure=target=>target.evaluate(e=>{
   const style=getComputedStyle(e);
   // CSS transitions can report color(srgb ...) rather than integer rgb().
   const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
   const pixels=canvas.getContext('2d',{willReadFrequently:true});
   const get=value=>{
    pixels.clearRect(0,0,1,1);pixels.fillStyle=value;pixels.fillRect(0,0,1,1);
    const [r,g,b,a]=pixels.getImageData(0,0,1,1).data;
    if(a!==255)throw new Error('Expected an opaque CTA color: '+value);
    return [r,g,b];
   };
   const luminance=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
    .reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
   const fg=luminance(get(style.color)),bg=luminance(get(style.backgroundColor)),r=e.getBoundingClientRect();
   return {ratio:(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05),height:r.height,outline:style.outlineStyle,background:style.backgroundImage,fg:style.color,bg:style.backgroundColor,hover:e.matches(':hover'),active:e.matches(':active')};
  });
  await page.goto(base+'/#/support/'+open);
  const close=button(role==='client'?'Вопрос решён — закрыть':'Закрыть обращение');
  const verify=button('Проверить состояние обращения'),send=button('Отправить сообщение');
  await close.waitFor();const before=closeReads;
  const finishClose=block('post');
  if(role==='admin'&&width===390){
   // Put the focused control behind the fixed navigation, then activate
   // it with the keyboard without Playwright scrolling the locator again.
   await close.focus();
   const overlap=await close.evaluate(e=>{
    const nav=document.querySelector('nav.tabbar'),r=nav?.getBoundingClientRect();
    if(!r||!r.height)return false;
    const rect=e.getBoundingClientRect();
    window.scrollBy({top:rect.top+rect.height/2-(r.top+r.height/2),behavior:'instant'});
    const moved=e.getBoundingClientRect();
    return !!nav.contains(document.elementFromPoint(moved.left+moved.width/2,moved.top+moved.height/2));
   });
   assert.equal(overlap,true,'Fixture should cover the focused close action before keyboard activation');
   await page.keyboard.press('Enter');
  }else await close.press('Enter');
  const posting=button('Закрываем…');
  await focused(posting);assert.equal(await posting.getAttribute('aria-disabled'),'true');
  await page.keyboard.press('Enter');
  finishClose();await focused(verify);
  assert.equal(writes.length,1);assert.equal(closeReads,before);
  assert.ok(await page.getByText('Статус уточняется',{exact:true}).isVisible());
  assert.ok(await close.isDisabled()&&await send.isDisabled());
  fail=true;
  const finishVerify=block('verify');
  await verify.press('Enter');
  await page.getByText('Проверяем состояние обращения…',{exact:true}).waitFor();
  await focused(verify);assert.equal(await verify.getAttribute('aria-disabled'),'true');
  await page.keyboard.press('Enter');
  finishVerify();await page.getByText(/Не удалось проверить состояние обращения/).waitFor();
  await focused(verify);
  assert.equal(closeReads,before+1);
  assert.ok(await close.isDisabled());assert.equal(writes.length,1);
  fail=false;
  const beforeConfirmOpen=closeReads;
  const appliedOpen=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/support/'+open&&closeReads>=beforeConfirmOpen+2);
  await verify.press('Enter');await page.getByText(/Теперь можно закрыть его вручную/).waitFor();
  await appliedOpen;await focused(close);
  assert.equal(writes.length,1);assert.ok(await close.isEnabled());
  closePhase='lost-after-commit';await close.press('Enter');await focused(verify);
  await verify.press('Enter');const next=button('Новое обращение');await next.waitFor();
  assert.equal(writes.length,2);assert.equal(await close.count(),0);assert.equal(await send.count(),0);
  await focused(page.getByText('Состояние подтверждено: обращение закрыто.',{exact:true}));
  assert.ok(await page.getByText('Закрыто',{exact:true}).isVisible());
  // The pointer used for an earlier navigation click must not land on
  // this freshly mounted CTA before the normal state is measured.
  await page.mouse.move(1,1);
  assert.equal(await next.evaluate(e=>e.matches(':active')||(matchMedia('(hover: hover)').matches&&e.matches(':hover'))),false);
  const normal=await measure(next);
  assert.equal(normal.background,'none');assert.ok(normal.ratio>=4.5&&normal.height>=44);
  assert.equal(normal.fg,'rgb(20, 32, 44)');assert.equal(normal.bg,'rgb(250, 139, 57)');
  await page.keyboard.press('Tab');await focused(next);
  const keyed=await measure(next);assert.ok(keyed.ratio>=4.5&&keyed.outline!=='none');
  if(width>=900){
   await next.hover();const hover=await measure(next);assert.ok(hover.ratio>=4.5,JSON.stringify(hover));
   await page.mouse.down();const active=await measure(next);assert.ok(active.ratio>=4.5,JSON.stringify(active));
   await page.mouse.move(1,1);await page.mouse.up();
  }
  if(shots)await page.screenshot({path:resolve(shots,'support-'+id+'-closed-accessible.png')});
  checks.push('keyboard focus persists through pending and failed verification; closed and open states have visible focus, CTA contrast AA');
  
  // Deliberately leaving the pending button, or starting with a pointer, must not hijack focus.
  actual='open';closePhase='lost-before-server';await page.reload();await close.waitFor();
  await close.click();await verify.waitFor();
  assert.notEqual(await verify.evaluate(e=>document.activeElement===e),true,'Pointer closure stole focus');
  const late=block('verify');
  await verify.press('Enter');
  await page.getByText('Проверяем состояние обращения…',{exact:true}).waitFor();
  const back=page.getByRole('link',{name:/Назад/}).first();
  await back.focus();late();
  await page.getByText(/Теперь можно закрыть его вручную/).waitFor();
  assert.equal(await back.evaluate(e=>document.activeElement===e),true);
  assert.equal(writes.length,3);
  checks.push('pointer and deliberately moved focus are left alone');

  actual='open';closePhase='lost-before-server';await page.reload();await close.waitFor();
  await close.press('Enter');await focused(verify);
  actual='closed';
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await focused(page.getByText('Состояние подтверждено: обращение закрыто.',{exact:true}));
  assert.equal(writes.length,4,'Reconnection verification must not POST another close');
  checks.push('reconnection confirms closure without losing keyboard focus');
  checks.push('closed only after manual read, uncertain state blocks writes, no automatic retry');
  assert.deepEqual(errors,[]);
  if(shots)await page.screenshot({path:resolve(shots,'support-'+id+'.png')});
  console.log('PASS support',id,checks.join('; '));
 }catch(e){console.log(JSON.stringify({id,url:page.url(),queries,state:await page.evaluate(()=>history.state),body:(await page.locator("body").innerText()).slice(-1800)}));if(shots)await page.screenshot({path:resolve(shots,'fail-'+id+'.png')}).catch(()=>{});throw e;}
 finally{await ctx.close();}
}
try{for(const size of viewports)await Promise.all(roles.map(role=>run(size,role)));}
finally{await b.close();await fs.rm(root,{recursive:true,force:true});}
