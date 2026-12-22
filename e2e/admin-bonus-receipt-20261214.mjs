import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {setup,TEST_DB} from '../server/test/helpers.ts';

const db=new URL(TEST_DB);
assert.ok(['127.0.0.1','localhost','[::1]'].includes(db.hostname)&&/^\/traksos_test(?:[_-][a-zA-Z0-9_-]+)?$/.test(db.pathname),'disposable test database required');
const base='http://127.0.0.1:18564',root=resolve(process.env.TRAKSOS_WEB_DIST??'web/dist');
const rev=process.env.TRAKSOS_BUILD_REV||'qa432-bonus-receipt';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const t=await setup();
const admin=await t.login('+79990000001'),client=await t.login('+79995550123');
const card='/api/admin/users/'+client.id,endpoint=card+'/bonus';
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM||undefined});
try{
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const sent=[],reads=[],unexpected=[],errors=[];
  let outcome='lost-after-commit',failReceipt=true;
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','synthetic-only');localStorage.setItem('traksos.mode','admin');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),p=u.pathname,method=q.method();
    if(u.origin!==base)return r.abort();
    if(p==='/api/auth/realtime-ticket'&&method==='POST')return r.fulfill({json:{ticket:'fixture-only'}});
    if(p==='/api/me')return r.fulfill({json:{id:admin.id,name:'Учебный администратор',roles:['admin']}});
    if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
    if(p===card&&method==='GET'){
      const res=await t.api('GET',p,undefined,admin.token);return r.fulfill({status:res.status,json:res.body});
    }
    if(p===endpoint&&method==='POST'){
      const body=q.postDataJSON();sent.push(body);
      if(outcome==='lost-before-commit'){outcome='normal';return r.fulfill({status:503,json:{error:'fixture_no_write'}});}
      const res=await t.api('POST',p,body,admin.token);
      assert.equal(res.status,200);
      if(outcome==='lost-after-commit'){outcome='normal';return r.fulfill({status:503,json:{error:'fixture_reply_lost'}});}
      return r.fulfill({status:res.status,json:res.body});
    }
    if(p.startsWith(endpoint+'/receipts/')&&method==='GET'){
      reads.push(p);
      if(failReceipt){failReceipt=false;return r.fulfill({status:503,json:{error:'fixture_read_lost'}});}
      const res=await t.api('GET',p,undefined,admin.token);return r.fulfill({status:res.status,json:res.body});
    }
    if(method!=='GET'){unexpected.push(p);return r.abort();}
    if(p.startsWith('/api/'))return r.fulfill({json:[]});
    const path=resolve(root,p==='/'?'index.html':'.'+p);
    if(!path.startsWith(root+'/'))return r.abort();
    try{await fs.access(path);return r.fulfill({path,contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:''});}
   });
   const p=await c.newPage();p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(String(e)));
   p.on('dialog',d=>d.accept());
   const amount=p.getByPlaceholder('Сумма, ₽',{exact:true}),reason=p.getByPlaceholder('За что: первый заказ, извинения за ожидание…',{exact:true});
   const submit=p.getByRole('button',{name:'Начислить',exact:true}),retry=p.getByRole('button',{name:'Повторить начисление',exact:true}),check=p.getByRole('button',{name:'Проверить квитанцию',exact:true});
   const count=async(note)=> (await t.db.one('select count(*)::int n from bonus_entries where user_id=$1 and note=$2',[client.id,note]))?.n;
   const cleared=()=>p.waitForFunction(()=>!Object.keys(sessionStorage).some(k=>k.startsWith('traksos.adminBonus.pending:')));
   const confirmed=p.getByText('Операция подтверждена сервером.',{exact:true});
   const nextCardRead=()=>p.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===card&&r.ok());
   const message='Синтетическое начисление '+width;
   await p.goto(base+'/#/admin/user/'+client.id,{waitUntil:'domcontentloaded'});
   await amount.fill('100');await reason.fill(message);await submit.click();
   await p.getByText('Не удалось проверить квитанцию. Повторите только чтение.',{exact:true}).waitFor();
   assert.equal(sent.length,1);assert.equal(await count(message),1);assert.ok(await retry.isDisabled());
   const stored=await p.evaluate(()=>Object.entries(sessionStorage).filter(([k])=>k.startsWith('traksos.adminBonus.pending:')));
   assert.equal(stored.length,1);
   const meta=JSON.parse(stored[0][1]);assert.deepEqual(Object.keys(meta).sort(),['fingerprint','requestId']);
   assert.equal(meta.requestId,sent[0].requestId);assert.ok(!stored[0][1].includes(message));
   await p.reload({waitUntil:'domcontentloaded'});await check.waitFor();
   assert.equal(await amount.inputValue(),'');assert.equal(await reason.inputValue(),'');assert.equal(sent.length,1);
   const afterReceipt=nextCardRead();
   await check.click();await cleared();await afterReceipt;await submit.waitFor();
   await confirmed.waitFor();
   await p.getByText(message,{exact:false}).first().waitFor();
   assert.equal(sent.length,1);assert.ok(reads.includes(endpoint+'/receipts/'+meta.requestId));assert.equal(await count(message),1);
   outcome='lost-before-commit';const second=message+' другой случай';
   await amount.fill('100');await reason.fill(second);await submit.click();
   await p.getByText(/Квитанции пока нет/).waitFor();
   await reason.fill('Иное намерение');await retry.click();
   await p.getByText('Для повтора укажите ту же сумму, направление и причину.',{exact:true}).waitFor();
   assert.equal(sent.length,2);assert.equal(await count(second),0);
   const afterRetry=nextCardRead();
   await reason.fill(second);await retry.click();await cleared();await afterRetry;await submit.waitFor();
   await confirmed.waitFor();
   assert.equal(sent.length,3);assert.equal(sent[1].requestId,sent[2].requestId);assert.equal(await count(second),1);
   const afterNewGrant=nextCardRead();
   await amount.fill('100');await reason.fill(second);await submit.click();await cleared();await afterNewGrant;await submit.waitFor();
   await confirmed.waitFor();
   assert.equal(sent.length,4);assert.notEqual(sent[2].requestId,sent[3].requestId);assert.equal(await count(second),2);
   await p.goto(base+'/#/admin/user/'+admin.id,{waitUntil:'domcontentloaded'});
   await p.getByText('Карточка пользователя получена не полностью. Действия недоступны.',{exact:true}).waitFor();
   assert.equal(await confirmed.count(),0,'Confirmation leaked to another target');
   await p.goto(base+'/#/admin/user/'+client.id,{waitUntil:'domcontentloaded'});
   await submit.waitFor();
   assert.equal(await confirmed.count(),0,'Old confirmation leaked across target scope');
   assert.equal(sent.length,4);
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   console.log('PASS QA24H-32-02',width,height,'lost after commit / F5 / same-key retry / new grant');
  }finally{await c.close();}
 }
}finally{await b.close();await t.close();}
