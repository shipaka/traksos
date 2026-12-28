import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {extname,resolve} from 'node:path';
import {chromium,devices} from 'playwright';

const webDist=resolve(process.env.QA_WEB_DIST??'web/dist');
const screenshotDir=process.env.SCREENSHOT_DIR;
if(screenshotDir)await mkdir(screenshotDir,{recursive:true});

const origin='http://shop-supplied-exact.invalid';
const searchPath='/api/shop/search';
const vehicleId='00000000-0000-4000-8000-000000000011';
const categories={light:'Свет',climate:'Отопление и климат',filtration:'Фильтры',traksos:'Разработки TrakSOS'};
const references=[
  {brand:'TangDe',article:'TD04-63-111AA-126535',name:'universal head lamp 7" round 12.8V 65/35W 150/320h sae dot',category:'light'},
  {brand:'LUZAR',article:'LFh 08B4',name:'Вентилятор отопления',category:'climate'},
  {brand:'Sinotruk',article:'WG9725191102+WG9725191103',name:'Фильтр воздушный комплект (C7H MAX)',category:'filtration'},
];
const [tangde,luzar,sinotruk]=references;
const compactVin=tangde.article.replaceAll('-','');
assert.equal(compactVin.length,17);
const localQuery='Фара складской остаток';
const product={id:'00000000-0000-4000-8000-000000000031',name:'Фара складской остаток',brand:'LOCAL',article:'SHELF10',category:'light',price:1234500,inStock:true,stock:2};
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));

const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
try{
  for(const [width,height] of [[390,844],[1280,900]]){
    const context=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
      ...(width===390?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
    try{
      const searches=[],unexpected=[],errors=[];
      let heldSearch;
      let malformed;
      await context.addInitScript(()=>{
        localStorage.setItem('traksos.cookie','1');
        localStorage.setItem('traksos.mode','client');
        localStorage.setItem('traksos.token','fixture-shop-exact');
      });
      await context.routeWebSocket('**/ws?*',()=>{});
      await context.route('**/*',async route=>{
        const request=route.request(),url=new URL(request.url()),path=url.pathname;
        const json=data=>route.fulfill({json:data});
        if(url.origin!==origin)return route.abort();
        if(path==='/api/auth/realtime-ticket'&&request.method()==='POST')return json({ticket:'fixture-only'});
        if(request.method()!=='GET'){
          unexpected.push(request.method()+' '+path);
          return route.abort();
        }
        if(path==='/api/me')return json({id:'fixture-client',name:'Учебный клиент',roles:['client']});
        if(path==='/api/me/notifications')return json({unread:0,items:[]});
        if(path==='/api/health')return json({ok:true,sandbox:true});
        if(path==='/api/vehicles')return json([{id:vehicleId,brand:'КамАЗ',model:'54901',year:2022}]);
        if(path==='/api/shop')return json({enabled:true,products:[],categoryGroups:[],categories});
        if(path===searchPath){
          const params=url.searchParams;
          const q=params.get('q');
          searches.push(params);
          const ref=references.find(x=>x.article===q);
          const items=q===localQuery?[product]:[];
          const base={items,total:items.length,page:Number(params.get('page')),limit:24,
            fitmentVersion:1,technicalFilterVersion:1,inStockOnly:params.get('inStock')==='1',offersEnabled:false};
          if(!ref)return json(base);
          if(q===heldSearch?.article){
            const {gate}=heldSearch;
            heldSearch=undefined;
            await gate;
          }
          // Deliberately return the reference even in filtered and scoped requests.
          // A server from another deployment must not override those UI guards.
          return json({...base,total:1,catalogReferenceVersion:1,catalogReferences:[{...ref,...malformed}]});
        }
        if(path==='/api/shop/availability'||path.startsWith('/api/shop/')){
          unexpected.push(path);
          return json({offers:[]});
        }
        if(path.startsWith('/api/'))return json([]);
        const file=resolve(webDist,path==='/'?'index.html':'.'+path);
        if(!file.startsWith(webDist+'/'))return route.abort();
        return route.fulfill({path:file,contentType:mime[extname(file)]}).catch(()=>route.fulfill({status:404}));
      });

      const page=await context.newPage();
      page.on('pageerror',error=>errors.push(String(error)));
      const searchBox=page.getByRole('searchbox',{name:'Поиск запчастей по названию или артикулу'});
      const reference=page.getByRole('article',{name:'Справочная карточка'});
      const heading=page.locator('.shop-results [role="status"]');
      const empty=page.locator('.shop-buyer .empty').filter({hasText:'По запросу нет предложений с подтверждённой ценой.'});
      const emptyScoped=page.locator('.shop-buyer .empty').filter({hasText:'Для этой техники предложений с подтверждённой ценой пока нет.'});
      const searchResponse=(query,filter=()=>true)=>page.waitForResponse(response=>{
        const url=new URL(response.url());
        return url.pathname===searchPath&&url.searchParams.get('q')===query&&filter(url.searchParams);
      });
      const search=async query=>{
        await Promise.all([searchResponse(query),searchBox.fill(query)]);
      };

      await page.goto(origin+'/#/shop/parts');
      for(const row of references){
        await search(row.article);
        await reference.getByText(`${row.brand} · ${row.article}`,{exact:true}).waitFor();
        assert.equal(await reference.getByText(row.name,{exact:true}).count(),1);
        assert.equal(await reference.getByText(`Раздел «${categories[row.category]}»`,{exact:true}).count(),1);
        assert.match(await reference.innerText(),/Цена и наличие не подтверждены/);
        assert.match(await reference.innerText(),/Применяемость к вашей машине не подтверждена/);
        assert.doesNotMatch(await reference.innerText(),/₽|В наличии|Под заказ/);
        assert.equal(await reference.locator('button,a,img').count(),0);
        assert.equal(await heading.innerText(),'Результаты · 1');
        if(row===tangde){
          const contrast=await reference.evaluate(card=>{
            const luminance=color=>{
              const channels=color.match(/[\d.]+/g).slice(0,3).map(n=>Number(n)/255);
              const [r,g,b]=channels.map(value=>value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4);
              return 0.2126*r+0.7152*g+0.0722*b;
            };
            const surface=getComputedStyle(card);
            const backgrounds=(surface.backgroundImage.match(/rgba?\([^)]+\)/g)??[surface.backgroundColor]).map(luminance);
            return Array.from(card.querySelectorAll(':scope > :is(b,span,div)'),line=>{
              const foreground=luminance(getComputedStyle(line).color);
              const ratio=Math.min(...backgrounds.map(bg=>(Math.max(foreground,bg)+0.05)/(Math.min(foreground,bg)+0.05)));
              return {text:line.textContent,ratio};
            });
          });
          assert.ok(contrast.length>=5,'all reference text lines have measured contrast');
          for(const {text,ratio} of contrast)assert.ok(ratio>=4.5,`reference contrast ${ratio.toFixed(2)} at ${width}px: ${text}`);
          if(screenshotDir){
            await reference.scrollIntoViewIfNeeded();
            await page.screenshot({path:resolve(screenshotDir,`shop-supplied-exact-${width}.png`)});
          }
        }
      }

      await searchBox.fill(compactVin);
      await searchBox.press('Enter');
      await page.getByText('VIN не отправляется как название детали.',{exact:false}).waitFor();
      // Check through the debounce window as well as explicit submission.
      await page.waitForTimeout(330);
      assert.equal(await reference.count(),0);
      assert.ok(!searches.some(params=>params.get('q')===compactVin));

      let releaseHeld;
      const gate=new Promise(resolve=>{releaseHeld=resolve;});
      heldSearch={article:tangde.article,gate};
      const requested=page.waitForRequest(request=>new URL(request.url()).pathname===searchPath&&
        new URL(request.url()).searchParams.get('q')===tangde.article);
      await searchBox.fill(tangde.article);
      await requested;
      const late=searchResponse(tangde.article);
      await searchBox.fill(localQuery);
      assert.equal(await reference.count(),0,'editing the query clears the prior display immediately');
      releaseHeld();
      await late;
      await settle(page);
      assert.equal(await reference.count(),0,'the delayed reference cannot reappear');
      const localCard=page.locator('.shop-result').filter({hasText:product.name});
      await localCard.waitFor();
      assert.equal(await reference.count(),0);
      assert.match(await localCard.locator('.shop-buy strong').innerText(),/12\s*345\s*₽/);
      await localCard.getByRole('button',{name:`Добавить: ${product.name}`}).click();
      await localCard.getByRole('button',{name:`Уменьшить: ${product.name}`}).waitFor();
      assert.equal(await localCard.locator('.shop-step b').innerText(),'1');

      malformed={article:'XW8-ZZZ61-ZJG012345'};
      await search(luzar.article);
      await empty.waitFor();
      assert.equal(await reference.count(),0,'a formatted VIN in the article field is rejected');
      assert.equal(await page.locator('.shop-buyer .shop-result').count(),0);
      malformed={id:'wrong-dto',price:0,stock:200,sourceUrl:'https://example.invalid/part'};
      await search(tangde.article);
      await empty.waitFor();
      assert.equal(await reference.count(),0,'extra commerce fields invalidate the reference');
      assert.equal(await page.locator('.shop-buyer .shop-result').count(),0);
      malformed=undefined;

      await search(sinotruk.article);
      await reference.waitFor();
      const stock=page.getByRole('button',{name:'В наличии',exact:true});
      await Promise.all([searchResponse(sinotruk.article,p=>p.get('inStock')==='1'),stock.click()]);
      await empty.waitFor();
      assert.equal(await reference.count(),0);
      await Promise.all([searchResponse(sinotruk.article,p=>!p.has('inStock')),stock.click()]);
      await reference.waitFor();

      await page.getByRole('button',{name:'Фильтры',exact:true}).click();
      const voltage=page.getByRole('combobox',{name:'Напряжение'});
      await Promise.all([searchResponse(sinotruk.article,p=>p.get('voltage')==='24'),voltage.selectOption('24')]);
      await empty.waitFor();
      assert.equal(await reference.count(),0);
      await Promise.all([
        searchResponse(sinotruk.article,p=>!p.has('voltage')),
        page.getByRole('button',{name:'Сбросить технические фильтры'}).click(),
      ]);
      await reference.waitFor();
      await page.getByRole('button',{name:'Показать товары',exact:true}).click();

      await Promise.all([
        searchResponse(sinotruk.article,p=>p.get('vehicleId')===vehicleId),
        page.evaluate(id=>{location.hash='#/shop/parts?vehicleId='+id;},vehicleId),
      ]);
      await page.getByText('КамАЗ 54901 2022',{exact:true}).waitFor();
      await emptyScoped.waitFor();
      assert.equal(await reference.count(),0);

      await page.evaluate(()=>{location.hash='#/shop/traksos';});
      await page.getByRole('heading',{name:'Магазин и разработки TrakSOS'}).waitFor();
      await Promise.all([searchResponse(tangde.article,p=>p.get('category')==='traksos'),searchBox.fill(tangde.article)]);
      await empty.waitFor();
      await settle(page);
      assert.equal(await reference.count(),0);
      assert.deepEqual(unexpected,[],'no availability, gallery or separate reference requests');
      assert.deepEqual(errors,[]);
      console.log(`PASS ${width}×${height} supplied exact references in the normal shop, with VIN and filter guards and local cart`);
    }finally{await context.close();}
  }
}finally{await browser.close();}
