import { strict as assert } from 'node:assert';
import { readFile, mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = process.env.DIAGNOSTIC_QA_URL || 'http://127.0.0.1:8080';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname), 'Use disposable local test data only');
const token = await (async()=>{
  if(process.env.DIAGNOSTIC_QA_TOKEN) return process.env.DIAGNOSTIC_QA_TOKEN;
  const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({phone:'+79990000001',password:'TrakSOS-Test-2026!'})});
  assert.equal(r.status,200,'CI admin fixture');
  return (await r.json()).token;
})();
const id='12345678-4321-4000-8000-000000000053';
const date='2026-12-10T08:00:00.000Z';
const screenshotDir = process.env.DIAGNOSTIC_QA_SCREENSHOTS;
if(screenshotDir) await mkdir(screenshotDir,{recursive:true});
const browser=await chromium.launch(process.env.QA_CHROMIUM ? {executablePath:process.env.QA_CHROMIUM} : {});
try {
  for(const [width,height,zone,since,offset] of [
    [320,568,'Europe/Moscow','07:00','+03:00'],
    [390,844,'Asia/Yekaterinburg','05:00','+05:00'],
    [1440,900,'Europe/Moscow','07:00','+03:00'],
  ]){
    const p=await browser.newPage({viewport:{width,height},locale:'ru-RU',timezoneId:zone,reducedMotion:'reduce'});
    p.setDefaultTimeout(8000);
    const calls=[];let fail=false;
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(value=>{
      localStorage.setItem('traksos.token',value);
      localStorage.setItem('traksos.mode','admin');
      localStorage.setItem('traksos.cookie','1');
    },token);
    await p.route('**/api/admin/diagnostics?*',async r=>{
      const q=new URL(r.request().url()).searchParams;calls.push(q);
      await r.fulfill(fail?{status:503,json:{error:'fixture_unavailable'}}:{status:200,json:{rows:[
        {request_id:id,occurred_at:date,category:'auth_sms_request_rejected',status:429,code:'fixture_rate',method:'POST',path:'/api/example'},
      ]}});
    });
    const terms=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/me/offers'&&r.request().method()==='GET');
    await p.goto(base+'/#/admin/section/diagnostics');
    // Accept only the local synthetic sample, if this isolated profile has not
    // already seen it. No live publication, SMS or other side effect.
    const cons=p.getByRole('button',{name:'Принимаю',exact:true});
    const timeHelp=p.getByText('Поля и журнал:',{exact:false});
    await timeHelp.waitFor();
    const response=await terms;
    assert.equal(response.status(),200);
    const list=await response.json();
    if(list.some(item=>item.audience==='privacy'&&item.current&&!item.accepted)){
      await cons.waitFor();
      await p.getByText(/Я прочитал и принимаю/).click();
      await cons.click();
      await cons.waitFor({state:'hidden'});
    }
    const pane=p.locator('.admin-stage-content');
    assert.match(await timeHelp.innerText(),new RegExp(zone));
    await pane.getByLabel('Категория',{exact:true}).selectOption({label:'Запрос SMS отклонён'});
    await pane.getByLabel('С',{exact:true}).fill('2026-12-10T10:00');
    const uuid=pane.getByLabel('Код обращения',{exact:true});
    await uuid.fill(id);
    await uuid.press('Enter');
    const row=pane.getByText('429 · fixture_rate',{exact:true});
    await row.waitFor();
    assert.equal(calls.length,1);
    assert.equal(calls[0].get('since'),'2026-12-10T'+since+':00.000Z');
    assert.equal(calls[0].get('category'),'auth_sms_request_rejected');
    assert.equal(calls[0].get('requestId'),id);
    assert.match(await row.locator('..').innerText(),new RegExp('UTC\\'+offset));
    assert.match(await row.locator('..').innerText(),/Запрос SMS отклонён/);
    assert.doesNotMatch(await row.locator('..').innerText(),/auth_sms_request_rejected/);
    const [download]=await Promise.all([p.waitForEvent('download'),pane.getByRole('button',{name:'Скачать CSV'}).click()]);
    const csv=await readFile(await download.path(),'utf8');
    assert.ok(csv.includes(date)&&csv.includes('auth_sms_request_rejected'));
    fail=true;
    await uuid.press('Enter');
    const retry=pane.getByRole('button',{name:'Повторить запрос',exact:true});
    await retry.waitFor();
    assert.equal(await row.count(),0);
    assert.equal(await pane.getByRole('button',{name:'Скачать CSV'}).isDisabled(),true);
    await retry.press('Enter');
    await retry.waitFor();
    assert.equal(await retry.evaluate(el=>el===document.activeElement),true,'retry remains keyboard-accessible after another 503');
    fail=false;
    await retry.press('Enter');
    await row.waitFor();
    assert.equal(calls.length,4);
    const summary=pane.getByRole('status').filter({hasText:'Записей: 1'});
    assert.equal(await summary.evaluate(el=>el===document.activeElement),true,'successful retry focuses stable results');
    assert.equal(await summary.evaluate(el=>{
      const r=el.getBoundingClientRect();
      const nav=document.querySelector('.tabbar');
      const bottom=nav?.getClientRects().length ? nav.getBoundingClientRect().top : innerHeight;
      return r.top>=0 && r.bottom<=bottom;
    }),true,'recovered summary stays above the mobile navigation');
    assert.deepEqual(errors,[]);
    if(screenshotDir) await p.screenshot({path:screenshotDir+'/admin-diagnostics-'+width+'.png'});
    await p.close();
    console.log('PASS admin diagnostics:',width,height,zone);
  }
} finally { await browser.close(); }
