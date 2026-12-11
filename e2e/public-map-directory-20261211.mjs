// Normal guest interactions against a disposable local site; only GET fixtures.
import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';

const base=process.env.SANDBOX_BROWSER_BASE_URL??'http://127.0.0.1:8080';
assert.equal(new URL(base).hostname,'127.0.0.1');
const out=process.env.QA_LOG;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const north={id:'training-north',kind:'service',name:'Север Дизель',lat:60,lng:93};
const other={id:'training-ural',kind:'service',name:'Урал Сервис',lat:56.84,lng:60.60};
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#204757"/></svg>';

try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async([width,height])=>{
 const c=await browser.newContext({viewport:{width,height},isMobile:width<900,hasTouch:width<900,userAgent:width<900?devices['Pixel 7'].userAgent:undefined,locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});
 await c.route('**/*',r=>{
  const url=new URL(r.request().url());
  if(url.hostname==='tile.openstreetmap.org')return r.fulfill({body:svg,contentType:'image/svg+xml'});
  return url.origin===base&&r.request().method()==='GET'?r.continue():r.abort();
 });
 let points=[north,other];
 await c.route('**/api/public/partner-map',r=>{return r.fulfill({json:{source:'verified_stationary_opt_in',points}});});
 const p=await c.newPage();p.setDefaultTimeout(8500);
 const errors=[];p.on('pageerror',err=>errors.push(err.message));
 await p.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
 const active=el=>el===document.activeElement;
 const centerHit=el=>{const r=el.getBoundingClientRect();const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return hit===el||el.contains(hit);};
 const refresh=async next=>{
  points=next;
  const received=p.waitForResponse(r=>r.url().endsWith('/api/public/partner-map'));
  await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await received;
 };
 try{
  await p.goto(base+'/#/');
  await p.getByRole('button',{name:width<900?'Открыть карту партнёров':'Развернуть карту партнёров',exact:true}).click();
  const dialog=p.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
  const zoom=dialog.getByRole('button',{name:'Показать Россию',exact:true});
  await zoom.waitFor();assert.ok(await zoom.evaluate(centerHit));
  const trigger=dialog.getByRole('button',{name:'Показать партнёров (2)',exact:true});
  const list=dialog.getByRole('group',{name:'Список подтверждённых СТО'});
  const search=list.getByRole('searchbox',{name:'Поиск по названию'});
  await trigger.press('Enter');await search.waitFor();
  assert.equal(await search.evaluate(active),true);
  assert.equal(await zoom.isVisible(),false);
  assert.equal(await dialog.locator('.tr-network-marker').count(),0);
  await search.fill('Север');const row=list.getByRole('button',{name:north.name,exact:true});await row.focus();
  for(let n=0;n<6;n++){
   await p.keyboard.press('Tab');
   assert.equal(await p.evaluate(()=>!!document.activeElement?.closest('.tr-network-dialog')&&!document.activeElement.matches('.tr-network-marker,.tr-network-zoom button,.tr-network-viewport')),true);
  }
  await row.focus();await refresh([other]);
  await list.getByText('СТО с таким названием не найдены.').waitFor();
  assert.equal(await search.evaluate(active),true);
  assert.equal(await search.inputValue(),'Север');
  if(out)await p.screenshot({path:out+'/directory-'+width+'.png'});
  await refresh([north,other]);await row.waitFor();
  await row.press('Enter');
  const action=dialog.getByRole('link',{name:'Войти для выбора сервиса',exact:true});
  const revised='Север Дизель Плюс';await action.focus();
  await refresh([{...north,name:revised},other]);
  await dialog.getByText(revised,{exact:true}).waitFor();
  assert.equal(await action.evaluate(active),true);
  assert.equal(await action.getAttribute('href'),'#/explore/sto/'+north.id);
  await dialog.getByRole('button',{name:'Скрыть карточку',exact:true}).press('Enter');
  await search.waitFor();assert.equal(await search.inputValue(),'Север');
  await list.getByRole('button',{name:'Скрыть список СТО',exact:true}).press('Enter');
  await trigger.waitFor();
  await p.waitForFunction(()=>document.activeElement?.classList.contains('tr-network-list-trigger'));
  await zoom.waitFor();assert.ok(await zoom.evaluate(centerHit));
  assert.ok(await dialog.locator('.tr-network-marker').count()>0);
  assert.deepEqual(errors,[]);
  console.log('PASS public map directory',width,height);
 }finally{await c.close();}
}));}finally{await browser.close();}
