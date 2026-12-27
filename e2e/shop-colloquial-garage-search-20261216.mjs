import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const origin='http://parts-shop-test.invalid';
const available='11111111-2222-4333-8444-000000000001', missing='11111111-2222-4333-8444-000000000002';
const vin='XTC549010N0123456';
const part={id:'11111111-2222-4333-8444-000000000003',name:'Учебный грузовой фильтр',brand:'MOCK',article:'SYN123456',category:'filtration',price:1234500,inStock:true,stock:2,fitConfirmed:true,oeKind:'original'};
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
try {
 for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]]){
  const ctx=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
   const reads=[],lookups=[],writes=[],errors=[],pageReads=[];
   let pageOneAttempts=0;
   const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));
   await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-account-parts');});
   await ctx.routeWebSocket('**/ws?*',()=>{});
   await ctx.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url()),path=url.pathname,json=data=>r.fulfill({json:data});
    if(url.origin!==origin)return r.abort();
    if(path==='/api/auth/realtime-ticket'&&req.method()==='POST')return json({ticket:'fixture-only'});
    if(path==='/api/trakbot/parts/lookup'&&req.method()==='POST'){
     lookups.push(req.postDataJSON());return json({status:'match',message:'Справочный номер. Совместимость не подтверждена.',items:[{article:'TEST-CAB-779',manufacturer:'Учебный производитель',title:'Перекидной кабель EBS',make:'',model:'',referenceOnly:true}]});
    }
    if(req.method()!=='GET'){writes.push(req.method()+' '+path);return r.abort();}
    if(path==='/api/me')return json({id:'fixture-client',name:'Учебный клиент',roles:['client']});
    if(path==='/api/me/notifications')return json({unread:0,items:[]});
    if(path==='/api/health')return json({ok:true,sandbox:true});
    if(path==='/api/vehicles')return json([{id:available,brand:'КамАЗ',model:'54901',year:2022,vin,plate:'У000ЧЕ00'}]);
    if(path==='/api/shop')return json({enabled:true,products:[],categoryGroups:[],categories:{}});
    if(path==='/api/shop/search'||path==='/api/shop/catalog/search'){
     if(path!=='/api/shop/search'||url.searchParams.get('vehicleId')!==available)writes.push('unscoped read');
     reads.push(url.searchParams.get('q'));
     if(url.searchParams.get('q')==='учебная страница'){
      const page=Number(url.searchParams.get('page')||0);pageReads.push([page,url.searchParams.get('vehicleId')]);
      if(page===1){const first=++pageOneAttempts===1;return json({fitmentVersion:1,enabled:true,items:[],total:first?25:1,page:1,limit:24,supplierFailed:first});}
      assert.equal(page,0);return json({fitmentVersion:1,enabled:true,items:[part],total:pageOneAttempts>1?1:25,page:0,limit:24});
     }
     const items=url.searchParams.get('q')==='учебный фильтр'?[part]:[];
     return json({fitmentVersion:1,enabled:true,items,total:items.length,page:0,limit:24});
    }
    if(path.startsWith('/api/'))return json([]);
    const file=resolve(root,path==='/'?'index.html':'.'+path);
    if(!file.startsWith(root+'/'))return r.abort();
    return r.fulfill({path:file,contentType:mime[extname(file)]}).catch(()=>r.fulfill({status:404}));
   });
   const find=p.getByRole('searchbox',{name:'Поиск запчастей по названию или артикулу'});
   await p.goto(origin+'/#/shop?vehicleId='+available);
   await p.getByText('КамАЗ 54901 2022',{exact:true}).waitFor();
   await find.fill(vin);
   await p.getByText('VIN не отправляется как название детали.',{exact:false}).waitFor();
   await find.fill('перекидка');
   await p.waitForResponse(r=>new URL(r.url()).pathname==='/api/shop/search'&&new URL(r.url()).searchParams.get('q')==='перекидка');
   await find.fill('лягушка');
   const choices=p.getByRole('region',{name:'Уточнение названия детали'});
   await choices.getByText(/Какая «лягушка» нужна: на стоп-сигнал, на задний ход/).waitFor();
   await Promise.all([
     p.waitForResponse(r=>new URL(r.url()).pathname==='/api/shop/search'&&new URL(r.url()).searchParams.get('q')==='лягушка заднего хода'),
     choices.getByRole('button',{name:'Выключатель заднего хода'}).click(),
   ]);
   assert.equal(await choices.count(),0);
   assert.ok(await find.evaluate(el=>document.activeElement===el));
   assert.ok(!reads.includes('лягушка'),'ambiguous bare term must not query the catalog');
   for(const [phrase,label,query] of [
     ['помпа','Водяной насос охлаждения','помпа охлаждения'],
     ['осушитель','Картридж осушителя пневмосистемы','картридж осушителя пневматики'],
     ['сапун','Сапун моста или редуктора','сапун моста'],
   ]){
     await find.fill(phrase);
     const choice=choices.getByRole('button',{name:label,exact:true});
     await choice.waitFor();
     await Promise.all([
       p.waitForResponse(r=>new URL(r.url()).pathname==='/api/shop/search'&&new URL(r.url()).searchParams.get('q')===query),
       choice.click(),
     ]);
     assert.equal(await choices.count(),0);
     assert.ok(!reads.includes(phrase),'ambiguous query was sent: '+phrase);
   }
   await p.getByRole('button',{name:'Давай найдём'}).click();
   await p.getByText('Из выбранной машины: КамАЗ 54901 2022.',{exact:false}).waitFor();
   await p.getByRole('textbox',{name:'Название детали или артикул'}).fill('перекидка');
   await p.getByRole('button',{name:'Найти запчасть',exact:true}).click();
   await p.getByText(/Для этой техники пока нет подтверждённых/).waitFor();
   assert.equal(await find.inputValue(),'перекидка');
   assert.deepEqual(lookups,[]);
   assert.ok(reads.includes('перекидка')&&!reads.includes(vin));
   await find.fill('учебная страница');
   await p.getByText('Страница 1 из 2',{exact:true}).waitFor();
   await p.getByRole('button',{name:'Дальше',exact:true}).click();
   await p.getByRole('button',{name:'Повторить запрос',exact:true}).waitFor();
   await p.getByRole('button',{name:'Повторить запрос',exact:true}).click();
   await p.locator('.empty').filter({hasText:'Эта страница больше недоступна. Вернитесь к началу результатов.'}).waitFor();
   await p.getByText('Страница больше недоступна',{exact:true}).waitFor();
   await p.getByRole('button',{name:'К первой странице',exact:true}).click();
   await p.locator('.shop-result').filter({hasText:part.name}).waitFor();
   assert.equal(await find.inputValue(),'учебная страница');
   assert.deepEqual(pageReads,[[0,available],[1,available],[1,available],[0,available]]);
   console.log('PASS shop recover stale page within selected vehicle',w,h);
   // Actual product card: cart quantity has to remain readable against its
   // own stepper, which is dark even though the surrounding card is light.
   await find.fill('учебный фильтр');
   const product=p.locator('.shop-result').filter({hasText:part.name});
   await product.waitFor();
   assert.match(await product.locator('.shop-buy strong').innerText(),/12\s*345\s*₽/);
   assert.equal(await product.locator('.shop-ready').innerText(),'В наличии');
   const add=product.getByRole('button',{name:'Добавить: '+part.name,exact:true});
   await add.click();
   const quantity=product.locator('.shop-step>b[aria-live]');
   await quantity.waitFor();
   const contrast=await quantity.evaluate(el=>{
     const luminance=style=>{
       const channels=style.match(/[\d.]+/g).map(Number);
       const rgb=channels.slice(0,3).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
       return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
     };
     const l1=luminance(getComputedStyle(el).color),l2=luminance(getComputedStyle(el.parentElement).backgroundColor);
     return (Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);
   });
   assert.ok(contrast>=4.5,'cart quantity contrast: '+contrast+' at '+w+'px');
   assert.equal(await quantity.innerText(),'1');
   await add.click();assert.equal(await quantity.innerText(),'2');
   await product.getByRole('button',{name:'Уменьшить: '+part.name}).click();
   assert.equal(await quantity.innerText(),'1');
   await product.getByRole('button',{name:'Уменьшить: '+part.name}).click();
   await p.goto(origin+'/#/shop?vehicleId='+missing);
   await p.getByText(/Машина недоступна/).waitFor();
   assert.equal(await p.getByRole('button',{name:'Давай найдём'}).count(),0);
   assert.equal(await p.getByText(/Из выбранной машины:/).count(),0);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS shop catalogue, colloquial search and authorized garage context without VIN',w,h);
  }finally{await ctx.close();}
 }
}finally{await browser.close();}
