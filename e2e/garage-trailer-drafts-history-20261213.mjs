import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {chromium,devices} from 'playwright';

const source=resolve('web/src/screens/garageTrailers.tsx');
const nodeRoot=resolve('.');
const stubApi=`
export function onEvent(){return ()=>{};}
export class ApiError extends Error{constructor(status,code,message){super(message);this.status=status;this.code=code;}}
export async function api(method,path,body){
 window.F.calls.push([method,path,body]);
 if(method==='GET'&&path==='/api/me/mini-trailers')return {items:window.F.rows};
 if(method==='GET'&&path.includes('/couplings')){
  const id=path.split('/')[4];
  if(id==='b'&&window.F.historyError)throw new ApiError(503,'unavailable','Учебная ошибка');
  const more=path.endsWith('?after=A1');
  return {items:[{id:id+(more?'2':'1'),truck_id:'t1',truck_label:'Тягач '+id.toUpperCase()+(more?' ранее':' сейчас'),started_at:'2026-12-10T10:00:00+03:00',ended_at:null}],next:id==='a'&&!more?'A1':null};
 }
 if(method==='POST'&&path.endsWith('/coupling')){
  if(window.F.conflict)throw new ApiError(409,'truck_already_coupled','Учебный конфликт');
  const trailer=window.F.rows.find(t=>path.endsWith('/'+t.id+'/coupling'));
  trailer.truck_id=body.truckId;
  return {ok:true};
 }
 throw new Error('Unexpected request: '+method+' '+path);
}`;
const out=await build({stdin:{sourcefile:'trailer-fixture.tsx',loader:'tsx',resolveDir:nodeRoot,contents:`
import {createRoot} from 'react-dom/client';
import {GarageTrailers} from 'tested-cabinet';
const root=createRoot(document.getElementById('root'));
const row=(id,brand,model,plate,truck_id=null)=>({id,brand,model,plate,truck_id,truck_label:null,year:2020,archived_at:null,revision:1});
window.F={rows:[row('a','Kögel','Cargo','А123ЕТ'),row('b','Schmitz','SCS','А345ЕТ','t2')],calls:[],conflict:false};
const trucks=[{id:'t1',brand:'Volvo',model:'FH',plate:'A002'},{id:'t2',brand:'Scania',model:'R',plate:'A003'}];
const raf=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window);
const frames=new Map();let frameId=-1;
window.F.defer=false;window.F.frames=frames;
window.requestAnimationFrame=f=>{if(!window.F.defer)return raf(f);const id=frameId--;frames.set(id,f);return id;};
window.cancelAnimationFrame=id=>{if(id<0)frames.delete(id);else cancel(id);};
window.releaseHeldFrame=()=>{window.F.defer=false;for(const [id,f] of [...frames]){if(frames.delete(id))f(performance.now());}};
window.mount=(readOnly,focusTrailerId)=>root.render(<GarageTrailers trucks={trucks} readOnly={readOnly} focusTrailerId={focusTrailerId}/>);
window.mount(false);
`},bundle:true,format:'iife',jsx:'automatic',write:false,plugins:[{name:'read-only-synthetic-transport',setup(b){
 b.onResolve({filter:/^tested-cabinet$/},()=>({path:source}));
 b.onResolve({filter:/^\.\.\/api\.ts$/},()=>({path:'api',namespace:'stub'}));
 b.onResolve({filter:/^\.\/miniTimeline\.tsx$/},()=>({path:'timeline',namespace:'stub'}));
 b.onLoad({filter:/.*/,namespace:'stub'},x=>({contents:x.path==='api'?stubApi:'export const TrailerTimeline=()=>null;'}));
}}]});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(7500);const errors=[],unexpected=[];p.on('pageerror',e=>errors.push(e.message));
  await c.route('**/*',r=>{unexpected.push(r.request().url());return r.abort();});
  try{
   await p.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:8px}.stack{display:grid;gap:14px}.card{padding:10px}.row{display:flex;flex-wrap:wrap;gap:8px}input,select{max-width:100%}button,input,select{min-height:36px}b{margin-block:12px}</style><main id="root"></main>');
   await p.addScriptTag({content:out.outputFiles[0].text});
   const search=p.getByRole('searchbox',{name:'Поиск прицепов'});
   const a=p.locator('#garage-trailer-a'),b=p.locator('#garage-trailer-b');
   await a.waitFor();await b.waitFor();
   await search.fill('  а123ет  ');await b.waitFor({state:'hidden'});assert.equal(await a.count(),1);
   await search.fill('неизвестный');await p.getByRole('status').getByText('Прицепы по этому запросу не найдены.').waitFor();
   // In the landscape variant, finish opening the editor before the
   // previously scheduled deep-link scroll is allowed to execute.
   const delayedDeepLink=width===568;
   await p.evaluate(delay=>{window.F.defer=delay;window.mount(false,'b');},delayedDeepLink);
   await b.waitFor();assert.equal(await search.inputValue(),'');
   if(delayedDeepLink)await p.waitForFunction(()=>window.F.frames.size>0);
   assert.equal(await p.getByText('Прицеп по ссылке не найден в доступном списке.').count(),0);
   console.log('PASS trailer filter, empty state and exact deep link',width,height);
   const edit=a.getByRole('button',{name:'Изменить',exact:true});
   const heading=p.getByRole('heading',{name:'Редактировать прицеп'});
   // Keyboard focus and its scroll may land after the new DOM is visible on
   // mobile Chromium. Wait for the original condition, not a fixed delay.
   const active=async l=>{const el=await l.elementHandle();try{
     await p.waitForFunction(e=>{const r=e.getBoundingClientRect();return e===document.activeElement&&r.bottom>0&&r.top<innerHeight;},el,{timeout:3500});
     return true;
   }finally{await el.dispose();}};
   await edit.press('Enter');await heading.waitFor();assert.ok(await active(heading));
   if(delayedDeepLink){
     await p.evaluate(()=>window.releaseHeldFrame());
     const box=await heading.evaluate(e=>{const r=e.getBoundingClientRect();return {focused:e===document.activeElement,top:r.top,bottom:r.bottom,viewport:innerHeight};});
     assert.ok(box.focused&&box.bottom>0&&box.top<box.viewport,JSON.stringify(box));
   }
   await p.getByRole('textbox',{name:'Марка',exact:true}).fill('Изменённый черновик');
   p.once('dialog',d=>void d.dismiss());await p.getByRole('button',{name:'Отмена',exact:true}).press('Enter');
   assert.equal(await p.getByRole('textbox',{name:'Марка',exact:true}).inputValue(),'Изменённый черновик');
   p.once('dialog',d=>void d.accept());await p.getByRole('button',{name:'Отмена',exact:true}).press('Enter');
   await heading.waitFor({state:'hidden'});assert.ok(await active(edit));
   console.log('PASS keyboard editor and guarded cancel retains origin',width,height);
   const brand=p.getByRole('textbox',{name:'Марка',exact:true});
   await brand.fill('Новый черновик');
   p.once('dialog',d=>void d.dismiss());await edit.press('Enter');
   assert.equal(await brand.inputValue(),'Новый черновик');
   assert.equal(await heading.count(),0);
   p.once('dialog',d=>void d.accept());await edit.press('Enter');
   await heading.waitFor();assert.equal(await brand.inputValue(),'Kögel');
   await p.getByRole('button',{name:'Отмена',exact:true}).press('Enter');
   await heading.waitFor({state:'hidden'});
   const changeA=a.getByRole('button',{name:'Изменить сцепку'}),changeB=b.getByRole('button',{name:'Изменить сцепку'});
   await changeA.press('Enter');
   const select=a.getByRole('combobox',{name:'Тягач'}),save=a.getByRole('button',{name:'Сохранить сцепку'});
   assert.ok(await save.isDisabled());
   assert.ok(await select.getByRole('option',{name:/Scania.*в другой сцепке/}).isDisabled());
   await select.selectOption('t1');assert.ok(await save.isEnabled());assert.ok(await active(select));
   await changeA.press('Enter');assert.equal(await select.inputValue(),'t1');
   p.once('dialog',d=>void d.dismiss());await changeB.press('Enter');
   assert.equal(await select.inputValue(),'t1');assert.equal(await b.getByRole('combobox').count(),0);
   p.once('dialog',d=>void d.accept());await changeB.press('Enter');
   await b.getByRole('combobox').waitFor();
   assert.equal(await b.getByRole('combobox').inputValue(),'t2');
   await b.getByRole('button',{name:'Отмена',exact:true}).press('Enter');
   await b.getByRole('combobox').waitFor({state:'hidden'});assert.ok(await active(changeB));
   await changeA.press('Enter');await select.selectOption('t1');
   await p.evaluate(()=>{window.F.conflict=true;});
   await save.press('Enter');
   await p.getByRole('alert').getByText(/Тягач уже сцеплен с другим прицепом/).waitFor();
   assert.ok(await save.isDisabled());
   assert.equal(await p.evaluate(()=>window.F.calls.filter(([m])=>m==='POST').length),1);
   console.log('PASS coupling draft, occupied choice and explicit 409 recovery',width,height);
   const history=(card)=>card.getByRole('region',{name:'История сцепок'});
   const opened=(card)=>card.getByRole('button',{name:'Свернуть историю сцепок'});
   const open=(card)=>card.getByRole('button',{name:'История сцепок',exact:true});
   await open(a).press('Enter');
   await history(a).getByText(/Тягач A сейчас/).waitFor();
   assert.equal(await opened(a).getAttribute('aria-expanded'),'true');
   await p.evaluate(()=>{window.F.historyError=true;});
   await open(b).press('Enter');
   await history(b).getByRole('alert').waitFor();
   assert.equal(await history(a).getByRole('alert').count(),0);
   assert.equal(await history(a).getByText(/Тягач A сейчас/).count(),1);
   await p.evaluate(()=>{window.F.historyError=false;});
   await history(b).getByRole('button',{name:'Повторить загрузку истории'}).press('Enter');
   await history(b).getByText(/Тягач B сейчас/).waitFor();
   assert.equal(await history(a).getByText(/Тягач B сейчас/).count(),0);
   await history(a).getByRole('button',{name:'Показать более ранние сцепки'}).press('Enter');
   await history(a).getByText(/Тягач A ранее/).waitFor();
   assert.equal(await history(b).getByText(/Тягач A ранее/).count(),0);
   await opened(b).press('Enter');
   assert.equal(await history(b).count(),0);
   assert.equal(await history(a).getByText(/Тягач A ранее/).count(),1);
   assert.equal(await open(b).getAttribute('aria-expanded'),'false');
   await p.getByRole('button',{name:'Обновить',exact:true}).press('Enter');
   await history(a).getByRole('status').getByText(/не сверена/).waitFor();
   if(process.env.QA_SHOTS)await p.screenshot({path:resolve(process.env.QA_SHOTS,'trailers-'+width+'.png')});
   console.log('PASS independent expansion, retry, paging and stale history',width,height);
   await p.evaluate(()=>window.mount(true,'b'));
   await b.getByRole('button',{name:'Изменить',exact:true}).waitFor({state:'hidden'});
   assert.equal(await p.getByRole('button',{name:'Изменить сцепку'}).count(),0);
   assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  }finally{await c.close();}
 }
}finally{await browser.close();}
