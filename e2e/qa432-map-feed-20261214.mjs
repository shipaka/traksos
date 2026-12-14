// Guest public map: real Chromium with fabricated GET-only feed, never production.
import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
const base=new URL(process.env.BASE_URL??'http://127.0.0.1:8080');
assert.equal(base.hostname,'127.0.0.1');
const shots='e2e/shots/qa432-map-feed';
await mkdir(shots,{recursive:true});
const b=await chromium.launch();
const tile='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#204757"/></svg>';
const one={id:'training-north',kind:'service',name:'Север · учебная СТО',lat:60,lng:93};
const two={id:'training-east',kind:'service',name:'Восток · учебная СТО',lat:60.5,lng:93.5};
async function run(width,height){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await c.newPage(), writes=[], errors=[];
 page.on('pageerror',err=>errors.push(String(err)));
 page.setDefaultTimeout(16000);
 let calls=0, release;
 const first=new Promise(resolve=>{release=resolve;});
 await c.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
 await c.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url());
  if(q.method()!=='GET'){writes.push(u.pathname);return r.abort();}
  if(u.hostname==='tile.openstreetmap.org')return r.fulfill({contentType:'image/svg+xml',body:tile});
  if(u.origin!==base.origin)return r.abort();
  if(u.pathname!=='/api/public/partner-map')return r.continue();
  calls++;
  if(calls===1){await first;return r.fulfill({json:{source:'verified_stationary_opt_in',points:[{...one,name:'Запоздавшая точка'}]}}).catch(()=>{});}
  return r.fulfill({json:{source:'verified_stationary_opt_in',points:[one,two,{...two,id:'bad',name:'Точка без координат',lat:null}]}});
 });
 try{
  await page.goto(new URL('/#/',base).href);
  await page.getByRole('button',{name:width<900?'Открыть карту партнёров':'Развернуть карту партнёров',exact:true}).click();
  const map=page.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
  await map.getByText('Получаем подтверждённые точки партнёров…',{exact:true}).waitFor();
  const start=Date.now();
  const msg=map.getByText('Данные сети временно недоступны. Не подставляем демонстрационные точки.',{exact:true});
  await msg.waitFor({timeout:13500});
  const waited=Date.now()-start;
  assert.ok(waited>=7900&&waited<=13500,'visible 10s deadline, not fast fake empty or perpetual spinner: '+waited);
  assert.equal(await map.locator('.tr-network-marker').count(),0);
  assert.equal(calls,1);
  const retry=map.getByRole('button',{name:'Повторить загрузку',exact:true});
  await retry.press('Enter');
  const partial=map.getByText('Данные сети получены частично. Показаны только корректные точки.',{exact:true});
  await partial.waitFor();
  assert.equal(calls,2);
  release();
  const open=map.getByRole('button',{name:'Показать партнёров (2)',exact:true});
  const list=map.getByRole('group',{name:'Список подтверждённых СТО',exact:true});
  await open.press('Enter');
  const find=list.getByRole('searchbox',{name:'Поиск по названию',exact:true});
  await find.fill('Север');
  await list.getByText('Найдено: 1',{exact:true}).waitFor();
  assert.equal(await list.getByRole('button',{name:'Восток · учебная СТО',exact:true}).count(),0);
  await list.getByRole('button',{name:'Скрыть список СТО',exact:true}).press('Enter');
  await map.getByRole('button',{name:'Показать Россию',exact:true}).press('Enter');
  await open.press('Enter');
  assert.equal(await find.inputValue(),'');
  await list.getByText('Найдено: 2',{exact:true}).waitFor();
  await list.getByRole('button',{name:'Север · учебная СТО',exact:true}).waitFor();
  await list.getByRole('button',{name:'Восток · учебная СТО',exact:true}).waitFor();
  assert.equal(await list.getByText(/Точка без координат|Запоздавшая точка/).count(),0);
  assert.ok(await partial.isVisible());
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  await page.screenshot({path:shots+'/'+width+'x'+height+'.png'});
  console.log('PASS QA432 map deadline / partial feed / reset',width,height,waited);
 }finally{release();await c.close();}
}
try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(x=>run(...x)));}
finally{await b.close();}
