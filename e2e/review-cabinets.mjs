// Run only against scripts/review-cabinets.mjs on an isolated local database.
import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {SANDBOX_ROLES,SANDBOX_LANDING} from '../server/src/services/sandboxTickets.ts';
const app='http://127.0.0.1:18231',portal='http://127.0.0.1:18230';
const out=process.env.REVIEW_OUTPUT || 'review-output';
await mkdir(out,{recursive:true});
const health=await (await fetch(app+'/api/health')).json();
assert.ok(health.sandbox===true && health.db===true);
assert.equal((await fetch(portal+'/admin',{method:'POST'})).status,403);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try{
  for(const width of [390,1440]){
    for(const role of ['guest',...SANDBOX_ROLES]){
      const page=await browser.newPage({viewport:{width,height:860},serviceWorkers:'block'});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.setDefaultTimeout(12000);
      const shot=stage=>page.screenshot({path:out+'/'+role+'-'+width+'-'+stage+'.png'});
      try {
        if(role==='guest') await page.goto(app);
        else {
          await page.goto(portal);
          const offers=page.waitForResponse(r=>r.url()===app+'/api/me/offers' && r.ok());
          await page.locator('button[formaction="/'+role+'"]').click();
          await page.waitForURL(app+'/'+SANDBOX_LANDING[role]);
          await offers;
          await page.locator('.sandbox-test-badge').first().waitFor({state:'attached'});
          const dialog=page.locator('.tr-offer-consent');
          await page.waitForTimeout(300);
          for(let i=0;i<5 && await dialog.isVisible();i++){
            // Only fictional accounts and seeded draft documents.
            assert.match(await dialog.innerText(),/черновик/i);
            const button=dialog.getByRole('button',{name:'Принимаю',exact:true});
            await shot('offer'+i);
            const rect=await button.boundingBox();
            assert.ok(rect && rect.y+rect.height<=861,role+' action below viewport');
            await dialog.getByRole('checkbox').check();
            const accepted=page.waitForResponse(r=>r.url().endsWith('/accept')&&r.ok());
            await button.click();
            await accepted;
            await page.waitForTimeout(300);
          }
          await dialog.waitFor({state:'hidden'});
        }
        await page.waitForTimeout(600);
        await shot('home');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
        assert.ok((await page.locator('body').innerText()).length>50);
        if(role==='client'){
          const search=page.waitForResponse(r=>r.url().startsWith(app+'/api/shop/search?')&&r.ok());
          await page.goto(app+'/#/shop');
          assert.ok((await (await search).json()).items.length>0);
          await page.waitForTimeout(600);
          await shot('shop');
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
        }
        if(role==='admin'){
          let tickets=0;
          page.on('request',r=>{if(r.url()===app+'/api/admin/sandbox/ticket')tickets++;});
          await page.getByRole('link',{name:/Тестирование кабинетов ролей|Открыть тест-центр/}).first().click();
          const center=page.locator('main.review-center');
          await center.getByText(/Магазин включён/).waitFor();
          const cards=center.locator('button.sandbox-role-card');
          assert.equal(await cards.count(),12);
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
          await shot('test-center');
          const input=center.getByRole('searchbox');
          await input.fill('нет такой роли');
          await center.getByText('Показать все кабинеты').click();
          await input.fill('запчасти');
          assert.equal(await cards.count(),4);
          const customer=cards.filter({hasText:'Клиент'});
          await page.route('**/api/sandbox/switch-role',route=>route.fulfill({status:403,json:{}}),{times:1});
          await customer.click();
          await center.getByRole('alert').waitFor();
          assert.equal(await customer.isEnabled(),true);
          const switched=page.waitForResponse(r=>r.url()===app+'/api/sandbox/switch-role'&&r.ok());
          await customer.click();
          assert.equal((await switched).request().postDataJSON().role,'client');
          await page.waitForURL(app+'/#/');
          await page.locator('a[href="#/shop"]').first().waitFor({state:'attached'});
          assert.equal(tickets,0);
          assert.equal(await page.evaluate(()=>localStorage.getItem('traksos.mode')),'client');
        }
        assert.deepEqual(errors,[]);
        console.log(width,role,'OK');
      } catch(e){await shot('failed');throw e}
      finally {await page.close()}
    }
  }
} finally {await browser.close()}
