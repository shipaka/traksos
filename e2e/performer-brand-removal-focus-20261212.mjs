import {chromium,devices} from 'playwright';
import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';

const base='http://performer-brand-focus.invalid';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css',
 '.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const legacy='Учебная историческая марка';
const checkFocus=el=>el.evaluate(e=>{
 const r=e.getBoundingClientRect(),at=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
 return document.activeElement===e&&!!at&&e.contains(at);
});
try{for(const scenario of ['last-open','last-closed','legacy','neighbor'])
 for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]]){
 const c=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',
   reducedMotion:w===568?'reduce':'no-preference',...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const writes=[],errors=[],role='master';
 const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
 const brands={Scania:'excellent',...(scenario==='legacy'?{[legacy]:'good'}:scenario==='neighbor'?{DAF:'good'}:{})};
 try{
 await c.addInitScript(origin=>{if(location.origin!==origin)return;
  localStorage.setItem('traksos.token','qa-master');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');
 },base);
 await c.routeWebSocket('**/ws?*',()=>{});
 await c.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
  if(q.method()!=='GET'){writes.push(q.method()+' '+a);return r.abort();}
  if(!a.startsWith('/api/')){
    const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:'Not found'});}
  }
  const ok=json=>r.fulfill({json});
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
  if(a==='/api/me')return ok({id:'qa-master',roles:[role],name:'Учебный мастер',rating:4.8,performer:{
   id:'qa-master',kind:role,line_status:'online',online:true,approved:true,status:'active',specialties:['electric'],brands}});
  if(/legal|offers|notifications|incoming/.test(a))return ok([]);
  return ok({});
 });
 await p.goto(base+'/#/work/filter');await p.getByRole('heading',{name:'Настройки заявок',exact:true}).waitFor();
 const tab=p.getByRole('button',{name:/^Марки/});await tab.press('Enter');
 const picker=p.locator('summary').filter({hasText:'Выбрать марки'});
 const search=p.getByRole('searchbox',{name:'Поиск марки'});
 const checkbox=p.getByRole('checkbox',{name:'Scania'});
 const save=p.getByRole('button',{name:'Сохранить всё'});
 const row=name=>p.locator('.profile-brand-entry').filter({hasText:name});
 const isOpen=el=>el.evaluate(e=>e.parentElement.open);
 await picker.press('Enter');await search.fill('zzz---');await p.getByText('Марки не найдены.',{exact:false}).waitFor();
 assert.equal(await row('Scania').count(),1);
 await search.fill('sca');await checkbox.waitFor();assert.ok(await checkbox.isChecked());
 await checkbox.press('Space');assert.ok(!(await checkbox.isChecked()));
 await checkbox.press('Space');assert.ok(await checkbox.isChecked());
 assert.ok(await save.isDisabled());
 if(scenario==='last-closed')await picker.press('Enter');
 const known=row('Scania');await known.locator('summary').press('Enter');
 assert.equal(await known.getByLabel('Уровень знаний').inputValue(),'excellent');
 const action=scenario==='legacy'?p.getByRole('button',{name:'Убрать: '+legacy}):known.getByRole('button',{name:'Убрать марку',exact:true});
 const target=scenario==='last-open'?search:scenario==='last-closed'?picker:row(scenario==='legacy'?'Scania':'DAF').locator('summary');
 await action.press('Enter');await action.waitFor({state:'hidden'});assert.ok(await save.isEnabled());
 await p.getByRole('status').filter({hasText:'убрана из черновика'}).waitFor();
 await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 assert.ok(await checkFocus(target),'Expected focus on visible control '+scenario+' at '+w);
 if(process.env.QA_BRAND_PROOF&&[320,1440].includes(w))
  await p.screenshot({path:process.env.QA_BRAND_PROOF+'/after-'+scenario+'-'+w+'.jpg',quality:32});
 if(scenario!=='legacy'){
   if(!await isOpen(picker))await picker.press('Enter');
   await checkbox.press('Space');assert.ok(await checkbox.isChecked());
   const rowBack=row('Scania');await rowBack.locator('summary').press('Enter');
   assert.equal(await rowBack.getByLabel('Уровень знаний').inputValue(),'excellent');
   assert.ok(await save.isDisabled());
   assert.equal(await p.getByRole('status').filter({hasText:'убрана из черновика'}).count(),0);
 }
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 console.log('PASS',scenario,w,h,'focus, hit-test, announcement and unchanged save');
 }finally{await c.close();}
}}finally{await b.close();}
