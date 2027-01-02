import assert from 'node:assert/strict';

// Only the synthetic owner fixture installs these routes. All other writes
// remain blocked and are counted by the parent fixture.
export async function verifyOwnerDecision({open, base, id, width, height}) {
  const f = await open(width,height);
  const p = f.page, orderId=id(979), path='/api/orders/'+orderId;
  p.setDefaultTimeout(20000);
  const matches = endpoint => u => u.origin===base && u.pathname===endpoint;
  const writes=[];
  const approve=p.getByRole('button',{name:'Подтвердить',exact:true});
  const reject=p.getByRole('button',{name:'Отклонить',exact:true});
  const reason=p.getByRole('textbox',{name:'Причина отказа',exact:true});
  let status='awaiting_owner', reads=0, queueReads=0, failQueue=false;
  const pending={id:orderId,number:979,service:'consult',amount:150000,driver_name:'Учебный водитель'};
  const detail=()=>({...pending,status,you:'client',actions:[],events:[],performer:null,
    statusLabel:status==='cancelled'?'Отменена':'На согласовании',paymentMethod:'invoice',
    createdAt:'2026-12-30T12:00:00Z',estimate:{callOut:150000},money:{callOut:150000,fee:0,total:150000,work:0}});
  let unblock, started;
  const gate=new Promise(r=>{unblock=r;});
  const sent=new Promise(r=>{started=r;});
  try {
    await p.route(u=>u.origin===base && u.pathname.startsWith(path+'/'),r=>r.request().method()==='GET'?r.fulfill({json:[]}):r.fallback());
    await p.route(matches(path),route=>{
      if(route.request().method()!=='GET')return route.fallback();
      reads++;
      return route.fulfill({json:detail()});
    });
    await p.route(matches('/api/fleet'),route=>{
      if(route.request().method()!=='GET')return route.fallback();
      queueReads++;
      if(failQueue)return route.fulfill({status:503,json:{message:'Сбой обновления'}});
      return route.fulfill({json:{pending:status==='awaiting_owner'?[pending]:[],cars:[],company:{},settings:{mode:'approve',allow:{}}}});
    });
    await p.route(matches(path+'/owner-decision'),async route=>{
      if(route.request().method()!=='POST')return route.fallback();
      writes.push(route.request().postDataJSON());
      if(writes.length===1){
        started();
        await gate;
        return route.fulfill({status:503,json:{message:'Нет ответа'}});
      }
      status='cancelled';
      if(writes.length===2)return route.fulfill({status:409,json:{error:'bad_status',message:'Решение принято в другом окне'}});
      if(writes.length===3){
        failQueue=true;
        return route.fulfill({status:503,json:{message:'Ответ потерян после записи'}});
      }
      return route.abort();
    });
    await p.goto(base+'/#/order/'+orderId);
    await p.waitForLoadState('networkidle');
    await reason.fill('  Сначала позвоните  ');
    assert.equal(await reason.getAttribute('maxlength'),'300');
    const before=reads;
    await reject.evaluate(button=>{button.click();button.click();});
    await Promise.race([sent,p.waitForTimeout(5000).then(()=>{throw Error('Missing decision POST');})]);
    assert.ok(await approve.isDisabled() && await reject.isDisabled());
    assert.deepEqual(writes,[{approve:false,reason:'Сначала позвоните'}]);
    const reloaded=p.waitForResponse(r=>new URL(r.url()).pathname===path && r.request().method()==='GET');
    unblock();
    await reloaded;
    await p.locator('input[aria-label="Причина отказа"]:enabled').waitFor();
    assert.ok(reads>before);
    assert.equal((await reason.inputValue()).trim(),'Сначала позвоните');
    await f.shot('decision-retry');
    await approve.click();
    await p.getByRole('region',{name:'Расчёт отменённой заявки'}).waitFor();
    assert.equal(await approve.count(),0);
    assert.deepEqual(writes[1],{approve:true});
    status='awaiting_owner';
    await p.goto(base+'/#/fleet');
    await p.getByText(/Фиксированная стоимость консультации/).first().waitFor();
    const beforeQueue=queueReads;
    await reject.click();
    const retry=p.getByRole('button',{name:'Повторить загрузку очереди'});
    await retry.waitFor();
    assert.ok(queueReads>beforeQueue);
    assert.ok(await approve.isDisabled() && await reject.isDisabled());
    await f.shot('decision-queue-unavailable');
    failQueue=false;
    await retry.click();
    await p.getByRole('heading',{name:'Ожидают подтверждения'}).waitFor({state:'detached'});
    assert.equal(await reject.count(),0);
    assert.deepEqual(writes,[{approve:false,reason:'Сначала позвоните'},{approve:true},{approve:false}]);
    assert.deepEqual(f.writes,[]);
    assert.deepEqual(f.errors,[]);
    console.log('PASS owner decision readback, duplicate tap, 503, 409, queue retry',width,height);
  }catch(e){console.error({width,reads,queueReads,errors:f.errors,writes});throw e;}
  finally{unblock();await f.ctx.close();}
}
