import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';

const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const origin='http://parts-photo-layout.invalid';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const cases=[['wide',280,56],['portrait',56,280],['missing',0,0],['broken',0,0]];
const products=cases.map(([key],i)=>({
 id:'11111111-2222-4333-8444-00000000000'+(i+1),key,name:'Тестовая деталь '+key,brand:'Fixture',
 article:'ARTICUL'+key.toUpperCase().repeat(14),spec:'Учебный товар без поставщика',
 category:'socket',price:999999,stock:0,inStock:false,leadDays:999,
 hasPhoto:key!=='missing',photoVersion:1,
}));
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
try {
 for(const [w,h] of [[320,568],[390,844],[1440,900]]){
  const ctx=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',
   ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try {
   const writes=[],errors=[],photos=[];
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
   await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-photo-layout');});
   await ctx.routeWebSocket('**/ws?*',()=>{});
   await ctx.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url()),path=url.pathname,json=data=>r.fulfill({json:data});
    if(url.origin!==origin)return r.abort();
    if(path==='/api/auth/realtime-ticket'&&req.method()==='POST')return json({ticket:'fixture-only'});
    if(req.method()!=='GET'){writes.push(req.method()+' '+path);return r.abort();}
    if(path==='/api/me')return json({id:'fixture-client',name:'Учебный клиент',roles:['client']});
    if(path==='/api/me/notifications')return json({unread:0,items:[]});
    if(path==='/api/health')return json({ok:true,sandbox:true});
    if(path==='/api/shop')return json({enabled:true,orderingEnabled:true,products:[],categoryGroups:[],categories:{socket:'Розетки'}});
    if(path==='/api/shop/search')return json({items:products,total:products.length,page:0,limit:24,technicalFilterVersion:1});
    if(path==='/api/shop/catalog/search')return json({enabled:true,items:[],total:0});
    const match=/^\/api\/shop\/products\/([^/]+)\/photo$/.exec(path);
    if(match){
     const key=products.find(x=>x.id===match[1])?.key;photos.push(key);
     const [,width,height]=cases.find(x=>x[0]===key)??[];
     if(!width||!height)return r.fulfill({status:404});
     return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><rect width="100%" height="100%" fill="blue"/></svg>'});
    }
    if(path.startsWith('/api/'))return json([]);
    const file=resolve(root,path==='/'?'index.html':'.'+path);
    if(!file.startsWith(root+'/'))return r.abort();
    return r.fulfill({path:file,contentType:mime[extname(file)]}).catch(()=>r.fulfill({status:404}));
   });
   await page.goto(origin+'/#/shop');
   await page.locator('a[href="#/shop/parts"]').click();
   const find=page.getByRole('searchbox',{name:'Поиск запчастей по названию или артикулу'});
   await find.fill('деталь');
   for(const [key,width,height] of cases){
    const product=products.find(x=>x.key===key);
    const add=page.getByRole('button',{name:'Добавить: '+product.name,exact:true});
    await page.waitForFunction(label=>{
     const button=[...document.querySelectorAll('button[aria-label]')].find(x=>x.getAttribute('aria-label')===label);
     if(!button||!button.getClientRects().length)return false;
     button.scrollIntoView({block:'center',behavior:'instant'});
     return true;
    },'Добавить: '+product.name);
    const card=page.locator('.card').filter({has:add});
    await card.getByText(product.article,{exact:false}).waitFor();
    await card.getByText('Под заказ · от 999 дн.',{exact:true}).waitFor();
    if(width){
     const img=card.locator('img');
     await page.waitForFunction(({id,width,height})=>{
      const image=[...document.images].find(x=>x.src.includes(id));
      if(!image)return false;
      image.scrollIntoView({block:'center',behavior:'instant'});
      return image.complete&&image.naturalWidth===width&&image.naturalHeight===height;
     },{id:product.id,width,height});
     assert.equal(await img.evaluate(x=>getComputedStyle(x).objectFit),'contain');
    }else{
     await card.locator('.shop-thumb svg').waitFor();
     assert.equal(await card.locator('img').count(),0);
    }
    const bounds=await card.evaluate(el=>{
     const root=el.getBoundingClientRect(),button=el.querySelector('button[aria-label^="Добавить:"]').getBoundingClientRect();
     return {cardWidth:root.width,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,buttonRight:button.right,cardRight:root.right,viewport:document.documentElement.clientWidth};
    });
    assert.ok(bounds.cardWidth<=w+1&&bounds.viewport<=w+1,JSON.stringify(bounds));
    assert.ok(bounds.scrollWidth<=bounds.clientWidth+1&&bounds.buttonRight<=bounds.cardRight,JSON.stringify(bounds));
   }
   assert.deepEqual([...new Set(photos)].sort(),['broken','portrait','wide']);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS isolated shop photos',w,h);
  }finally{await ctx.close();}
 }
}finally{await browser.close();}
