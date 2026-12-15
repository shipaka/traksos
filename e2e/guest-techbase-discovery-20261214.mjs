import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium,devices } from 'playwright';
const base=new URL(process.env.BASE_URL??'http://127.0.0.1:8080');
assert.ok(['127.0.0.1','localhost'].includes(base.hostname),'local test environment only');
const shots='e2e/shots/guest-techbase-discovery';
await mkdir(shots,{recursive:true});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {});
const cardPath='/api/public/techbase/materials/isuzu-n-4hk1-nox-v1403';
const status=async(path)=> (await fetch(new URL(path,base))).status;
assert.equal(await status(cardPath+'/r2'),404);
assert.equal(await status('/api/public/techbase/materials/maz-dch8167-1-can-reference/r1'),404);
assert.equal(await status('/api/techbase/materials/isuzu-n-4hk1-nox-v1403/r1?audience=master'),401);
assert.equal(await status('/api/techbase/dtc?audience=master'),401);
const phone=devices['Pixel 7'];
try{
 for(const [width,height,surface] of [[1440,900,'pc'],[980,780,'desktop-touch'],[390,844,'mobile'],[320,568,'mobile'],[568,320,'mobile']]){
  const context=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',
   reducedMotion:height<=568?'reduce':'no-preference',hasTouch:surface!=='pc',
   ...(surface==='mobile'?{isMobile:true,userAgent:phone.userAgent}:{})});
  const p=await context.newPage(), writes=[], errors=[];
  p.setDefaultTimeout(8500);p.on('pageerror',e=>errors.push(String(e)));
  try{
   await context.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
   await context.route('**/*',r=>{
    const q=r.request(),u=new URL(q.url());
    if(q.method()!=='GET'){writes.push(u.pathname);return r.abort();}
    return u.origin===base.origin?r.continue():r.abort();
   });
   const company=()=>p.goto(new URL('/#/company',base).href);
   const entered=async()=>{
    await p.waitForURL(u=>u.hash==='#/explore/tech');
    await p.getByRole('heading',{name:'ТехБаза TrakSOS',exact:true}).waitFor();
    assert.equal(await p.getByRole('textbox',{name:'Телефон',exact:false}).count(),0);
    await p.getByRole('searchbox',{name:'Марка, модель или код ошибки'}).fill('U029D');
    await p.getByRole('button',{name:'Найти',exact:true}).click();
    await p.getByRole('button',{name:/Isuzu N-Series.*NOx/}).click();
    const card=p.getByRole('article',{name:/Isuzu N-Series.*NOx/});
    await card.getByRole('heading',{name:'Что проверить сначала'}).waitFor();
    assert.equal(await card.getByRole('figure').getByRole('listitem').count(),3);
    assert.equal(await card.getByRole('link').count(),0);
    const heading=card.getByRole('heading',{name:/Isuzu N-Series.*NOx/});
    await heading.scrollIntoViewIfNeeded();
    assert.equal(await heading.evaluate(el=>{
      const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }),true,'card title must be visible and not clipped or covered');
    await p.screenshot({path:shots+'/'+width+'-public-card.png',fullPage:true});
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
   };
   await company();
   await p.getByRole('heading',{name:'Компания TrakSOS',exact:true}).waitFor();
   if(surface!=='mobile'){
    const q=p.getByRole('combobox',{name:'Поиск разделов и услуг',exact:true});
    const options=p.getByRole('listbox',{name:'Найденные разделы'});
    const tech=options.getByRole('option',{name:/ТехБаза/});
    const openSearch=async()=>{
     await p.locator('.track-site-search-wrap .track-site-search-icon').click();
     await q.waitFor({state:'visible'});
     assert.equal(await q.evaluate(e=>document.activeElement===e),true,'clicking the visible magnifier focuses the expanded field');
    };
    await openSearch();
    for(const text of ['ТехБаза','техбаза','техническая база']){
     await q.fill(text);
     await tech.waitFor();
     assert.equal(await tech.count(),1);
     assert.equal(await tech.getAttribute('href'),'#/explore/tech');
     assert.equal(await q.getAttribute('aria-activedescendant'),await tech.getAttribute('id'));
    }
    await q.press('Escape');
    await options.waitFor({state:'hidden'});
    assert.equal(await q.evaluate(e=>document.activeElement===e),true);
    await q.fill('запчасти');
    await options.getByRole('option',{name:/Запчасти и аналоги/}).waitFor();
    await q.fill('техническая база');
    await tech.waitFor();
    await p.screenshot({path:shots+'/'+width+'-search.png'});
    await q.press('Enter');await entered();
    await company();
    await openSearch();await q.fill('ТехБаза');
    await tech.click();await entered();
   }else{
    const opener=p.locator('details.guest-mobile-catalog > summary');
    await opener.click();
    const menu=p.getByRole('navigation',{name:'Возможности TrakSOS',exact:true});
    const entry=menu.getByRole('link',{name:'ТехБаза',exact:true});
    await entry.waitFor();
    assert.equal(await entry.count(),1);
    assert.equal(await entry.getAttribute('href'),'#/explore/tech');
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    await p.screenshot({path:shots+'/'+width+'-menu.png'});
    await entry.click();await entered();
   }
   await p.getByRole('searchbox',{name:'Марка, модель или код ошибки'}).fill('Actros 2010');
   await p.getByRole('button',{name:'Найти',exact:true}).click();
   await p.getByText('В открытом разделе пока нет карточек по этому запросу.',{exact:true}).waitFor();
   await p.getByRole('searchbox',{name:'Марка, модель или код ошибки'}).fill('Actros 2013');
   await p.getByRole('button',{name:'Найти',exact:true}).click();
   await p.getByRole('heading',{name:'Найдено материалов: 20',exact:true}).waitFor();
   const vehicle=p.getByRole('combobox',{name:'Марка и модель',exact:true});
   const system=p.getByRole('combobox',{name:'Система',exact:true});
   await p.getByRole('heading',{name:'Mercedes-Benz · Actros MP4',exact:true}).waitFor();
   assert.equal(await system.isDisabled(),true);
   await vehicle.selectOption({label:'Mercedes-Benz · Actros MP4'});
   await p.locator('summary').filter({hasText:'КПП 715 · PowerShift 3'}).waitFor();
   await p.locator('summary').filter({hasText:'Тормозная система · ABS/EBS'}).waitFor();
   await system.selectOption({label:'КПП 715 · PowerShift 3'});
   await p.getByRole('heading',{name:'Найдено материалов: 3',exact:true}).waitFor();
   const gearbox=p.getByRole('button',{name:/Actros MP4.*A5 TCM/});
   await gearbox.click();
   await p.getByRole('article',{name:/Actros MP4.*A5 TCM/}).waitFor();
   await p.getByRole('button',{name:'К списку материалов',exact:true}).click();
   await p.waitForFunction(() => document.activeElement?.textContent?.includes('A5 TCM'));
   assert.equal(await system.inputValue(),'КПП 715 · PowerShift 3');
   await system.selectOption({label:'Тормозная система · ABS/EBS'});
   await p.getByRole('heading',{name:'Найдено материалов: 4',exact:true}).waitFor();
   assert.equal(await gearbox.count(),0);
   const ebs=p.getByRole('button',{name:/Actros MP4.*A20\/A20a/});
   await ebs.click();
   await p.getByRole('article',{name:/Actros MP4.*A20\/A20a/}).waitFor();
   assert.equal(new URL(p.url()).hash,'#/explore/tech');
   await p.getByRole('button',{name:'К списку материалов',exact:true}).click();
   await p.waitForFunction(() => document.activeElement?.textContent?.includes('A20/A20a'));
   assert.equal(await system.inputValue(),'Тормозная система · ABS/EBS');
   if(width===390||width===1440) await p.screenshot({path:shots+'/'+width+'-actros-system-chooser.png',fullPage:true});
   for (const label of ['Кабина и рама · бортовая электроника','Пневмоподвеска · уровень рамы','Пневмосистема · подготовка воздуха']) {
    await system.selectOption({label});
    await p.locator('summary').filter({hasText:label}).waitFor();
   }
   for (const [query, match, warning, slug] of [
      ['Actros 963 2013 PowerShift', /Actros MP4.*A5 TCM/, /31\.05\.2013/, 'powershift-a5-tcm'],
      ['актрос 963 ABS/EBS', /Actros MP4.*A20\/A20a/, /Z1H Wabco/, 'ebs-front-axle-modulator'],
      ['Actros 2013 CLCS', /Actros MP4.*A26 CLCS/, /только при совпадении исполнения/, 'air-suspension-a26-clcs'],
      ['Actros 2013 CGW', /Actros MP4.*A2 CGW/, /поздний ASAM/, 'cab-frame-a2-cgw'],
      ['Actros 2013 EAPU', /Actros MP4.*A18 EAPU/, /B1C\/B1D\/B1E/, 'eapu-variants'],
      ['Actros 963 CPC', /Actros MP4.*A3 CPC/, /Не переносить на CPC5/, 'powertrain-a3-cpc'],
   ]) {
    await p.getByRole('searchbox',{name:'Марка, модель или код ошибки'}).fill(query);
    await p.getByRole('button',{name:'Найти',exact:true}).click();
    const apiPath='/api/public/techbase/materials/mercedes-actros-mp4-'+slug;
    const response=p.waitForResponse(r=>new URL(r.url()).pathname===apiPath+'/r1');
    await p.getByRole('button',{name:match}).click();
    assert.equal((await response).status(),200);
    const card=p.getByRole('article',{name:match});
    await card.getByText(warning).waitFor();
    await card.getByRole('heading',{name:'Что это за узел'}).waitFor();
    assert.equal(await card.getByRole('figure').getByRole('listitem').count(),3);
    assert.equal(await card.getByRole('link').count(),0);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    assert.equal(await status(apiPath+'/r2'),404);
    if(width===390||width===1440) await p.screenshot({path:shots+'/'+width+'-actros-'+slug+'.png',fullPage:true});
   }
   await p.goBack();
   await p.getByRole('heading',{name:'Компания TrakSOS',exact:true}).waitFor();
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
   console.log('PASS guest TechBase search and menu',surface,width,height);
  }finally{await context.close();}
 }
}finally{await browser.close();}
