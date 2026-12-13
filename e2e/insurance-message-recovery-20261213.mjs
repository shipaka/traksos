import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {mkdir} from 'node:fs/promises';
import {chromium,devices} from 'playwright';
const base='http://127.0.0.1:18570',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
const out=process.env.QA_LOG;if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const first='50000000-0000-4000-8000-000000000001',second='50000000-0000-4000-8000-000000000002';
const message='Учебные сведения по заявке с потерянным ответом';
const secondMessage='Другое учебное сообщение для повтора';
const created='2026-12-11T12:00:00Z';
try{for(const role of ['owner','insurer'])await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async([width,height])=>{
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage(), requests=[],unexpected=[],errors=[],saved=new Map();
 p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
 let lose='committed',failDetail=false;
 const identity=role==='owner'?'qa-owner':'qa-insurer';
 try{
  await c.addInitScript(({role})=>{localStorage.setItem('traksos.token','qa-insurance');localStorage.setItem('traksos.mode',role==='insurer'?'insurer':'client');localStorage.setItem('traksos.cookie','1');},{role});
  await c.routeWebSocket('**/ws?*',()=>{});
  await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
    if(q.method()==='POST'&&a==='/api/insurance/requests/'+first+'/messages'){
      const body=q.postDataJSON();requests.push(body);
      if(lose==='noncommitted'){lose='normal';return r.fulfill({status:503,json:{error:'fixture_precommit'}});}
      const row=saved.get(body.requestKey)??{id:saved.size+1,kind:'message',body:body.message,created_at:created,sender:'you',request_key:body.requestKey};
      saved.set(body.requestKey,row);
      if(lose==='committed'){lose='normal';failDetail=true;return r.fulfill({status:503,json:{error:'fixture_lost_reply'}});}
      return r.fulfill({json:row});
    }
    if(q.method()!=='GET'){unexpected.push(a);return r.abort();}
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
    if(a==='/api/me')return r.fulfill({json:{id:identity,name:'Учебный пользователь',roles:role==='owner'?['client','owner']:['insurer']}});
    const match=a.match(/^\/api\/insurance\/requests\/([^/]+)$/);
    if(match){
      const id=match[1];
      if(id===first&&failDetail)return r.fulfill({status:503,json:{error:'fixture_read_failed'}});
      return r.fulfill({json:{request:{id,owner_id:'qa-owner',assigned_to:'qa-insurer',status:'sent_to_partner',insurance_stage:'preparing',
        insurance_choice_id:null,brand:'Scania',model:id===first?'Учебная заявка А':'Учебная заявка Б',year:2019,plate:'А001АА78',
        agent_name:'Учебный агент',created_at:created,policy_expires_on:null},proposals:[],messages:id===first?[...saved.values()]:[],
        hasPolicy:false,isClient:role==='owner',isPartner:role==='insurer'}});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{
      try{return await r.fulfill({path:resolve('web/public','.'+a),contentType:mime[extname(path)]});}
      catch{return r.fulfill({status:404,body:''});}
    }
  });
  const clean=p.getByRole('button',{name:'Отправить сообщение',exact:true});
  const retry=p.getByRole('button',{name:'Повторить ту же отправку',exact:true});
  const editor=p.getByRole('textbox',{name:'Сообщение агенту / клиенту'});
  const meta=()=>p.evaluate(()=>Object.entries(sessionStorage).filter(([k])=>k.startsWith('traksos.insurance.message.pending:')));
  const go=id=>p.evaluate(id=>{location.hash='#/insurance/request/'+id;},id);
  await p.goto(base+'/#/insurance/request/'+first);
  await editor.fill(message);await clean.click();await p.getByText('Не удалось подтвердить актуальное состояние заявки',{exact:true}).waitFor();
  assert.equal(requests.length,1);assert.equal(saved.size,1);
  const items=await meta();assert.equal(items.length,1);
  const persisted=JSON.parse(items[0][1]);assert.deepEqual(Object.keys(persisted).sort(),['hash','key']);
  assert.match(persisted.hash,/^[a-f0-9]{64}$/);assert.ok(!items[0][1].includes(message));
  failDetail=false;
  await p.reload();
  await p.getByText('Отправка подтверждена в переписке.',{exact:true}).waitFor();
  assert.equal(requests.length,1);assert.equal(saved.size,1);assert.equal((await meta()).length,0);
  assert.notEqual(await editor.inputValue(),message);
  lose='noncommitted';await editor.fill(secondMessage);await clean.click();
  await p.getByText(/Ответ не подтверждён/).waitFor();
  await go(second);await clean.waitFor();assert.equal(await retry.count(),0);assert.equal(await editor.inputValue(),'');
  await go(first);await retry.waitFor();
  await p.reload();await retry.waitFor();assert.ok(await retry.isDisabled());
  if(out&&[390,1440].includes(width)){await retry.scrollIntoViewIfNeeded();await p.screenshot({path:out+'/insurance-'+role+'-'+width+'.png'});}
  await p.getByRole('button',{name:'Сверить переписку без отправки'}).click();await retry.waitFor();
  assert.equal(requests.length,2);
  await editor.fill('Другой текст, не должен уйти');await retry.click();
  await p.getByText('Для повтора укажите исходный текст. Изменённое сообщение не отправлено.').waitFor();
  assert.equal(requests.length,2);
  await editor.fill(secondMessage);await retry.click();
  await p.getByText('Отправка подтверждена в переписке.',{exact:true}).waitFor();
  assert.equal(requests.length,3);assert.equal(requests[1].requestKey,requests[2].requestKey);assert.equal(saved.size,2);
  assert.equal((await meta()).length,0);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS insurance message recovery',role,width,height);
 }finally{await c.close();}
}));}finally{await browser.close();}
