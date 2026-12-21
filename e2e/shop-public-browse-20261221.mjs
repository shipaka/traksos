import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';

const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const origin='http://guest-shop-preview.invalid';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const item={name:'Учебный разъём',brand:'Учебная марка',article:'SYNTHETIC'+ 'LONG'.repeat(19),category:'Розетки',retailPrice:123456};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
try {
 for(const [width,height] of [[320,568],[390,844],[1440,900]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try {
   const api=[],errors=[];
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
   await ctx.addCookies([{name:'synthetic_cookie',value:'must_not_send',url:origin}]);
   await ctx.addInitScript(()=>{
    localStorage.setItem('traksos.cookie','1');
    window.previewReads=[];
    const original=window.fetch;
    window.fetch=function(input,init){
     if(String(input).includes('/api/public/shop?')) window.previewReads.push(init?.credentials);
     return original.call(this,input,init);
    };
   });
   await ctx.routeWebSocket('**/*',()=>{});
   await ctx.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url()),path=url.pathname,json=data=>r.fulfill({json:data});
    if(path.startsWith('/api/'))api.push({method:req.method(),path,origin:url.origin,query:url.searchParams.get('q'),headers:await req.allHeaders()});
    if(url.origin!==origin||req.method()!=='GET')return r.abort();
    if(path==='/api/public/shop'){
     const query=url.searchParams.get('q');
     return json(query==='закрыто'?{available:false,items:[]}:{available:true,items:query==='нет детали'?[]:[item]});
    }
    // The shared layout loads public legal copy independently of the storefront.
    if(path==='/api/legal')return json({});
    if(path==='/api/health')return json({ok:true,sandbox:true});
    if(path.startsWith('/api/'))return r.abort();
    const file=resolve(root,path==='/'?'index.html':'.'+path);
    if(!file.startsWith(root+'/'))return r.abort();
    return r.fulfill({path:file,contentType:mime[extname(file)]}).catch(()=>r.fulfill({status:404}));
   });
   await page.goto(origin+'/#/shop-preview');
   const main=page.getByRole('main').filter({has:page.getByRole('heading',{name:'Магазин запчастей TrakSOS',exact:true})});
   const card=main.getByRole('article').filter({hasText:item.name});
   await card.getByText(item.name,{exact:true}).waitFor();
   await card.getByText("Фото пока нет",{exact:true}).waitFor();
   assert.equal(await card.locator("img").count(),0);
   assert.match(await card.innerText(),/Цена для клиента:\s*1[\s\u00a0\u202f]?234,56\s*₽/u);
   await card.getByText(item.brand+' · '+item.article,{exact:true}).waitFor();
   assert.equal(await main.getByRole('link',{name:/корзин|оформ|купить/i}).count(),0);
   assert.equal(await main.getByRole('button',{name:/корзин|оформ|купить/i}).count(),0);
   await main.getByText('Пока только просмотр. Заказы и оплата недоступны.',{exact:true}).waitFor();
   assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=document.documentElement.clientWidth+1));
   await page.screenshot({path:`e2e/shots/shop-preview-synthetic-${width}.png`,fullPage:true,animations:'disabled'});
   for(const [query,message] of [['нет детали','Ничего не найдено.'],['закрыто','Витрина пока закрыта.']]){
   const slot=card.locator('.public-shop-photo-placeholder');
   assert.equal(await slot.textContent().then(x=>x.trim()),'Фото пока нет');
   const photo=await slot.boundingBox();
   const geometry=await slot.evaluate(el=>{
    const nodes=[];
    for(let n=el;n&&nodes.length<6;n=n.parentElement){
     const c=getComputedStyle(n), r=n.getBoundingClientRect();
     nodes.push({tag:n.tagName,cls:n.className,inline:n.getAttribute('style'),rect:r.toJSON(),
      computed:Object.fromEntries(['height','minHeight','maxHeight','blockSize','aspectRatio','transform','zoom','display','writingMode'].map(k=>[k,c[k]]))});
    }
    return {nodes,viewport:[innerWidth,innerHeight,document.documentElement.clientWidth,window.visualViewport?.scale],
     assets:[...document.querySelectorAll('script[src],link[rel="stylesheet"]')].map(n=>n.getAttribute('src')??n.getAttribute('href'))};
   });
   const cardBox=await card.boundingBox();
   assert.ok(photo && photo.height>=112 && photo.height<=170,JSON.stringify({photo,geometry}));
   assert.ok(cardBox && cardBox.width<=420 && cardBox.height<=440,JSON.stringify({cardBox,geometry}));
   assert.equal(await page.getByRole('button',{name:/Наш ИИ-помощник/i}).count(),0);
   await mkdir('e2e/shots',{recursive:true});
    await main.getByLabel('Название, марка детали или артикул').fill(query);
    await main.getByRole('button',{name:'Найти',exact:true}).click();
    await main.getByRole('status').filter({hasText:message}).waitFor();
    assert.equal(await main.getByRole('article').count(),0);
   }
   const publicReads=api.filter(x=>x.path==='/api/public/shop');
   assert.deepEqual(publicReads.map(x=>x.query),['','нет детали','закрыто']);
   assert.ok(publicReads.every(x=>!x.headers.cookie&&!x.headers.authorization));
   assert.deepEqual(await page.evaluate(()=>window.previewReads),['omit','omit','omit']);
   assert.ok(api.every(x=>x.method==='GET'&&x.origin===origin&&['/api/public/shop','/api/health','/api/legal'].includes(x.path)),JSON.stringify(api.map(x=>[x.origin,x.path,x.method])));
   assert.deepEqual(errors,[]);
   console.log('PASS isolated anonymous shop preview',width,height);
  }finally{await ctx.close();}
 }
}finally{await browser.close();}
