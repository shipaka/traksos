import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const origin='http://parts-shop-test.invalid';
const available='11111111-2222-4333-8444-000000000001', missing='11111111-2222-4333-8444-000000000002';
const second='11111111-2222-4333-8444-000000000003';
const product={id:'p1',category:'light',name:'Фонарь задний левый',brand:'Тест',article:'AB-123',price:312500,inStock:true,stock:1};
const other={...product,id:'p2',name:'Фонарь задний правый',article:'LONG'.repeat(18),inStock:false,stock:0,leadDays:4,hasPhoto:true};
const lampEasy={...product,id:'p3',name:'Учебный фонарь задний правый 24 В',article:'FIX-EASY-7'};
const lampDin={...lampEasy,id:'p4',article:'FIX-DIN-7'};
const vin='XTC549010N0123456';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
try {
 for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]]){
  const ctx=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
   const writes=[],errors=[],queries=[],referenceQueries=[],availabilityReads=[],detailReads=[];
   let omitOther=false,failCataloguePage=false;
   const connectorReads=[];
   const contextPages=[];
   const fits=async()=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'overflow '+w);
   const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));
   await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-account-parts');});
   await ctx.routeWebSocket('**/ws?*',()=>{});
   await ctx.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url()),path=url.pathname,json=data=>r.fulfill({json:data});
    if(url.origin!==origin)return r.abort();
    if(path==='/api/auth/realtime-ticket'&&req.method()==='POST')return json({ticket:'fixture-only'});
    if(req.method()!=='GET'){writes.push(req.method()+' '+path);return r.abort();}
    if(path==='/api/me')return json({id:'fixture-client',name:'Учебный клиент',roles:['client']});
    if(path==='/api/me/notifications')return json({unread:0,items:[]});
    if(path==='/api/health')return json({ok:true,sandbox:true});
    if(path==='/api/vehicles')return json([{id:available,brand:'КамАЗ',model:'54901',year:2022,vin,plate:'У000ЧЕ00'},{id:second,brand:'МАЗ',model:'5440'}]);
    if(path==='/api/me/mini-trailers')return json({items:[{id:'t1',brand:'Прицеп'},{id:'t2',archived_at:'2026'}]});
    if(path==='/api/shop')return json({enabled:true,checkoutIdempotencyVersion:1,delivery:{pickup:true},products:[],categoryGroups:[{id:'truck',title:'Грузовые автомобили',categories:['brakes','filtration','electric','light','air','trailer_lights']},{id:'trailer',title:'Прицепы',categories:['trailer_axles']}],
      categories:{traksos:'Разработки TrakSOS',brakes:'Тормозная система',filtration:'Фильтры и расходники',electric:'Электрика',light:'Свет',air:'Пневматика',trailer_lights:'Фонари прицепов',trailer_axles:'Оси прицепов'}});
    if(/^\/api\/shop\/products\/p[12]\/gallery$/.test(path)){detailReads.push('gallery');return json({enabled:true,items:[]});}
    if(/^\/api\/shop\/products\/p[12]\/technical-specs$/.test(path)){detailReads.push('technical');return json({attributes:{voltages:[24]}});}
    if(/^\/api\/shop\/products\/p[34]\/technical-specs$/.test(path)){
      const id=path.split('/')[4];connectorReads.push(id);return json({attributes:{voltages:[24],contactCount:7,connection:'connector',side:'right',connectorType:id==='p3'?'EasyConn':'DIN bayonet'}});
    }
    if(path==='/api/shop/availability'){availabilityReads.push(url.search);return json({offers:[]});}
    if(path==='/api/shop/selection')return json({fitmentVersion:1,products:[product,other].filter(x=>url.searchParams.get('ids').split(',').includes(x.id)&&(!omitOther||x.id!==other.id))
      .map(x=>({...x,fitConfirmed:url.searchParams.get('vehicleId')===available&&x.id===product.id}))});
    if(path==='/api/shop/search'){
      queries.push(url.searchParams.get('category'));
      if(url.searchParams.has('trailerId'))return json({fitmentVersion:1,items:[],total:0,limit:24});
      if(url.searchParams.has('vehicleId')){
        if(url.searchParams.get('q')==='учебная страница техники'){
          const id=url.searchParams.get('vehicleId'),page=Number(url.searchParams.get('page')||0);
          contextPages.push([id,page]);
          if(failCataloguePage&&page===1)return r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой страницы'}});
          return json({fitmentVersion:1,items:[{...product,fitConfirmed:true}],total:id===available?25:1,limit:24,page});
        }
        if(url.searchParams.get('vehicleId')===available&&url.searchParams.get('q')==='учебные аналоги'){
          const cross={brand:'DT',article:'SAME-001',name:'Учебный аналог',original:false,oeBrand:'Тест',productId:null};
          return json({fitmentVersion:1,oeMode:true,items:[],total:2,limit:24,quotes:[
            {...cross,category:'light',oeArticle:'OE-LIGHT',price:160000},
            {...cross,category:'electric',oeArticle:'OE-ELECTRIC',price:180000},
          ]});
        }
        const items=url.searchParams.get('vehicleId')===available?[{...product,fitConfirmed:true}]:[];
        return json({fitmentVersion:1,items,total:items.length,limit:24});
      }
      if(url.searchParams.get('q')==='учебный фонарь'){
        const items=[lampEasy,lampDin];return json({items,total:items.length,page:0,limit:24,technicalFilterVersion:1});
      }
      const inStockOnly=url.searchParams.get('inStock')==='1';
      const items=['traksos','brakes'].includes(url.searchParams.get('category'))?[]:inStockOnly?[product]:[product,other];
      return json({items,total:items.length,page:0,limit:24,inStockOnly,technicalFilterVersion:1});
    }
    if(path==='/api/shop/catalog/search'){
     if(url.searchParams.get('reference')==='diagnostic'){
      referenceQueries.push(url.search);
      return json({enabled:true,diagnosticReferences:[{brand:'HALDEX',article:'810001101',family:'EB+ Gen1',
        sourceUrl:'https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/'}]});
     }
     return json({enabled:true,items:[],total:0,page:0,limit:24});
    }
    if(path.startsWith('/api/'))return json([]);
    const file=resolve(root,path==='/'?'index.html':'.'+path);
    if(!file.startsWith(root+'/'))return r.abort();
    return r.fulfill({path:file,contentType:mime[extname(file)]}).catch(()=>r.fulfill({status:404}));
   });
   await p.goto(origin+'/#/shop');
   await p.locator('a[href="#/shop/traksos"]').click();
   await p.getByText('Отключение массы с кнопки').waitFor();
   await p.getByText('Устройства · 0').waitFor();
   assert.equal(await p.locator('.shop-result').count(),0);
   await p.getByText('← К разделам').click();
   await p.locator('a[href="#/shop/parts"]').click();
   await p.locator('.shop-account').getByText('Учебный клиент').waitFor();
   const historyLinks=async(label,href,subtitle)=>{
    const top=p.locator('.shop-heading').getByRole('link',{name:label,exact:true});
    const bottom=p.locator('a.linkrow').filter({hasText:label});
    await bottom.waitFor();
    assert.equal(await top.getAttribute('href'),href);
    assert.equal(await bottom.getAttribute('href'),href);
    assert.equal(await bottom.getByText(subtitle,{exact:true}).count(),1);
   };
   await historyLinks('Мои покупки','#/shop/history','Повторить заказ или подобрать аналоги');
   const add=p.getByRole('button',{name:'Добавить: '+product.name});
   const findPart=async()=>{await p.getByRole('searchbox',{name:'Поиск запчастей по названию или артикулу'}).fill('фонарь');};
   assert.equal(await p.locator('.shop-result').count(),0);
   assert.ok(queries.every(c=>c==='traksos'));

   await fits();
   if(process.env.SHOP_SHOTS)await p.screenshot({path:resolve(process.env.SHOP_SHOTS,'catalog-'+w+'.png'),fullPage:true});
   const normalBeforeReference=queries.length,availabilityBeforeReference=availabilityReads.length;
   await p.getByRole('button',{name:'Проверить номер в справочнике диагностики',exact:true}).click();
   await p.getByRole('textbox',{name:'Точный номер детали',exact:true}).fill('810 001 101');
   await p.getByRole('button',{name:'Проверить номер',exact:true}).click();
   await p.getByText('HALDEX · 810001101',{exact:true}).waitFor();
   assert.equal(await p.getByText('Справочная запись, не товар. Применяемость не подтверждена.',{exact:true}).count(),1);
   assert.equal(await p.getByRole('button',{name:/В корзину|Добавить/}).count(),0);
   assert.equal(await p.getByRole('link',{name:/Источник производителя/}).getAttribute('href'),
     'https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/');
   assert.deepEqual(referenceQueries.map(q=>Object.fromEntries(new URLSearchParams(q))),
     [{reference:'diagnostic',q:'810001101',category:'all',page:'0'}]);
   assert.equal(queries.length,normalBeforeReference);assert.equal(availabilityReads.length,availabilityBeforeReference);
   await fits();
   if(process.env.SHOP_SHOTS)await p.screenshot({path:resolve(process.env.SHOP_SHOTS,'diagnostic-reference-'+w+'.png'),fullPage:true});
   await p.getByRole('button',{name:'← К магазину',exact:true}).click();
   assert.equal(await p.getByText('HALDEX · 810001101',{exact:true}).count(),0);
   await p.getByRole('button',{name:'Грузовик',exact:true}).click();
   await fits();
   assert.ok(await p.locator('.parts-grid button').count()===6);
   assert.ok(await p.locator('.parts-grid button').first().evaluate(el=>el.offsetHeight>=100));
   await p.getByLabel('Найти раздел').fill('суппорт');
   await p.getByRole('button',{name:'Тормозная система',exact:true}).click();
   await p.getByRole('button',{name:'Колодки',exact:true}).waitFor();
   await fits();
   assert.ok(await p.locator('.parts-types div button').first().evaluate(el=>el.offsetHeight>=48));
   // The empty-state reset button disappears when its filters are cleared.
   // Keyboard users should resume at the permanent search field.
   await p.getByRole('button',{name:'Искать без фильтров',exact:true}).press('Enter');
   await p.getByRole('region',{name:'Разделы каталога'}).waitFor();
   await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Поиск запчастей по названию или артикулу');
   await findPart();
   await add.waitFor();
   const detailName=item=>[item.name,item.brand,item.article].filter(Boolean).join(' · ');
   await p.locator('.shop-result').filter({hasText:other.name}).waitFor();
   for(const item of [product,other]){
    const photo=p.getByRole('button',{name:'Фотографии детали: '+detailName(item),exact:true});
    const spec=p.getByRole('button',{name:'Характеристики и комплектность: '+detailName(item),exact:true});
    assert.equal(await photo.count(),1);
    assert.equal(await spec.count(),1);
    assert.equal(await photo.innerText(),'Фото');
    assert.equal(await spec.innerText(),'Характеристики');
    assert.equal(await photo.getAttribute('aria-expanded'),'false');
    assert.equal(await spec.getAttribute('aria-expanded'),'false');
   }
   assert.deepEqual(detailReads,[]);
   // A pin-count match does not establish a matching connector or kit.
   const lampField=p.getByRole('searchbox',{name:'Поиск запчастей по названию или артикулу'});
   await lampField.fill('учебный фонарь');
   await p.getByText(lampEasy.article,{exact:false}).first().waitFor();
   await p.getByRole('button',{name:'Фильтры',exact:true}).click();
   const pinSelect=p.locator('label').filter({has:p.getByText('Количество контактов',{exact:true})}).locator('select');
   await pinSelect.waitFor();
   const pinResponse=p.waitForResponse(response=>{
     const u=new URL(response.url());return u.pathname==='/api/shop/search'&&u.searchParams.get('q')==='учебный фонарь'&&u.searchParams.get('contactCount')==='7';
   });
   await Promise.all([pinResponse,pinSelect.selectOption('7')]);
   await p.getByRole('button',{name:'Показать товары',exact:true}).click();
   await p.getByText('Число контактов не определяет тип разъёма. Уточните подключение и комплектность в характеристиках каждой детали.',{exact:true}).waitFor();
   assert.equal(await p.locator('.shop-result').count(),2);
   assert.deepEqual(connectorReads,[]);
   for(const [item,connector] of [[lampEasy,'EasyConn'],[lampDin,'DIN bayonet']]){
     const card=p.locator('.shop-result').filter({hasText:item.article});
     await card.getByRole('button',{name:'Характеристики и комплектность: '+detailName(item),exact:true}).click();
     const attrs=card.locator('.journey-specs');
     await attrs.getByText('Тип разъёма: '+connector,{exact:true}).waitFor();
     assert.equal(await attrs.getByText('Контакты: 7',{exact:true}).count(),1);
     assert.equal(await attrs.getByText('Ответный разъём: Не подтверждён',{exact:true}).count(),1);
     assert.equal(await attrs.getByText('В комплекте: Не подтверждено',{exact:true}).count(),1);
     assert.equal(await card.locator('.shop-fit-ok').count(),0);
   }
   assert.deepEqual(connectorReads,['p3','p4']);
   await fits();
   await p.getByRole('button',{name:'Сбросить поиск',exact:true}).click();
   await findPart();await add.waitFor();
   console.log('PASS',w,'same pin count different connector, unknown mating and contents');
   const stock=p.getByRole('button',{name:'В наличии',exact:true});
   await stock.click();
   await p.getByText('Товары · 1',{exact:true}).waitFor();
   assert.equal(await p.locator('.shop-result').count(),1);
   const field=p.getByRole('searchbox',{name:'Поиск запчастей по названию или артикулу'});
   // Clearing the text does not clear the active stock filter. Keep only the
   // filtered results, not the unfiltered root beside them.
   const filteredEmpty=p.waitForResponse(response=>{
    const u=new URL(response.url());
    return u.pathname==='/api/shop/search'&&u.searchParams.get('q')===''&&u.searchParams.get('inStock')==='1';
   });
   await field.fill('');
   await filteredEmpty;
   await p.getByText('Товары · 1',{exact:true}).waitFor();
   assert.equal(await p.getByRole('region',{name:'Разделы каталога'}).count(),0);
   await p.getByRole('button',{name:'Все разделы',exact:true}).waitFor();
   assert.equal(await stock.getAttribute('aria-pressed'),'true');
   await p.getByRole('button',{name:'Фильтры',exact:true}).click();
   // Field is a wrapping label with a caption span and all option text.
   // Resolve the actual select first, and attach both promises together so a
   // selector failure can't be hidden by an unhandled response timeout.
   const voltageSelect=p.locator('label').filter({has:p.getByText('Напряжение',{exact:true})}).locator('select');
   await voltageSelect.waitFor({state:'visible'});
   assert.equal(await voltageSelect.count(),1);
   await Promise.all([p.waitForResponse(response=>{
    const u=new URL(response.url());
    return u.pathname==='/api/shop/search'&&u.searchParams.get('voltage')==='24'&&u.searchParams.get('inStock')==='1';
   }),voltageSelect.selectOption('24')]);
   assert.equal(await voltageSelect.inputValue(),'24');
   await p.getByText('Товары · 1',{exact:true}).waitFor();
   await p.getByRole('button',{name:'Показать товары',exact:true}).click();
   const beforeBrowse=queries.length;
   await p.getByRole('button',{name:'Все разделы',exact:true}).click();
   const browserRegion=p.getByRole('region',{name:'Каталог запчастей',exact:true});
   const savedFilters=browserRegion.getByRole('region',{name:'Сохранённые фильтры',exact:true});
   await savedFilters.getByText('При выборе раздела действуют фильтры: В наличии · Напряжение: 24 В',{exact:true}).waitFor();
   await fits();
   assert.equal(queries.length,beforeBrowse);
   const keptFilters=p.waitForResponse(response=>{
    const u=new URL(response.url());
    return u.pathname==='/api/shop/search'&&u.searchParams.get('category')==='brakes'&&u.searchParams.get('voltage')==='24'&&u.searchParams.get('inStock')==='1';
   });
   await browserRegion.getByRole('button',{name:'Тормозная система',exact:true}).click();
   await keptFilters;
   await p.getByText('Тормозная система · 0',{exact:true}).waitFor();
   await p.getByRole('button',{name:'← К узлам',exact:true}).click();
   await savedFilters.waitFor();
   const otherGroup=browserRegion.getByRole('button',{name:'Оси прицепов',exact:true});
   assert.equal(await otherGroup.count(),0);
   const beforeGroupBack=queries.length;
   await browserRegion.getByRole('button',{name:'← Все разделы каталога',exact:true}).click();
   await otherGroup.waitFor();
   await savedFilters.waitFor();
   await browserRegion.getByRole('button',{name:'← К результатам с фильтрами',exact:true}).waitFor();
   await fits();
   assert.equal(queries.length,beforeGroupBack);
   // Re-enter the original section with exactly the retained filters.
   await Promise.all([p.waitForResponse(response=>{
    const u=new URL(response.url());return u.pathname==='/api/shop/search'&&u.searchParams.get('category')==='brakes'&&u.searchParams.get('voltage')==='24'&&u.searchParams.get('inStock')==='1';
   }),browserRegion.getByRole('button',{name:'Тормозная система',exact:true}).click()]);
   await p.getByText('Тормозная система · 0',{exact:true}).waitFor();
   await p.getByRole('button',{name:'← К узлам',exact:true}).click();
   await savedFilters.waitFor();
   assert.equal(await otherGroup.count(),0);
   const sectionSearch=browserRegion.getByRole('searchbox',{name:'Найти раздел',exact:true});
   await sectionSearch.fill('суппорт');
   await browserRegion.getByRole('button',{name:'Тормозная система',exact:true}).waitFor();
   const beforeReset=queries.length;
   await savedFilters.getByRole('button',{name:'Снять фильтры',exact:true}).press('Enter');
   await savedFilters.waitFor({state:'hidden'});
   assert.equal(await sectionSearch.inputValue(),'суппорт');
   await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Найти раздел');
   await fits();
   assert.equal(queries.length,beforeReset);
   const withoutFilters=p.waitForResponse(response=>{
    const u=new URL(response.url());
    return u.pathname==='/api/shop/search'&&u.searchParams.get('category')==='brakes'&&!u.searchParams.has('voltage')&&!u.searchParams.has('inStock');
   });
   await browserRegion.getByRole('button',{name:'Тормозная система',exact:true}).click();
   await withoutFilters;
   await p.getByText('Тормозная система · 0',{exact:true}).waitFor();
   await p.getByText('Сбросить поиск').click();
   await p.getByRole('region',{name:'Разделы каталога'}).waitFor();
   await field.fill('фона');
   await p.getByText('В раздел «Фонари прицепов» →').click();
   await p.getByText('Фонари прицепов · 2').waitFor();
   await p.getByText('Сбросить поиск').click();
   await findPart();
   await add.click();
   await p.getByRole('button',{name:'Уменьшить: '+product.name}).click();
   await p.getByRole('button',{name:'Корзина, товаров: 0'}).waitFor();
   // Checkout preview must not display a partial subtotal as a final price.
   omitOther=true;
   const addOther=p.getByRole('button',{name:'Добавить: '+other.name,exact:true});
   const removeMissing=p.getByRole('button',{name:'Убрать недоступную позицию',exact:true});
   const chooseGoods=p.getByRole('link',{name:'Выбрать товары',exact:true});
   const partialSubmit=p.getByRole('button',{name:'Оформить заказ',exact:true});
   const amount=label=>p.locator('.journey-total dt').filter({hasText:new RegExp('^'+label+'$')}).locator('xpath=following-sibling::dd[1]');
   await add.click();await addOther.click();
   await p.getByRole('button',{name:'Корзина, товаров: 2'}).click();
   await removeMissing.waitFor();
   await amount('Товары с подтверждённой ценой').waitFor();
   assert.match(await amount('Товары с подтверждённой ценой').innerText(),/3\s*125\s*₽/);
   assert.equal(await amount('Итого').innerText(),'Уточняется');
   await p.getByRole('button',{name:/Самовывоз/}).click();
   assert.ok(await partialSubmit.isDisabled());
   await fits();
   await removeMissing.click();
   await amount('Товары').waitFor();
   assert.match(await amount('Итого').innerText(),/3\s*125\s*₽/);
   await p.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Оформить заказ'&&!b.disabled));
   assert.ok(await partialSubmit.isEnabled());
   await p.getByRole('button',{name:'Меньше',exact:true}).click();
   await chooseGoods.click();await findPart();
   await addOther.click();
   await p.getByRole('button',{name:'Корзина, товаров: 1'}).click();
   await p.locator('.empty').filter({hasText:'Нет доступных позиций. Уберите недоступные товары.'}).waitFor();
   await removeMissing.waitFor();
   assert.equal(await p.getByText('Проверяем актуальную цену и наличие…',{exact:true}).count(),0);
   assert.equal(await p.locator('.journey-total').count(),0);
   assert.equal(await partialSubmit.count(),0);
   await removeMissing.click();
   await chooseGoods.click();
   omitOther=false;
   await p.getByRole('button',{name:'Корзина, товаров: 0'}).waitFor();
   console.log('PASS',w,'checkout partial and all missing price truth without writes');
   await p.getByRole('button',{name:'Выбрать технику',exact:true}).click();
   const garage=p.getByLabel('Техника из гаража',{exact:true});
   await garage.selectOption('trailerId=t1');
   await p.getByText('К карточке прицепа').waitFor();
   await findPart();
   await p.getByText(/Для этой техники пока нет подтверждённых/).waitFor();
   await historyLinks('Покупки по технике','#/shop/history/trailer-t1','Покупки по этому прицепу');
   assert.equal(await p.locator('.shop-result').count(),0);
   await p.getByRole('button',{name:'Сменить технику'}).click();
   await garage.selectOption('vehicleId='+available);
   await p.getByText('КамАЗ 54901 2022',{exact:true}).waitFor();
   assert.ok(!p.url().includes(vin));
   await field.fill('учебная страница техники');
   await p.getByText('Страница 1 из 2',{exact:true}).waitFor();
   // Local fixture keeps the same product on adjacent result pages.
   const inlineCard=p.locator('.shop-result').filter({hasText:product.name});
   const photos=inlineCard.getByRole('button',{name:'Фотографии детали: '+detailName(product),exact:true});
   const specs=inlineCard.getByRole('button',{name:'Характеристики и комплектность: '+detailName(product),exact:true});
   await photos.click();
   await inlineCard.getByText('Дополнительных проверенных фотографий пока нет.',{exact:true}).waitFor();
   await specs.click();
   await inlineCard.locator('.journey-specs').getByText('Напряжение: 24 В',{exact:true}).waitFor();
   assert.deepEqual(detailReads,['gallery','technical']);
   const sameResultQueries=queries.length;
   await p.getByRole('button',{name:'Фильтры',exact:true}).click();
   await p.getByRole('button',{name:'Показать товары',exact:true}).click();
   assert.equal(await photos.getAttribute('aria-expanded'),'true');
   assert.equal(await specs.getAttribute('aria-expanded'),'true');
   assert.equal(queries.length,sameResultQueries);
   assert.deepEqual(detailReads,['gallery','technical']);
   await p.getByRole('button',{name:'Дальше',exact:true}).click();
   await p.getByText('Страница 2 из 2',{exact:true}).waitFor();
   await inlineCard.waitFor();
   assert.equal(await photos.getAttribute('aria-expanded'),'false');
   assert.equal(await specs.getAttribute('aria-expanded'),'false');
   await p.getByRole('button',{name:'Назад',exact:true}).click();
   await p.getByText('Страница 1 из 2',{exact:true}).waitFor();
   await inlineCard.waitFor();
   assert.equal(await photos.getAttribute('aria-expanded'),'false');
   assert.equal(await specs.getAttribute('aria-expanded'),'false');
   assert.equal(await field.inputValue(),'учебная страница техники');
   await p.getByText('КамАЗ 54901 2022',{exact:true}).waitFor();
   assert.deepEqual(detailReads,['gallery','technical']);
   await fits();
   await p.getByRole('button',{name:'Дальше',exact:true}).click();
   await p.getByText('Страница 2 из 2',{exact:true}).waitFor();
   // A failed catalogue page must permit returning without resetting the search or selected truck.
   await p.getByRole('button',{name:'Назад',exact:true}).click();
   await p.getByText('Страница 1 из 2',{exact:true}).waitFor();
   const beforePageFailure=contextPages.length;
   failCataloguePage=true;
   await p.getByRole('button',{name:'Дальше',exact:true}).click();
   await p.getByRole('button',{name:'Повторить поиск',exact:true}).waitFor();
   await p.getByText('Страница 2 · не удалось загрузить',{exact:true}).waitFor();
   assert.equal(await inlineCard.count(),0);
   assert.ok(await p.getByRole('button',{name:'Дальше',exact:true}).isDisabled());
   assert.ok(await p.getByRole('button',{name:'Назад',exact:true}).isEnabled());
   await p.getByRole('button',{name:'Назад',exact:true}).click();
   await p.getByText('Страница 1 из 2',{exact:true}).waitFor();
   await inlineCard.waitFor();
   assert.deepEqual(contextPages.slice(beforePageFailure),[[available,1],[available,0]]);
   assert.equal(await field.inputValue(),'учебная страница техники');
   await p.getByText('КамАЗ 54901 2022',{exact:true}).waitFor();
   assert.deepEqual(writes,[]);
   console.log('PASS catalogue failed page back preserves selection',w,h);
   failCataloguePage=false;
   await p.getByRole('button',{name:'Дальше',exact:true}).click();
   await p.getByText('Страница 2 из 2',{exact:true}).waitFor();
   const newScopeResponse=id=>p.waitForResponse(r=>{
     const u=new URL(r.url());
     return u.pathname==='/api/shop/search'&&u.searchParams.get('q')==='учебная страница техники'&&u.searchParams.get('vehicleId')===id;
   });
   await p.getByRole('button',{name:'Сменить технику'}).click();
   await Promise.all([newScopeResponse(second),garage.selectOption('vehicleId='+second)]);
   await p.getByText('МАЗ 5440',{exact:true}).waitFor();
   await p.getByText('✓ Подходит выбранной технике').waitFor();
   assert.equal(await field.inputValue(),'учебная страница техники');
   assert.ok(contextPages.some(([id,page])=>id===second&&page===0));
   assert.ok(contextPages.filter(([id])=>id===second).every(([,page])=>page===0));
   await p.getByRole('button',{name:'Сменить технику'}).click();
   await Promise.all([newScopeResponse(available),garage.selectOption('vehicleId='+available)]);
   await p.getByText('Страница 1 из 2',{exact:true}).waitFor();
   assert.deepEqual(contextPages.at(-1),[available,0]);
   assert.equal(await field.inputValue(),'учебная страница техники');
   console.log('PASS',w,'garage context switch starts first catalogue page without losing query');
   await field.fill('учебные аналоги');
   await p.getByText('Для этой техники предложений с подтверждённой ценой пока нет.',{exact:false}).waitFor();
   assert.equal(await p.getByText('Аналог для Тест OE-LIGHT',{exact:true}).count(),0);
   assert.equal(await p.getByText('Аналог для Тест OE-ELECTRIC',{exact:true}).count(),0);
   assert.equal(await p.locator('.shop-quote').count(),0,'old server cross quotes must not become a VIN-scoped product');
   assert.equal(await p.getByRole('button',{name:'Скопировать номер',exact:true}).count(),0);
   assert.equal(await p.locator('.shop-quote').getByRole('button',{name:/В корзину|Добавить/}).count(),0);
   await fits();
   await findPart();
   await p.getByText('✓ Подходит выбранной технике').waitFor();
   assert.equal(await p.locator('.shop-result').count(),1);
   await historyLinks('Покупки по технике','#/shop/history/'+available,'Покупки по этой машине');
   console.log('PASS',w,'catalog history links preserve selected truck and trailer');
   const productCard=p.locator('.shop-result').filter({hasText:product.name});
   await productCard.locator('.shop-ready').filter({hasText:/^В наличии$/}).waitFor();
   await add.click();await add.click();
   const partial=productCard.getByText('Локальный остаток: 1 из 2 · срок уточняется',{exact:true});
   await partial.waitFor();
   assert.equal(await productCard.locator('.shop-ready').count(),0,'insufficient local quantity shown as in stock');
   await productCard.getByRole('button',{name:'Уменьшить: '+product.name}).click();
   await productCard.locator('.shop-ready').filter({hasText:/^В наличии$/}).waitFor();
   assert.equal(await partial.count(),0);
   await add.click();
   await partial.waitFor();
   assert.equal(await productCard.locator('.shop-ready').count(),0);
   console.log('PASS',w,'catalog quantity truth follows selected count without writes');
   await p.getByRole('button',{name:'Корзина, товаров: 2'}).click();
   const car=p.locator('main select').first();
   await car.locator('option[value="'+second+'"]').waitFor({state:'attached'});
   assert.equal(await car.inputValue(),available);
   await fits();
   if(process.env.SHOP_SHOTS)await p.screenshot({path:resolve(process.env.SHOP_SHOTS,'cart-'+w+'.png'),fullPage:true});
   await car.selectOption(second);
   await p.getByText(/Нет подтверждения для этой техники/).waitFor();
   await p.getByRole('button',{name:'Меньше'}).last().click();
   await car.locator('option[value="'+second+'"]').waitFor({state:'attached'});
   assert.equal(await car.inputValue(),second);
   await p.getByRole('link',{name:'← Магазин'}).click();
   await p.getByText('МАЗ 5440',{exact:true}).waitFor();
   await p.goto(origin+'/#/shop/cart?vehicleId='+missing);
   await p.getByText(/снимите привязку/).waitFor();
   await p.getByRole('button',{name:/Самовывоз/}).click();
   const submit=p.getByRole('button',{name:'Оформить заказ'});
   assert.ok(await submit.isDisabled());
   await car.selectOption('');
   await p.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Оформить заказ'&&!b.disabled));
   assert.ok(await submit.isEnabled());
   // A compound exact article retains a literal plus on a URL-encoded link.
   const compound='00-123+04', articleLink='/#/shop/parts?article='+encodeURIComponent(compound);
   const scopedRequest=p.waitForRequest(req=>{
     const url=new URL(req.url());
     return url.pathname==='/api/shop/search'&&url.searchParams.get('q')===compound&&url.searchParams.get('vehicleId')===available;
   });
   await p.goto(origin+articleLink+'&vehicleId='+available);
   await scopedRequest;
   assert.equal(await p.getByRole('searchbox',{name:'Поиск запчастей по названию или артикулу'}).inputValue(),compound);
   await p.getByText('✓ Подходит выбранной технике').waitFor();
   const beforeExample=queries.length,beforeAvailability=availabilityReads.length;
   await p.goto(origin+articleLink+'&example=1');
   await p.getByRole('heading',{name:'Проверка поиска по артикулу'}).waitFor();
   assert.equal(await p.locator('code').textContent(),compound);
   assert.equal(queries.length,beforeExample);assert.equal(availabilityReads.length,beforeAvailability);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS buyer context',w,h);
  }finally{await ctx.close();}
 }
 // Test the production route in a fresh session per role, without granting
 // management rights through a client or moderator cabinet.
 for(const role of ['client','moderator','admin']){
  const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',locale:'ru-RU',reducedMotion:'reduce'});
  try{
   const reads=[],writes=[],errors=[];
   const page=await ctx.newPage();
   page.on('pageerror',e=>errors.push(String(e)));
   await ctx.addInitScript(role=>{
     localStorage.setItem('traksos.cookie','1');
     localStorage.setItem('traksos.mode',role);
     localStorage.setItem('traksos.token','fixture-'+role);
   },role);
   await ctx.routeWebSocket('**/ws?*',()=>{});
   await ctx.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url()),path=url.pathname,json=data=>r.fulfill({json:data});
    if(url.origin!==origin)return r.abort();
    if(path==='/api/auth/realtime-ticket'&&req.method()==='POST')return json({ticket:'fixture-only'});
    if(req.method()!=='GET'){writes.push(path);return r.abort();}
    if(path==='/api/me')return json({id:'fixture-'+role,name:'Учебный кабинет',roles:[role]});
    if(path==='/api/me/notifications')return json({unread:0,items:[]});
    if(path==='/api/health')return json({ok:true,sandbox:true});
    if(path.startsWith('/api/admin/shop/'))reads.push(path);
    if(path==='/api/admin/settings')return json({shop:{enabled:false,closedTitle:'Скоро открытие'}});
    if(path==='/api/shop')return json({enabled:false,categories:{light:'Свет'}});
    if(path.startsWith('/api/'))return json([]);
    const file=resolve(root,path==='/'?'index.html':'.'+path);
    if(!file.startsWith(root+'/'))return r.abort();
    return r.fulfill({path:file,contentType:mime[extname(file)]}).catch(()=>r.fulfill({status:404}));
   });
   await page.goto(origin+'/#/admin/section/shop');
   await page.locator('main').first().waitFor();
   if(role==='admin'){
    await page.getByText('Открытых заказов нет',{exact:true}).waitFor();
    assert.ok(reads.includes('/api/admin/shop/orders'));
    await page.getByRole('tab',{name:'Товары',exact:true}).click();
    await page.getByText('Наполнение разделов',{exact:true}).waitFor();
    assert.ok(reads.includes('/api/admin/shop/products'));
    assert.equal(await page.locator('.shop-team [role=tab]').count(),5);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   }else{
    assert.equal(await page.locator('.shop-team').count(),0);
    assert.deepEqual(reads,[]);
   }
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS shop management route',role);
  }finally{await ctx.close();}
 }
 // Repeating a private historical article must never discard its exact asset.
 const repeatVehicle='11111111-2222-4333-8444-000000000101',repeatTrailer='11111111-2222-4333-8444-000000000102';
 const lostVehicle='11111111-2222-4333-8444-000000000103',archivedTrailer='11111111-2222-4333-8444-000000000104';
 const orderBase={id:'repeat-order-fixture',number:91,status:'done',statusName:'Завершён',items:[{...product,productId:product.id,qty:1}],
   total:product.price,delivery:'pickup',createdAt:'2026-12-20T09:00:00Z',orderId:'obsolete-repair-job',bookingId:'obsolete-booking'};
 const vehicleOrder={...orderBase,vehicleId:repeatVehicle,vehicle:{brand:'КамАЗ',model:'54901'},garageTrailerId:null,trailer:null};
 const trailerOrder={...orderBase,vehicleId:null,vehicle:null,garageTrailerId:repeatTrailer,trailer:{brand:'Тонар',model:'9746'}};
 const cancelledOrder={...vehicleOrder,status:'cancelled',statusName:'Отменён',cancelReason:'Учебная причина отмены',
   courierStatus:null,courierReceivedAt:null,canConfirmCourierReceipt:false};
 const historicalOrder={...vehicleOrder,statusName:'Получен',total:3000000,goodsTotal:3000000,deliveryPrice:0,items:[
   {productId:product.id,name:'Учебная историческая деталь',brand:'Учебная марка',article:'HIST-001',price:1234567,qty:2},
   {productId:other.id,name:'Учебная старая позиция',brand:'Учебная марка',article:'HIST-002',qty:1}
 ]};
 const cases=[
  {name:'historical line price truth 390',path:'',order:historicalOrder,closedShop:true,priceHistory:true},
  {name:'historical line price truth 1440',path:'',order:historicalOrder,closedShop:true,priceHistory:true,width:1440},
  {name:'cancelled history refund truth 390',path:'',order:cancelledOrder,closedShop:true},
  {name:'cancelled history refund truth 1440',path:'',order:cancelledOrder,closedShop:true,width:1440},
  {name:'history failed page returns to prior page 390',path:'',order:vehicleOrder,historyRecovery:true},
  {name:'history failed page returns to prior page 1440',path:'',order:vehicleOrder,historyRecovery:true,width:1440},
  {name:'vehicle history repeat',path:'/'+repeatVehicle,order:vehicleOrder,suffix:'?vehicleId='+repeatVehicle,confirmed:true},
  {name:'trailer history repeat',path:'/trailer-'+repeatTrailer,order:trailerOrder,suffix:'?trailerId='+repeatTrailer,confirmed:true},
  {name:'unscoped history retains source vehicle',path:'',order:vehicleOrder,suffix:'?vehicleId='+repeatVehicle,confirmed:true},
  {name:'foreign or missing vehicle',path:'',order:{...vehicleOrder,vehicleId:lostVehicle},suffix:'?vehicleId='+lostVehicle,forbidden:true},
  {name:'archived trailer',path:'',order:{...trailerOrder,garageTrailerId:archivedTrailer},suffix:'?trailerId='+archivedTrailer,forbidden:true},
  {name:'invalid vehicle ID',path:'',order:{...vehicleOrder,vehicleId:'foreign-opaque'},blocked:true},
  {name:'invalid trailer ID',path:'',order:{...trailerOrder,garageTrailerId:'invalid'},blocked:true},
  {name:'ambiguous both IDs',path:'',order:{...vehicleOrder,garageTrailerId:repeatTrailer},blocked:true},
  {name:'orphan snapshot cannot become generic',path:'',order:{...vehicleOrder,vehicleId:null},blocked:true},
  {name:'filtered history mismatch',path:'/'+repeatVehicle,order:trailerOrder,blocked:true},
  {name:'genuinely unbound order',path:'',order:{...orderBase,vehicleId:null,vehicle:null,garageTrailerId:null,trailer:null},suffix:''},
  {name:'analogue preserves asset and requires recheck',path:'/'+repeatVehicle,order:vehicleOrder,suffix:'?vehicleId='+repeatVehicle,analog:true,confirmed:false},
 ];
 for(const c of cases){
  const ctx=await browser.newContext({viewport:{width:c.width??390,height:c.width===1440?900:844},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
  try{
   const reads=[],writes=[],errors=[],historyReads=[],priceLookups=[];const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));
   await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-repeat');});
   await ctx.routeWebSocket('**/ws?*',()=>{});
   await ctx.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url()),path=url.pathname,json=data=>r.fulfill({json:data});
    if(url.origin!==origin)return r.abort();
    if(path==='/api/auth/realtime-ticket'&&req.method()==='POST')return json({ticket:'fixture-only'});
    if(req.method()!=='GET'){writes.push(req.method()+' '+path);return r.abort();}
    if(path==='/api/me')return json({id:'repeat-client',name:'Учебный клиент',roles:['client']});
    if(path==='/api/me/notifications')return json({unread:0,items:[]});
    if(path==='/api/health')return json({ok:true,sandbox:true});
    if(path==='/api/vehicles')return json([{id:repeatVehicle,brand:'КамАЗ',model:'54901',year:2022}]);
    if(path==='/api/me/mini-trailers')return json({items:[{id:repeatTrailer,brand:'Тонар',model:'9746'},{id:archivedTrailer,archived_at:'2026-12-20',brand:'Архивный'}]});
    if(path==='/api/shop')return json({enabled:!c.closedShop,checkoutIdempotencyVersion:1,delivery:{pickup:true},categories:{light:'Свет'},products:[]});
    if(c.closedShop&&path==='/api/support/page')return json({status:'open',page:1,pageSize:30,total:0,serverNow:'2026-12-20T09:00:00Z',items:[]});
    if(path==='/api/shop/history'){
      const page=Number(url.searchParams.get('page'));historyReads.push(page);
      if(c.historyRecovery&&page===1)return r.fulfill({status:503,json:{error:'Учебный 503'}});
      return json({items:[c.order],hasMore:!!c.historyRecovery,page:0});
    }
    if(c.priceHistory&&/^\/api\/shop\/(products|search|selection|catalog)(?:\/|$)/.test(path))priceLookups.push(path);
    if(path==='/api/shop/products/'+product.id+'/analogs')return json({enabled:true,items:[other],compatibilityConfirmed:false});
    if(path==='/api/shop/selection'){
      reads.push(url.searchParams.toString());
      if(c.forbidden)return r.fulfill({status:403,json:{message:'Техника недоступна'}});
      return json({fitmentVersion:1,products:[{...(c.analog?other:product),fitConfirmed:c.confirmed===true}]});
    }
    if(path.startsWith('/api/'))return json([]);
    const file=resolve(root,path==='/'?'index.html':'.'+path);
    if(!file.startsWith(root+'/'))return r.abort();
    return r.fulfill({path:file,contentType:mime[extname(file)]}).catch(()=>r.fulfill({status:404}));
   });
   await p.goto(origin+'/#/shop/history'+c.path);
   await p.getByText('Заказ №91', {exact:false}).waitFor();
   if(c.priceHistory){
    const row=p.locator('.journey-order');
    await row.getByText(/^Заказ №91 · 30\s*000 ₽$/).waitFor();
    await row.getByText('Получен',{exact:true}).waitFor();
    const date=await p.evaluate(iso=>new Date(iso).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}),c.order.createdAt);
    await row.getByText(date+' · Самовывоз',{exact:true}).waitFor();
    await row.getByText('Для: КамАЗ 54901',{exact:true}).waitFor();
    await row.getByText('Указанные цены сохранены при оформлении заказа. Они не подтверждают оплату или текущую цену.',{exact:true}).waitFor();
    const known=row.locator('.journey-line').filter({hasText:'Учебная историческая деталь'});
    await known.getByText('Учебная марка · HIST-001',{exact:true}).waitFor();
    await known.getByText('× 2',{exact:true}).waitFor();
    await known.getByText(/^Цена в заказе: 12\s*345,67 ₽ за шт\. · Сумма строки: 24\s*691,34 ₽$/).waitFor();
    const missing=row.locator('.journey-line').filter({hasText:'Учебная старая позиция'});
    await missing.getByText('Учебная марка · HIST-002',{exact:true}).waitFor();
    await missing.getByText('Цена в заказе не указана.',{exact:true}).waitFor();
    assert.equal(await missing.getByText(/Сумма строки:/).count(),0);
    assert.equal(await row.getByRole('button',{name:/Повторить|Найти аналоги|В корзину|Отменить заказ|Возврат|Вернуть|Оформить заказ|Оплатить/i}).count(),0);
    assert.deepEqual(historyReads,[0]);assert.deepEqual(priceLookups,[]);assert.deepEqual(reads,[]);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    console.log('PASS historical line price is recorded order price not payment or quote',c.name);
    continue;
   }
   if(c.closedShop){
    const row=p.locator('.journey-order');
    await row.getByText('Отменён',{exact:true}).waitFor();
    await row.getByText('Отменён: Учебная причина отмены',{exact:true}).waitFor();
    await row.getByText('Отмена заказа не подтверждает возврат денег. Если заказ был оплачен, уточните возврат в поддержке.',{exact:true}).waitFor();
    assert.equal(await row.getByRole('button',{name:/Повторить|Найти аналоги|В корзину|Отменить заказ|Возврат|Вернуть|Оформить заказ|Оплатить/i}).count(),0);
    const support=row.getByRole('link',{name:'Открыть поддержку',exact:true});
    assert.equal(await support.getAttribute('href'),'#/support');
    await support.click();await p.waitForURL(u=>u.hash==='#/support');
    await p.getByRole('heading',{name:'Поддержка',exact:true}).waitFor();
    await p.getByText('Обращений по выбранным условиям нет',{exact:true}).waitFor();
    assert.deepEqual(historyReads,[0]);assert.deepEqual(reads,[]);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    console.log('PASS cancelled history does not confirm refund and opens ordinary support',c.name);
    continue;
   }
   if(c.historyRecovery){
    await p.getByRole('button',{name:'Дальше',exact:true}).click();
    await p.getByRole('button',{name:'Повторить загрузку истории',exact:true}).waitFor();
    assert.equal(await p.getByText('Заказ №91',{exact:false}).count(),0);
    assert.equal(await p.getByRole('button',{name:'Дальше',exact:true}).isEnabled(),false);
    await p.getByRole('button',{name:'Назад',exact:true}).click();
    await p.getByText('Заказ №91',{exact:false}).waitFor();
    assert.equal(new URL(p.url()).hash,'#/shop/history');
    assert.deepEqual(historyReads,[0,1,0]);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    console.log('PASS history failed page returns to previous:',c.name);
    continue;
   }
   if(c.blocked){
    await p.getByText('Техника исходного заказа не подтверждена.',{exact:false}).waitFor();
    assert.equal(await p.getByRole('button',{name:'Повторить',exact:true}).count(),0,c.name);
    assert.equal(await p.getByRole('button',{name:'Найти аналоги',exact:true}).count(),0,c.name);
    assert.deepEqual(reads,[]);
   }else{
    if(c.analog){
     await p.getByRole('button',{name:'Найти аналоги',exact:true}).click();
     await p.getByText('Внимание: взаимозаменяемость артикула',{exact:false}).waitFor();
     await p.getByRole('button',{name:'В корзину',exact:true}).click();
    }else await p.getByRole('button',{name:'Повторить',exact:true}).click();
    await p.waitForURL(u=>u.hash.startsWith('#/shop/cart'));
    assert.equal(new URL(p.url()).hash,'#/shop/cart'+c.suffix,c.name+' route');
    await p.waitForFunction(()=>document.querySelector('main')?.textContent?.includes('Корзина'));
    for(let i=0;i<100&&!reads.length;i++)await p.waitForTimeout(25);
    assert.ok(reads.length>0,c.name+' selection');
    for(const read of reads){
     const x=new URLSearchParams(read),want=new URLSearchParams(c.suffix);
     assert.equal(x.get('vehicleId'),want.get('vehicleId'),c.name);
     assert.equal(x.get('trailerId'),want.get('trailerId'),c.name);
     assert.equal(x.has('bookingId'),false,c.name);
    }
    if(c.confirmed)await p.getByText('Совместимость подтверждена',{exact:false}).waitFor();
    if(c.analog)await p.getByText('Нет подтверждения для этой техники.',{exact:false}).waitFor();
    if(c.forbidden)await p.getByText('Техника недоступна',{exact:true}).waitFor();
    if(c.forbidden||c.analog){
     const submit=p.getByRole('button',{name:'Оформить заказ',exact:true});
     if(await submit.count())assert.equal(await submit.isEnabled(),false,c.name+' must fail closed');
    }
   }
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS history repeat scope:',c.name);
  }finally{await ctx.close();}
 }
}finally{await browser.close();}

// The dedicated component fixture also exercises delayed responses and auth changes.
await import('./shop-diagnostic-references.mjs');
