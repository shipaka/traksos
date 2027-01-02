import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';

const base='http://before-departure-fixture.invalid';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve('web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const id='1973e4af-1d9e-4e16-b263-1e0a849937fd',viewer='b650435d-d62b-4c12-90c0-270f44244721';
const app=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
try{
 for(const [width,height] of [[320,568],[390,844],[1440,900]]){
  const c=await app.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const writes=[],errors=[],requests=[],partModes=[];
  let waitStartedAt=null,partMode=null,waitMinutes=0;
  let status='accepted',you='performer',assignee=viewer,canonicalId=id,role='master';
  let service='electric',towPhotoFailure=true,towPhotoReads=0;
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','fixture-only');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),p=u.pathname;
    if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&p==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
    if(q.method()==='POST'&&p==='/api/orders/'+id+'/part'&&service==='electric'&&['arrived','working'].includes(status)){
     const body=q.postDataJSON();partModes.push(body);
     if(body.mode==='wait'&&!waitStartedAt){waitStartedAt=new Date(Date.now()-30000).toISOString();partMode='wait';}
     else if(body.mode==='resume'&&waitStartedAt){waitStartedAt=null;waitMinutes+=1;}
     else{writes.push(p);return r.abort();}
     return r.fulfill({json:{id,status,waitStartedAt,partMode,waitMinutes}});
    }
    if(q.method()!=='GET'){writes.push(p);return r.abort();}
    if(p==='/api/me')return r.fulfill({json:{id:viewer,name:'Учебный мастер',roles:[role],performer:{kind:'master',line_status:'online'}}});
    if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:'fixture'}});
    if(p==='/api/orders/'+id){
     requests.push(p);
     return r.fulfill({json:{id:canonicalId,number:54321,service,you,status,statusLabel:'Фикстура · '+status,events:[],actions:[],
      waitStartedAt,partMode,waitMinutes,waitRate:60000,
      arrivedAt:['arrived','working','cancelled'].includes(status)?new Date(Date.now()-600000).toISOString():null,
      workStartedAt:status==='working'?new Date(Date.now()-540000).toISOString():null,
      paymentMethod:service==='consult'?'invoice':'cash',performer:status==='awaiting_owner'?null:{id:assignee,kind:service==='tow'?'tow':'master',name:'Учебный мастер'},ownerNote:status==='awaiting_owner'?'Учебное согласование':null,
      createdAt:new Date().toISOString(),acceptedAt:status==='awaiting_owner'?null:new Date().toISOString(),address:service==='consult'?null:'Учебная улица, дом '+ '7'.repeat(70),
      description:'Не заводится WDB9634031L123456. '+ 'ТЕСТ'.repeat(90),vehicle:{brand:'КамАЗ',model:'5490',year:2020,vin:'WDB9634031L123456',plate:'ФИКСТУРА-НОМЕР'},
      site:service==='consult'?null:{when:'time',time:'19:45'},estimate:service==='consult'?{callOut:150000,hour:null,zoneName:'По телефону'}:{zoneName:'Учебный район',...(status==='awaiting_owner'?{callOut:1200000,hour:300000}:{})},money:{callOut:service==='consult'?150000:status==='awaiting_owner'?1200000:0,work:0,fee:0,total:service==='consult'?150000:status==='awaiting_owner'?1200000:0}}});
    }
    if(p==='/api/orders/'+id+'/photos'&&service==='tow'){
     towPhotoReads++;
     return towPhotoFailure?r.fulfill({status:503,json:{error:'fixture_only'}}):r.fulfill({json:[]});
    }
    if(p.startsWith('/api/'))return r.fulfill({json:[]});
    for(const dir of [root,assets]){
     const f=resolve(dir,p==='/'?'index.html':'.'+p);if(!f.startsWith(dir+'/'))continue;
     try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   const p=await c.newPage();p.on('pageerror',e=>errors.push(String(e)));
   const card=p.getByRole('region',{name:'Перед выездом',exact:true});
   const read=async()=>{const n=requests.length;await p.goto(base+'/#/order/'+id);await p.reload();
    await p.getByRole('heading',{name:'№54321 · Электрик',exact:true}).waitFor();assert.ok(requests.length>n);};
   await read();
   await p.getByRole('region',{name:'Передача GPS при выезде',exact:true}).waitFor();
   assert.match(await card.innerText(),/Учебная улица/);
   assert.match(await card.innerText(),/КамАЗ 5490 2020/);
   assert.match(await card.innerText(),/VIN скрыт/);
   assert.match(await card.innerText(),/Время прибытия не подтверждено/);
   assert.doesNotMatch(await card.innerText(),/WDB9634031L123456|ФИКСТУРА-НОМЕР|19:45/);
   assert.equal(await card.locator('button,a,input').count(),0);
   assert.ok(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1));
   status='en_route';await read();assert.equal(await card.count(),0);
   status='accepted';assignee='another-user';await read();assert.equal(await card.count(),0);
   assignee=viewer;canonicalId='adjacent-order';await read();assert.equal(await card.count(),0);
   canonicalId=id;you='client';role='client';await read();assert.equal(await card.count(),0);
   status='awaiting_owner';await read();
   await p.getByText('Водитель просит подтвердить заказ',{exact:true}).waitFor();
   const calc=p.locator('.card').filter({has:p.getByText('Предварительный расчёт',{exact:true})});
   await calc.getByText('Предварительная стоимость выезда',{exact:true}).waitFor();
   assert.match(await calc.innerText(),/12\s*000 ₽/);
   await calc.getByText('Исполнитель ещё не выбран. Подтверждение заявки не означает оплату или согласование итоговой стоимости работ.',{exact:true}).waitFor();
   assert.equal(await calc.getByText('Цена',{exact:true}).count(),0);
   console.log('PASS awaiting owner estimate separate from confirmed payment',width,height);
   service='consult';
   const consultHeading=p.getByRole('heading',{name:'№54321 · Консультация по телефону',exact:true});
   const reloadConsult=async()=>{const n=requests.length;await p.reload();await consultHeading.waitFor();assert.ok(requests.length>n);};
   await reloadConsult();
   const approval=p.locator('.card').filter({has:p.getByText('Водитель просит подтвердить заказ',{exact:true})});
   assert.match(await approval.innerText(),/Фиксированная стоимость консультации\s+1\s*500 ₽/);
   await p.getByText('Ждём решения владельца. Поиск ещё не запущен.',{exact:true}).waitFor();
   assert.equal(await p.getByText('Мастер на связи',{exact:true}).count(),0);
   assert.equal(await p.getByRole('button',{name:/^Нужен выезд/}).count(),0);
   status='accepted';await reloadConsult();
   await p.getByText('Мастер на связи',{exact:true}).waitFor();
   await p.getByRole('button',{name:/^Нужен выезд/}).waitFor();
   you='performer';role='master';await reloadConsult();
   await p.getByText('Консультация по телефону · без выезда',{exact:true}).waitFor();
   await p.getByRole('button',{name:'Завершить консультацию',exact:true}).waitFor();
   assert.equal(await p.getByRole('region',{name:'Передача GPS при выезде',exact:true}).count(),0);
   assert.equal(await p.getByRole('button',{name:'Выехал',exact:true}).count(),0);
   console.log('PASS consultation pending approval and no trip controls',width,height);
   you='client';role='client';
   service='electric';status='working';await read();
   const stages=p.getByRole('region',{name:'Этапы выполнения заявки',exact:true});
   const statusPill=p.locator('main > .between > span.pill');
   const assertActive=async()=>{await stages.getByRole('heading',{name:'Работа выполняется',exact:true}).waitFor();
    await statusPill.filter({hasText:/^Фикстура · working$/}).waitFor();
    assert.equal(await stages.getByText('Пауза',{exact:true}).count(),0);};
   const assertWaiting=async(heading)=>{await stages.getByRole('heading',{name:heading,exact:true}).waitFor();
    await statusPill.filter({hasText:/^Ожидание запчасти$/}).waitFor();
    await stages.getByText('Пауза',{exact:true}).waitFor();};
   const beginWait=async()=>{const card=p.locator('details').filter({hasText:'Нужна запчасть, которой нет у мастера?'});
    await card.locator('summary').click();await card.getByRole('button',{name:/^Мастер ждёт/}).click();};
   await assertActive();
   const progress=await stages.getByRole('progressbar').getAttribute('aria-valuenow');
   await beginWait();await assertWaiting('Ожидание запчасти · работа на паузе');
   await p.locator('.card.flat').getByText('Ожидание запчасти · работа на паузе',{exact:true}).waitFor();
   assert.equal(await stages.getByRole('progressbar').getAttribute('aria-valuenow'),progress);
   you='performer';role='master';await read();await assertWaiting('Ожидание запчасти · работа на паузе');
   await p.getByRole('button',{name:'Запчасть на месте — продолжаем',exact:true}).click();
   await assertActive();
   assert.equal(partMode,'wait');assert.equal(waitStartedAt,null);assert.equal(waitMinutes,1);
   you='client';role='client';await read();await assertActive();
   status='arrived';await read();await stages.getByRole('heading',{name:'Исполнитель на месте',exact:true}).waitFor();
   await beginWait();await assertWaiting('Ожидание запчасти на месте');
   status='cancelled';await read();await stages.getByRole('heading',{name:'Заявка отменена',exact:true}).waitFor();
   await statusPill.filter({hasText:/^Фикстура · cancelled$/}).waitFor();
   assert.equal(await stages.getByText('Пауза',{exact:true}).count(),0);
   assert.equal(await p.getByRole('button',{name:'Запчасть на месте — продолжаем',exact:true}).count(),0);
   assert.deepEqual(partModes,[{mode:'wait'},{mode:'resume'},{mode:'wait'}]);
   console.log('PASS part waiting status reflects confirmed interval, resume and terminal state',width,height);
   waitStartedAt=null;partMode=null;waitMinutes=0;
   service='tow';status='accepted';
   await p.reload();
   await p.getByRole('heading',{name:'№54321 · Эвакуатор',exact:true}).waitFor();
   const galleryError=p.getByRole('alert',{name:'Ошибка загрузки фотографий заявки'});
   await galleryError.waitFor();
   await galleryError.getByText('Не удалось проверить наличие фотографий. Проверьте соединение и повторите запрос.',{exact:true}).waitFor();
   assert.equal(await galleryError.getByText(/Снимки в заявке не удалены/).count(),0);
   towPhotoFailure=false;const beforeRetry=towPhotoReads;
   await galleryError.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
   const gallery=p.getByRole('region',{name:'Фотографии эвакуации',exact:true});
   await gallery.getByText('В заявке пока нет фотографий.',{exact:true}).waitFor();
   await gallery.getByText('Этап съёмки и приёмку машины фотографии сами по себе не подтверждают.',{exact:true}).waitFor();
   assert.equal(towPhotoReads,beforeRetry+1);
   assert.equal(await p.getByRole('heading',{name:'Фотографии ремонта',exact:true}).count(),0);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS tow order photo metadata failure and empty are not acceptance',width,height);
   console.log(width,height,'assigned-only pre-departure summary, no writes');
  }finally{await c.close();}
 }
}finally{await app.close();}
