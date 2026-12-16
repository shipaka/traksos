import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';

const origin='http://localhost:4179';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css',
 '.json':'application/json','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'};

// Exercise the real compiled UI against the same disposable PostgreSQL state
// as the route tests. The browser has no external transport or live identity.
export async function assertDiscussionInBrowser(t,reader,alpha,beta,approved){
 const root=resolve('web/dist'),publicDir=resolve('web/public');
 const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
 try{
  for(const [width,height] of [[390,844],[1440,900]]){
   const ctx=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
     ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
   const reads=[],errors=[];
   const route='/api/techbase/dtc-discussion/read';
   try{
    await ctx.addInitScript(()=>{localStorage.setItem('traksos.token','fixture-browser-only');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');});
    await ctx.routeWebSocket('**/ws?*',()=>{});
    await ctx.route('**/*',async r=>{
     const q=r.request(),u=new URL(q.url()),a=u.pathname,j=(json,status=200)=>r.fulfill({json,status});
     if(u.origin!==origin)return r.abort();
     if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return j({ticket:'fixture-only'});
     if(q.method()==='POST'&&a===route){
      const body=q.postDataJSON();
      const result=await t.api('POST',route,body,reader.token);
      reads.push({body,status:result.status});
      return j(result.body,result.status);
     }
     if(q.method()!=='GET')return r.abort();
     if(a==='/api/health')return j({ok:true,sandbox:true,buildRevision:'fixture'});
     if(['/api/me','/api/techbase','/api/techbase/dtc'].includes(a)){
      const result=await t.api('GET',a+u.search,undefined,reader.token);
      return j(result.body,result.status);
     }
     if(a.startsWith('/api/'))return j([]);
     for(const dir of [root,publicDir]){
      const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
      try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
     }
     return r.fulfill({status:404,body:''});
    });
    const page=await ctx.newPage();page.setDefaultTimeout(7500);
    page.on('pageerror',err=>errors.push(String(err)));
    await page.goto(origin+'/#/techbase/driver');
    await page.getByRole('button',{name:'Коды',exact:true}).click();
    const pane=page.getByRole('region',{name:'Коды неисправностей'});
    await pane.getByLabel('Формат поиска кода').selectOption('spn');
    await pane.getByLabel('SPN',{exact:true}).fill('641');
    await pane.getByLabel('FMI',{exact:true}).fill('2');
    await pane.getByLabel('Поиск по модели техники').check();
    await pane.getByLabel('Марка',{exact:true}).fill(alpha.vehicle.make);
    const search=async scope=>{
     const v=scope.vehicle;
     await pane.getByLabel('Модель',{exact:true}).fill(v.model);
     await pane.getByLabel('Год выпуска',{exact:true}).fill(String(v.year));
     await pane.getByLabel('Поколение (если известно)',{exact:true}).fill(v.generation);
     await pane.getByLabel('Вариант ЭБУ (если известен)',{exact:true}).fill(v.variant);
     const [response]=await Promise.all([
      page.waitForResponse(r=>{const u=new URL(r.url());return u.pathname==='/api/techbase/dtc'&&u.searchParams.get('model')===v.model&&u.searchParams.get('variant')===v.variant&&u.searchParams.get('code')===scope.code;}),
      pane.getByRole('button',{name:'Найти расшифровку',exact:true}).click(),
     ]);
     assert.equal(response.status(),200);
     return response.json();
    };
    const exact=await search(alpha);
    assert.ok(exact.records.some(row=>row.id===alpha.recordId));
    const section=pane.locator('details').filter({has:page.locator('summary').filter({hasText:'Опыт мастеров'})});
    const summary=section.locator(':scope > summary');
    await summary.waitFor();assert.equal(await summary.count(),1);
    assert.equal(await section.evaluate(e=>e.open),false);
    assert.deepEqual(reads,[]);
    await summary.press('Enter');
    await section.getByText(approved,{exact:true}).waitFor();
    assert.deepEqual(reads,[{body:{scope:alpha},status:200}]);
    assert.equal(await section.getByRole('button',{name:'Отправить на проверку',exact:true}).count(),0);
    assert.ok(await section.getByText('Пожаловаться',{exact:true}).isVisible());
    const other=await search(beta);
    assert.ok(other.records.every(row=>!row.discussion),'driver must not receive the master-only binding');
    await section.waitFor({state:'detached'});
    assert.equal(await pane.getByText(approved,{exact:true}).count(),0);
    assert.equal(reads.length,1);
    assert.deepEqual(errors,[]);
    console.log('PASS real TechBase browser/PostgreSQL exact discussion and wrong vehicle isolation',width,height);
   }finally{await ctx.close();}
  }
 }finally{await b.close();}
}
