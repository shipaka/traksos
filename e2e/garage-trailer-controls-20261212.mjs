import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {chromium,devices} from 'playwright';

const source=resolve(process.env.TRAKSOS_TRAILER_COMPONENT??'web/src/screens/garageTrailers.tsx');
const nodeRoot=resolve(process.env.TRAKSOS_WEB_MODULE_ROOT??'.');
const stubApi=`
export class ApiError extends Error{constructor(status,code,message){super(message);this.status=status;this.code=code;}}
export async function api(method,path,body){
 window.F.calls.push([method,path,body]);
 if(method==='GET'&&path==='/api/me/mini-trailers')return {items:window.F.rows};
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
   await p.evaluate(()=>window.mount(false,'b'));await b.waitFor();assert.equal(await search.inputValue(),'');
   assert.equal(await p.getByText('Прицеп по ссылке не найден в доступном списке.').count(),0);
   console.log('PASS trailer filter, empty state and exact deep link',width,height);
   const edit=a.getByRole('button',{name:'Изменить',exact:true});
   const heading=p.getByRole('heading',{name:'Редактировать прицеп'});
   const active=l=>l.evaluate(e=>{const r=e.getBoundingClientRect();return e===document.activeElement&&r.bottom>0&&r.top<innerHeight;});
   await edit.press('Enter');await heading.waitFor();assert.ok(await active(heading));
   await p.getByRole('textbox',{name:'Марка',exact:true}).fill('Изменённый черновик');
   p.once('dialog',d=>void d.dismiss());await p.getByRole('button',{name:'Отмена',exact:true}).press('Enter');
   assert.equal(await p.getByRole('textbox',{name:'Марка',exact:true}).inputValue(),'Изменённый черновик');
   p.once('dialog',d=>void d.accept());await p.getByRole('button',{name:'Отмена',exact:true}).press('Enter');
   await heading.waitFor({state:'hidden'});assert.ok(await active(edit));
   console.log('PASS keyboard editor and guarded cancel retains origin',width,height);
   await a.getByRole('button',{name:'Изменить сцепку'}).press('Enter');
   const select=a.getByRole('combobox',{name:'Тягач'}),save=a.getByRole('button',{name:'Сохранить сцепку'});
   assert.ok(await save.isDisabled());
   assert.ok(await select.getByRole('option',{name:/Scania.*в другой сцепке/}).isDisabled());
   await select.selectOption('t1');assert.ok(await save.isEnabled());
   await p.evaluate(()=>{window.F.conflict=true;});
   await save.press('Enter');
   await p.getByRole('alert').getByText(/Тягач уже сцеплен с другим прицепом/).waitFor();
   assert.ok(await save.isDisabled());
   assert.equal(await p.evaluate(()=>window.F.calls.filter(([m])=>m==='POST').length),1);
   console.log('PASS unchanged coupling, occupied choice and explicit 409 recovery',width,height);
   await p.evaluate(()=>window.mount(true,'b'));
   await b.getByRole('button',{name:'Изменить',exact:true}).waitFor({state:'hidden'});
   assert.equal(await p.getByRole('button',{name:'Изменить сцепку'}).count(),0);
   assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  }finally{await c.close();}
 }
}finally{await browser.close();}
