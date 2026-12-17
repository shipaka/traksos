import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://booking-invoice-qa.invalid',rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-booking-readback',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const id='31b40000-0000-4000-8000-000000000323',api='/api/bookings/'+id,number=73123;
const hold=()=>{let go;return {p:new Promise(r=>go=r),go:()=>go()}};

try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900],[390,845]])await Promise.all(['owner','driver'].map(async who=>{
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900&&height!==845?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);
 const writes=[],reads=[],unknown=[],errors=[],sockets=[];
 let status='invoiced',shape='ok',write='ok',holdPost=null,enterPost=null,holdGet=null,enterGet=null;
 let question=null,savedAnswer=null,answerWrites=[],dropAnswerReceipt=false;
 const noms={invoiced:'Выставлен счёт',closed:'Работы подтверждены',disputed:'Спор по работам',clarify:'Нужно уточнение',new:'Запрос отправлен'};
 const data=()=>({id,number,status,statusName:noms[status],clarifyQ:question,clientAnswer:savedAnswer,mine:false,center:{name:'Учебный сервис',address:'Учебный проезд, 1'},needName:'Ремонт',vehicle:{brand:'Scania',model:'R450',plate:'У000УУ00'},whenDay:'2026-12-13',whenTime:'14:00',arrival:'self',works:['Диагностика','Электрика'],notes:shape==='null'?null:[],amount:250000,feeBaseAmount:250000,partsAmount:10000,clientFee:12500,clientFeePct:5,discount:0,toPay:272500,paymentStatus:'partial',reviewStars:null});
 p.on('pageerror',e=>errors.push(String(e)));
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-booking-only');});
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
    if(q.method()==='POST'&&a===api+'/answer'){
      const body=q.postDataJSON();
      answerWrites.push(body);
      if(status!=='clarify'||body.expectedQuestion!==question)
        return r.fulfill({status:409,json:{error:'clarification_changed',message:'СТО изменило вопрос'}});
      status='new';savedAnswer=body.text.trim();
      if(dropAnswerReceipt)return r.fulfill({status:503,json:{error:'fixture_only'}});
      return ok(data());
    }
    if(q.method()==='POST'&&a===api+'/confirm'){
      const body=q.postDataJSON(),original=status;writes.push({body,original,write});
      if(original!=='invoiced')return r.fulfill({status:409,json:{error:'fixture_only',message:'Учебная заявка уже обработана'}});
      status=body.agree?'closed':'disputed';
      if(holdPost){enterPost.go();await holdPost.p;}
      if(write==='lost')return r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный ответ потерян'}});
      return ok({...data(),reviewStars:body.stars??null});
    }
    if(q.method()!=='GET'){unknown.push(a);return r.abort();}
    if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
    if(a==='/api/me')return ok({id:'qa-'+who,name:'Учебный участник',roles:who==='owner'?['client']:['client','driver'],owner_id:who==='driver'?'qa-fleet':null});
    if(a===api){
      const snapshot=data();reads.push({status,shape});if(holdGet){const gate=holdGet;holdGet=null;enterGet.go();await gate.p;}
      return ok(snapshot);
    }
    if(a.startsWith('/api/'))return ok([]);
    const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{return r.fulfill({status:404});}
  });
  const href=base+'/#/booking/'+id,invoice=p.getByText('Счёт за ремонт · сверьте работы',{exact:true});
  const allGood=p.getByRole('button',{name:'Всё верно',exact:true});
  const confirm=p.getByRole('button',{name:'Подтвердить работы',exact:true});
  const disagree=p.getByRole('button',{name:'Не согласен',exact:true});
  const dispute=p.getByRole('button',{name:'Открыть спор',exact:true});
  const paymentPart=p.getByText(/Часть оплаты получена/);
  const review=p.getByPlaceholder('Что понравилось или нет — по желанию');
  const issueText=p.getByPlaceholder(/Что не так: каких работ/);
  const focus=()=>p.evaluate(()=>{const e=document.activeElement;return {tag:e?.tagName,text:e===document.body?'BODY':e?.textContent?.trim().slice(0,100),place:e?.getAttribute('placeholder')};});
  const shot=label=>process.env.QA_SHOTS&&([320,1440].includes(width)&&who==='owner')?p.screenshot({path:process.env.QA_SHOTS+'/'+who+'-'+width+'-'+label+'.png'}):Promise.resolve();
  const sockReady=async(prev=0)=>{for(let i=0;i<100&&sockets.length<=prev;i++)await p.waitForTimeout(50);if(sockets.length<=prev)throw Error('socket unavailable');};
  const open=async(initial='invoiced')=>{const previousSockets=sockets.length;status=initial;shape='ok';write='ok';if(p.url()===href)await p.reload();else await p.goto(href);if(initial==='invoiced')await invoice.waitFor();await sockReady(previousSockets);};
  const retry=p.getByRole('button',{name:'Проверить запись без повтора'});
  const receipt=p.locator('.banner').filter({hasText:'Работы подтверждены'});
  const focused=loc=>loc.evaluate(e=>document.activeElement===e);
  await open();assert.equal(await paymentPart.count(),1);
  assert.equal(await p.getByText('Полная сумма счёта',{exact:true}).count(),1);
  await allGood.press('Enter');await confirm.waitFor();
  assert.equal(await review.isDisabled(),true);
  assert.equal(await review.getAttribute('maxlength'),'1000');
  await p.getByRole('button',{name:'2 из 5'}).click();
  await review.fill('Отдельный черновик отзыва');
  await disagree.click();await dispute.waitFor();
  assert.equal(await issueText.inputValue(),'');
  assert.equal(await issueText.getAttribute('maxlength'),'1000');
  await issueText.fill('нет');assert.equal(await dispute.isDisabled(),true);
  await issueText.fill('Отдельное возражение по счёту');
  await p.getByRole('button',{name:'Назад',exact:true}).click();
  await allGood.click();await confirm.waitFor();
  assert.equal(await review.inputValue(),'Отдельный черновик отзыва');
  await disagree.click();await dispute.waitFor();
  assert.equal(await issueText.inputValue(),'Отдельное возражение по счёту');
  await p.getByRole('button',{name:'Назад',exact:true}).click();
  await allGood.press('Enter');await confirm.waitFor();
  assert.equal(writes.length,0);
  assert.equal((await focus()).text,'Оцените сервис · необязательно');
  await p.getByRole('button',{name:'2 из 5'}).click();await review.fill('Первый вариант оценки');
  holdPost=hold();enterPost=hold();
  const click=confirm.press('Enter');await Promise.race([enterPost.p,p.waitForTimeout(7000).then(()=>{throw Error('no confirm request');})]);await click;
  assert.equal(await review.isDisabled(),true);
  assert.equal(await p.getByRole('button',{name:'5 из 5'}).isDisabled(),true);
  assert.equal(await confirm.isDisabled(),true);
  assert.equal(writes.at(-1).body.stars,2);
  holdPost.go();holdPost=null;
  await p.getByText(/ваша оценка ★★/).waitFor();
  assert.equal(await paymentPart.count(),1);
  assert.equal(await focused(receipt),true);await shot('partial-closed');

  await open();await disagree.press('Enter');await dispute.waitFor();
  assert.equal(await focused(issueText),true);
  await issueText.fill('Учебное возражение по счёту');
  await issueText.focus();const start=reads.length;
  sockets.at(-1).send(JSON.stringify({type:'booking',bookingId:'other-booking-qa',id:'other-booking-qa'}));
  await p.waitForTimeout(160);
  assert.equal(reads.length,start);assert.equal(await focused(issueText),true);
  holdGet=hold();const gate=holdGet;enterGet=hold();
  sockets.at(-1).send(JSON.stringify({type:'booking',bookingId:id,id}));
  await Promise.race([enterGet.p,p.waitForTimeout(7000).then(()=>{throw Error('no booking refresh');})]);
  assert.equal(await invoice.isVisible(),true);assert.equal(await focused(issueText),true);
  assert.equal(await dispute.isDisabled(),true);gate.go();
  await p.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Открыть спор'&&!b.disabled));
  assert.equal(reads.length,start+1);assert.equal(await issueText.inputValue(),'Учебное возражение по счёту');assert.equal(await focused(issueText),true);

  write='lost';const pre=reads.length,before=writes.length;
  holdGet=hold();const lostGate=holdGet;enterGet=hold();
  await dispute.press('Enter');
  await Promise.race([enterGet.p,p.waitForTimeout(7000).then(()=>{throw Error('no booking readback');})]);
  assert.equal(await dispute.isDisabled(),true);
  lostGate.go();const gotDispute=p.locator('.banner').filter({hasText:'Спор по работам'});await gotDispute.waitFor();
  assert.equal(reads.length,pre+1);assert.equal(writes.length,before+1);
  assert.equal(await focused(gotDispute),true);

  // A malformed readback after an applied write cannot unlock another POST.
  await open();await disagree.press('Enter');await issueText.fill('Учебный спор для ручной сверки');
  write='lost';shape='null';const preBad=writes.length;
  await dispute.press('Enter');await retry.waitFor();
  assert.equal(await focused(retry),true);assert.equal(await dispute.isDisabled(),true);
  assert.equal(writes.length,preBad+1);assert.equal(await invoice.isVisible(),true);
  shape='ok';await retry.press('Enter');await gotDispute.waitFor();assert.equal(writes.length,preBad+1);

  await open();const beforeReconnect=reads.length,oldSockets=sockets.length;
  status='closed';sockets.at(-1).close({code:1012,reason:'fixture reconnect'});
  await sockReady(oldSockets);await receipt.waitFor();
  assert.equal(reads.length,beforeReconnect+1);assert.equal(await invoice.count(),0);

  await open();shape='null';
  sockets.at(-1).send(JSON.stringify({type:'booking',bookingId:id,id}));
  await retry.waitFor();assert.equal(await invoice.isVisible(),true);assert.equal(await allGood.isDisabled(),true);
  assert.equal(await p.getByRole('heading',{name:'Не удалось открыть раздел',exact:true}).count(),0);
  shape='ok';await retry.press('Enter');
  await p.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Всё верно'&&!b.disabled));
  assert.equal(await retry.count(),0);
  // The actual booking screen may receive a newer question while the
  // customer is typing, or between a displayed question and a POST.
  question='Какой год выпуска?';
  await open('clarify');
  const field=p.getByPlaceholder('Ответ сервису'),answer=p.getByRole('button',{name:'Ответить',exact:true});
  await field.fill('2018');
  question='Какая модель блока?';
  sockets.at(-1).send(JSON.stringify({type:'booking',bookingId:id,id}));
  await p.getByText('Сервис уточняет: «'+question+'»',{exact:true}).waitFor();
  assert.equal(await field.inputValue(),'');
  assert.equal(await answer.isDisabled(),true);
  assert.deepEqual(answerWrites,[]);

  await field.fill('EBS');
  question='Какой код ошибки?'; // server changes without a new client snapshot
  await answer.press('Enter');
  await p.getByText('СТО изменило вопрос. Прочитайте новый вопрос и ответьте заново.',{exact:true}).waitFor();
  assert.equal(await field.inputValue(),'');
  assert.equal(await answer.isDisabled(),true);
  assert.equal(await p.getByText('Ответ отправлен',{exact:true}).count(),0);
  assert.deepEqual(answerWrites,[{text:'EBS',expectedQuestion:'Какая модель блока?'}]);

  await field.fill('SPN 123');
  dropAnswerReceipt=true; // committed write; client must only read back
  await answer.press('Enter');
  await p.getByText('Ответ отправлен',{exact:true}).waitFor();
  await p.getByText('SPN 123',{exact:false}).first().waitFor();
  assert.deepEqual(answerWrites,[{text:'EBS',expectedQuestion:'Какая модель блока?'},{text:'SPN 123',expectedQuestion:'Какой код ошибки?'}]);
  assert.equal(await answer.count(),0);
  assert.deepEqual(errors,[]);assert.deepEqual(unknown,[]);
  console.log('PASS booking receipt, stale gate, payment and focus',who,width,height);
 }catch(e){if(!p.isClosed())console.error(who,width,errors,reads,await p.locator('body').innerText().then(x=>x.slice(0,500)));throw e;}
 finally{holdPost?.go();holdGet?.go();await c.close();}
}));}finally{await browser.close();}
