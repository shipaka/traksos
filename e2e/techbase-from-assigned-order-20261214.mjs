import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup,ok} from '../server/test/helpers.ts';
import {TECHBASE_CATALOG} from '../server/src/domain/techbase.ts';
const db=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(db.hostname,'127.0.0.1');assert.equal(db.pathname,'/traksos_order_tech_stand');assert.equal(process.env.NODE_ENV,'test');
const origin='http://order-tech-reference.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist'),assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const t=await setup();
const sample={id:'qa-order-electric-overview',title:'Учебный обзор системы',audience:'master',kind:'truck',vehicleMake:'QA Truck',models:['QA Series'],
 modelYearFrom:2011,modelYearTo:2011,componentMake:null,system:'Учебная система',type:'diagnostics',language:'RU',source:'Синтетические данные',
 url:'https://example.invalid/',access:'open',applicability:'model',warning:'Учебный материал, не инструкция.',
 reviewedOn:'2026-12-14',illustratedMaterial:{status:'approved',version:'r1',caption:'Учебный маршрут.',path:['Узел А','Обзор','Узел Б'],orderReferenceServices:['electric']}};
const variants=[
 sample,
 {...sample,id:'qa-variant-wiring',type:'wiring'},
 {...sample,id:'qa-wrong-model',models:['Другая модель']},
 {...sample,id:'qa-other-task',illustratedMaterial:{...sample.illustratedMaterial,orderReferenceServices:['air']}},
 {...sample,id:'qa-unapproved',illustratedMaterial:{...sample.illustratedMaterial,status:'review'}},
 {...sample,id:'qa-with-ecu',illustratedMaterial:{...sample.illustratedMaterial,relatedDtc:[{recordId:'exact only'}]}},
 {...sample,id:'qa-without-optin',illustratedMaterial:{...sample.illustratedMaterial,orderReferenceServices:undefined}},
];
let b;
try{
 TECHBASE_CATALOG.push(...variants);
 const admin=await t.login('+79990000001'),m=await t.login('+79995553530','master'),other=await t.login('+79995553532','master'),client=await t.login('+79995553531','client');
 ok(await t.api('PUT','/api/performer/profile',{name:'Учебный мастер',kind:'master',specialties:['electric']},m.token));
 ok(await t.api('POST','/api/admin/performers/'+m.id+'/verify',{decision:'approved'},admin.token));
 ok(await t.api('POST','/api/performer/line',{lineStatus:'online'},m.token));
 ok(await t.api('POST','/api/performer/location',{lat:59.9,lng:30.3},m.token));
 const o=ok(await t.api('POST','/api/orders',{service:'electric',isSos:false,zoneId:'spb',lat:59.9,lng:30.3},client.token)).order;
 const order='/api/orders/'+o.id,ctx='/api/techbase/orders/'+o.id+'/materials',material='/api/techbase/materials/'+sample.id+'/r1';
 await t.db.query('update orders set brand=$2,model=$3,year=$4 where id=$1',[o.id,'QA Truck','QA Series',2011]);
 t.clock.advance(31);await t.app.orders.tick();
 ok(await t.api('POST',order+'/offers',{},m.token));
 const offer=ok(await t.api('GET',order+'/offers',undefined,client.token)).offers.find(x=>x.name==='Учебный мастер');assert.ok(offer);
 ok(await t.api('POST',order+'/offers/'+offer.id+'/choose',{},client.token));
 assert.equal((await t.api('GET',ctx,undefined,m.token)).status,404);
 for(const action of ['depart','arrive'])ok(await t.api('POST',order+'/step',{action},m.token));
 const response=ok(await t.api('GET',ctx,undefined,m.token));
 assert.deepEqual(response,{id:o.id,context:{make:'QA Truck',model:'QA Series',year:2011},
  materials:[{id:sample.id,version:'r1',title:sample.title,system:sample.system}]});
 assert.equal((await t.api('GET',ctx,undefined,other.token)).status,404);
 assert.equal((await t.api('GET',ctx,undefined,client.token)).status,403);
 assert.equal((await t.api('GET',ctx)).status,401);
 await t.db.query("update orders set year=null where id=$1",[o.id]);
 assert.deepEqual(ok(await t.api('GET',ctx,undefined,m.token)),{id:o.id,context:null,materials:[]});
 await t.db.query("update orders set year=2011 where id=$1",[o.id]);
 await t.db.query("update performer_profiles set specialties=array['air'] where user_id=$1",[m.id]);
 assert.equal((await t.api('GET',ctx,undefined,m.token)).status,404);
 await t.db.query("update performer_profiles set specialties=array['electric'] where user_id=$1",[m.id]);
 ok(await t.api('POST',order+'/step',{action:'start_work'},m.token));
 b=await chromium.launch({executablePath:process.env.QA_CHROMIUM||undefined});
 for(const [w,h] of [[1440,900],[390,844],[320,568],[568,320]]){
  const c=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(7500);let failure=false;const reads=[],writes=[],errors=[];
  p.on('pageerror',e=>errors.push(String(e)));
  p.on('console',e=>{if(e.text().includes('Section failed to render'))errors.push(e.text());});
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','fixture');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname,j=(json,status=200)=>r.fulfill({json,status});
    if(u.origin!==origin)return r.abort();
    if(a==='/api/auth/realtime-ticket'&&q.method()==='POST')return j({ticket:'sandbox-only'});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(a==='/api/health')return j({ok:true,sandbox:true,buildRevision:process.env.QA_BUILD_REV??'unknown'});
    if(a===ctx||a===order||a==='/api/me'||a===material){
     reads.push(a);if(a===ctx&&failure)return j({error:'fixture'},503);
     const x=await t.api('GET',a+u.search,undefined,m.token);
     return j(x.body,x.status);
    }
    if(a.startsWith('/api/')){reads.push(a);return j([]);}
    for(const dir of [root,assets]){
     const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
     try {return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   await p.goto(origin+'/#/order/'+o.id);
   const area=p.getByRole('region',{name:'ТехБаза по заявке',exact:true});
   const open=area.getByRole('button',{name:'Материалы по машине из заявки',exact:true});
   await open.waitFor();
   assert.ok(!reads.some(a=>a.startsWith('/api/techbase')));
   failure=true;await open.press('Enter');
   const retry=area.getByRole('button',{name:'Повторить проверку материалов',exact:true});
   await retry.waitFor();failure=false;await retry.press('Enter');
   const ref=area.getByRole('link',{name:/Учебный обзор системы/});
   await ref.waitFor();
   assert.equal(await area.getByRole('link').count(),1);
   assert.ok(await area.getByText('QA Truck · QA Series · 2011',{exact:true}).isVisible());
   assert.equal(reads.filter(a=>a===ctx).length,2);
   assert.equal(reads.filter(a=>a===material).length,0);
   if(process.env.QA_SHOTS&&(w===1440||w===390))await area.screenshot({path:resolve(process.env.QA_SHOTS,'order-'+w+'.png')});
   await ref.press('Enter');await p.getByRole('figure').waitFor();
   assert.equal(reads.filter(a=>a===material).length,1);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS exact active order → model reference → approved version',w,h);
  }finally{await c.close();}
 }
}finally{
 for(const d of variants){const i=TECHBASE_CATALOG.indexOf(d);if(i>=0)TECHBASE_CATALOG.splice(i,1);}
 await b?.close();await t.close();
}
