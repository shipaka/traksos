import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const origin='http://parts-shop-test.invalid';
const available='11111111-2222-4333-8444-000000000001', missing='11111111-2222-4333-8444-000000000002';
const second='11111111-2222-4333-8444-000000000003';
const product={id:'p1',name:'Фонарь задний левый',brand:'Тест',article:'AB-123',price:312500,inStock:true};
const other={...product,id:'p2',name:'Фонарь задний правый',article:'LONG'.repeat(18),inStock:false,leadDays:4,hasPhoto:true};
const vin='XTC549010N0123456';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
try {
 for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]]){
  const ctx=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
   const writes=[],errors=[];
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
    if(path==='/api/shop')return json({enabled:true,checkoutIdempotencyVersion:1,delivery:{pickup:true},products:[],categoryGroups:[],categories:{}});
    if(path==='/api/shop/selection')return json({products:[product,other].filter(x=>url.searchParams.get('ids').split(',').includes(x.id))});
    if(path==='/api/shop/search')return json({items:[product,other],total:2,page:0,limit:24});
    if(path==='/api/shop/search'||path==='/api/shop/catalog/search'){

     return json({enabled:true,items:[],total:0,page:0,limit:24});
    }
    if(path.startsWith('/api/'))return json([]);
    const file=resolve(root,path==='/'?'index.html':'.'+path);
    if(!file.startsWith(root+'/'))return r.abort();
    return r.fulfill({path:file,contentType:mime[extname(file)]}).catch(()=>r.fulfill({status:404}));
   });
   await p.goto(origin+'/#/shop');
   await p.locator('.shop-account').getByText('Учебный клиент').waitFor();
   const add=p.getByRole('button',{name:'Добавить: '+product.name});
   await add.waitFor();
   await fits();
   if(process.env.SHOP_SHOTS)await p.screenshot({path:resolve(process.env.SHOP_SHOTS,'catalog-'+w+'.png'),fullPage:true});
   await p.getByRole('button',{name:'Выбрать технику',exact:true}).click();
   const garage=p.getByLabel('Техника из гаража',{exact:true});
   await garage.selectOption('trailerId=t1');
   await p.getByText('К карточке прицепа').waitFor();
   await p.getByRole('button',{name:'Сменить технику'}).click();
   await garage.selectOption('vehicleId='+available);
   await p.getByText('КамАЗ 54901 2022',{exact:true}).waitFor();
   assert.ok(!p.url().includes(vin));
   await add.click();
   await p.getByRole('button',{name:'Добавить: '+other.name}).click();
   await p.getByRole('button',{name:'Корзина, товаров: 2'}).click();
   const car=p.locator('main select').first();
   await car.locator('option[value="'+second+'"]').waitFor({state:'attached'});
   assert.equal(await car.inputValue(),available);
   await fits();
   if(process.env.SHOP_SHOTS)await p.screenshot({path:resolve(process.env.SHOP_SHOTS,'cart-'+w+'.png'),fullPage:true});
   await car.selectOption(second);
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
   assert.ok(await submit.isEnabled());
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS buyer context',w,h);
  }finally{await ctx.close();}
 }
}finally{await browser.close();}
