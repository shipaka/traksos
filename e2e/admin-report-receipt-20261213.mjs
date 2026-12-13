import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {setup} from '../server/test/helpers.ts';

const rev=process.env.TRAKSOS_BUILD_REV||'qa1136-receipt',base='http://127.0.0.1:18563',endpoint='/api/admin/developer-reports';
const root=resolve(process.env.TRAKSOS_WEB_DIST??'web/dist');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const t=await setup();
const admin=await t.login('+79990000001');
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM||undefined});
try{
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const sent=[],reads=[],unexpected=[],errors=[];
  let outcome='lost-after-commit';
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','synthetic-only');localStorage.setItem('traksos.mode','admin');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),p=u.pathname,method=q.method();
    if(u.origin!==base)return r.abort();
    if(p==='/api/auth/realtime-ticket'&&method==='POST')return r.fulfill({json:{ticket:'fixture-only'}});
    if(p==='/api/me')return r.fulfill({json:{id:admin.id,name:'Учебный администратор',roles:['admin']}});
    if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
    if(p===endpoint||p.startsWith(endpoint+'/receipts/')){
     const body=method==='POST'?q.postDataJSON():undefined;
     if(method==='POST'){
      sent.push(body);
      if(outcome==='lost-before-commit'){outcome='normal';return r.fulfill({status:503,json:{error:'fixture_no_write'}});}
     }else reads.push(p+u.search);
     const result=await t.api(method,p+u.search,body,admin.token);
     if(method==='POST'&&outcome==='lost-after-commit'){
       outcome='normal';return r.fulfill({status:503,json:{error:'fixture_reply_lost'}});
     }
     return r.fulfill({status:result.status,json:result.body});
    }
    if(method!=='GET'){unexpected.push(p);return r.abort();}
    if(p.startsWith('/api/'))return r.fulfill({json:[]});
    const path=resolve(root,p==='/'?'index.html':'.'+p);
    if(!path.startsWith(root+'/'))return r.abort();
    try{await fs.access(path);return r.fulfill({path,contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:''});}
   });
   const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
   const text=p.getByRole('textbox',{name:'Что не работает?',exact:true});
   const phone=p.getByRole('textbox',{name:'Телефон (необязательно)',exact:true});
   const submit=p.getByRole('button',{name:'Создать обращение разработчику',exact:true});
   const retry=p.getByRole('button',{name:'Повторить исходное обращение',exact:true});
   const check=p.getByRole('button',{name:'Проверить квитанцию',exact:true});
   const message='Синтетическое замечание о кабинете '+width;
   const safePhone='+79995550123';
   await p.goto(base+'/#/admin/section/access',{waitUntil:'domcontentloaded'});
   await text.fill(message);await phone.fill(safePhone);await submit.click();
   await check.waitFor();assert.ok(await retry.isDisabled());
   assert.equal(sent.length,1);
   const item=await p.evaluate(()=>Object.entries(sessionStorage).filter(([k])=>k.startsWith('traksos.devReport.pending:')));
   assert.equal(item.length,1);const meta=JSON.parse(item[0][1]);
   assert.deepEqual(Object.keys(meta).sort(),['fingerprint','requestId']);
   assert.equal(meta.requestId,sent[0].requestId);assert.ok(!item[0][1].includes(message)&&!item[0][1].includes(safePhone));
   await p.reload({waitUntil:'domcontentloaded'});await check.waitFor();
   assert.equal(await text.inputValue(),'');assert.equal(await phone.inputValue(),'');
   assert.equal(sent.length,1);await check.click();
   const confirmed=p.getByText(/Внутреннее обращение № .* сохранено в очереди/);await confirmed.waitFor();
   assert.equal(sent.length,1);
   assert.ok(reads.includes(endpoint+'/receipts/'+meta.requestId));
   await p.getByRole('button',{name:'Найти отправленное обращение',exact:true}).click();
   await p.getByText('Обращение найдено по точному номеру.',{exact:true}).waitFor();
   const first=await t.db.one('select count(*)::int n from admin_developer_reports where details=$1',[message]);
   assert.equal(first?.n,1);
   if(process.env.QA_REVIEW_CAPTURE==='1'&&[390,1440].includes(width)){
    await fs.mkdir('shots',{recursive:true});await p.screenshot({path:'shots/'+width+'-receipt.png'});
   }

   outcome='lost-before-commit';const second=message+' другой учебный случай';
   await text.fill(second);await submit.click();await check.waitFor();assert.ok(await retry.isDisabled());
   await check.click();await p.getByText(/Квитанции пока нет/).waitFor();
   await text.fill('Изменённый текст не должен отправиться');await retry.click();
   await p.getByText(/Для повтора укажите прежние/).waitFor();assert.equal(sent.length,2);
   await text.fill(second);await retry.click();await confirmed.waitFor();
   assert.equal(sent.length,3);assert.equal(sent[1].requestId,sent[2].requestId);
   assert.equal((await t.db.one('select count(*)::int n from admin_developer_reports where details=$1',[second]))?.n,1);
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   console.log('PASS',width,'lost reply / F5 / metadata only / exact lookup / empty receipt / same operation');
  }finally{await c.close();}
 }
}finally{await b.close();await t.close();}
