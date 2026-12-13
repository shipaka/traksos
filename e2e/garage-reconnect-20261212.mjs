import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const base='http://127.0.0.1:18660';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const roots=[process.env.TRAKSOS_WEB_DIST??'web/dist','web/public'].map(x=>resolve(x));
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const id='50d604cb-62a8-4528-9d8c-19253f5c564e',other='50d604cb-62a8-4528-9d8c-19253f5c564f',missing='50d604cb-62a8-4528-9d8c-19253f5c5650';
const result=[];
const until=async cb=>{for(let i=0;i<110&&!cb();i++)await new Promise(r=>setTimeout(r,40));if(!cb())throw Error('missing fixture message');};
async function run(width,height,role){
 const mobile=width<900;
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(mobile?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const writes=[],errors=[],sockets=[];
 let read=0,phase='initial',history=0;
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.token','synthetic-only');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');});
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),p=u.pathname;
   if(u.origin!==base)return r.abort();
   if(p==='/api/auth/realtime-ticket'&&q.method()==='POST')return r.fulfill({json:{ticket:'fixture-only'}});
   if(q.method()!=='GET'){writes.push(p);return r.abort();}
   if(p==='/api/me')return r.fulfill({json:{id:'fixture-'+role,name:'Учебный '+role,roles:role==='driver'?['client','driver']:['client'],owner_id:role==='driver'?'fixture-owner':null}});
   if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:'fixture'}});
   if(p==='/api/pricing')return r.fulfill({json:{tiers:{eco:{callOut:350000},comfort:{callOut:450000},pro:{callOut:550000}},zones:[]}});
   if(p==='/api/masters-nearby')return r.fulfill({json:{scope:'platform',items:[],total:0}});
   const plate=phase==='initial'?'А123ВС47':phase==='retry'?'С010МН47':'В321РЕ47';
   if(p==='/api/vehicles'){read++;if(phase==='error')return r.fulfill({status:503,json:{error:'Учебный сбой загрузки транспорта'}});return r.fulfill({json:[
    {id,brand:'Mercedes-Benz',model:'Actros 1844 MP3',year:2019,plate},
    ...(role==='owner'?[{id:other,brand:'Volvo',model:'FH',year:2017,plate:'А900АА47'}]:[])
   ]});}
   if(p.startsWith('/api/vehicles/')&&p.endsWith('/history')){
    history++;return r.fulfill({json:{page:1,nextPage:null,diagnostics:[],items:[],summary:{isPage:true,total:0,spent:0}}});
   }
   if(p==='/api/me/mini-trailers')return r.fulfill({json:{items:[]}});
   if(p.startsWith('/api/'))return r.fulfill({json:[]});
   for(const root of roots){const path=resolve(root,p==='/'?'index.html':'.'+p);if(!path.startsWith(root+'/'))continue;
    try{await fs.access(path);return r.fulfill({path,contentType:mime[extname(path)]});}catch{}}
   return r.fulfill({status:404,body:''});
  });
  const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
  const current=p.locator('#garage-vehicle-'+id),search=p.getByRole('searchbox',{name:'Найти машину'});
  await p.goto(base+'/#/garage/'+id);
  await current.getByText('Точное фото модели пока не добавлено',{exact:true}).waitFor();
  await until(()=>sockets.length>0&&read>0);
  await current.getByText('А123ВС47',{exact:true}).first().waitFor();
  assert.equal(await current.getByText(/Евро-6|AdBlue|капризный координатор/).count(),0);
  const before=read,beforeSocket=sockets.length;
  await sockets.at(-1).send(JSON.stringify({type:'vehicle_service',vehicleId:other}));
  await p.waitForTimeout(300);
  assert.equal(read,before,'unrelated service update must not reload the vehicle list');
  phase='updated';
  await sockets.at(-1).close({code:1001,reason:'synthetic reconnect after number correction'});
  await until(()=>sockets.length>beforeSocket);
  await current.getByText('В321РЕ47',{exact:true}).first().waitFor();
  assert.equal(read,before+1);
  assert.equal(await current.getByText('А123ВС47',{exact:true}).count(),0);
  assert.equal(new URL(p.url()).hash,'#/garage/'+id);
  await search.fill('В 321 РЕ 47');await current.waitFor();
  await search.fill('несуществующий');await p.getByText('Машины по этому запросу не найдены.',{exact:true}).waitFor();
  const reset=p.getByRole('button',{name:'Сбросить поиск',exact:true});await reset.press('Enter');await current.waitFor();
  const resetFocus=await search.evaluate(e=>document.activeElement===e);
  assert.ok(resetFocus);
  phase='error';
  const afterSocket=sockets.length;
  await sockets.at(-1).close({code:1001,reason:'synthetic reconnect followed by read error'});
  await until(()=>sockets.length>afterSocket);
  const retry=p.getByRole('button',{name:'Повторить загрузку транспорта'});
  await retry.waitFor();
  assert.equal(read,before+2);
  assert.equal(await current.count(),0,'failed read hides stale private data');
  phase='retry';
  await retry.press('Enter');
  await current.getByText('С010МН47',{exact:true}).first().waitFor();
  assert.equal(read,before+3);
  assert.equal(await p.locator('#garage-vehicle-heading-'+id).evaluate(e=>e===document.activeElement),true);
  await p.goto(base+'/#/garage/'+missing);
  await p.getByText('Машина по этой ссылке недоступна',{exact:true}).waitFor();
  const unknown=await p.getByRole('link',{name:'К списку машин',exact:true}).count()===1;
  const geometry=await p.locator('main.client-garage-page').evaluate(el=>({width:innerWidth,overflow:el.scrollWidth-el.clientWidth}));
  assert.ok(unknown);assert.ok(geometry.overflow<=1);
  await p.goto(base+'/#/new/electric');
  const picker=p.getByRole('combobox',{name:'Машина для заявки'});
  await picker.waitFor();
  await picker.selectOption(id);
  await p.getByText('Исполнители в сети TrakSOS',{exact:true}).waitFor();
  assert.equal(await picker.inputValue(),id);
  assert.equal(await p.locator('#f-car').getByText(/Евро-6|AdBlue|капризный координатор/).count(),0);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  result.push({width,height,role,scenario:'reconnect, 503/retry, exact garage route, search and no unverified hint',passed:true});
 }catch(e){result.push({width,height,role,error:String(e),writes,errors});}
 finally{await c.close();}
}
try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]])
 await Promise.all(['owner','driver'].map(r=>run(width,height,r)));
}finally{await b.close()}
console.log(JSON.stringify(result,null,2));
assert.equal(result.filter(x=>x.passed).length,8);
