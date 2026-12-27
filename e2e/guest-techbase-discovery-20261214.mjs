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
  let failCardOnce=true;const initialCardReads=[];
  p.setDefaultTimeout(8500);p.on('pageerror',e=>errors.push(String(e)));
  try{
   await context.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
   await context.route('**/*',r=>{
    const q=r.request(),u=new URL(q.url());
    if(q.method()!=='GET'){writes.push(u.pathname);return r.abort();}
    if(u.origin===base.origin&&u.pathname===cardPath+'/r1'){
     initialCardReads.push(u.pathname);
     if(failCardOnce){failCardOnce=false;return r.fulfill({status:503,contentType:'application/json',body:'{}'});}
    }
    return u.origin===base.origin?r.continue():r.abort();
   });
   const company=()=>p.goto(new URL('/#/company',base).href);
   const entered=async()=>{
    await p.waitForURL(u=>u.hash==='#/explore/tech');
    await p.getByRole('heading',{name:'ТехБаза TrakSOS',exact:true}).waitFor();
    assert.equal(await p.getByRole('textbox',{name:'Телефон',exact:false}).count(),0);
    await p.getByRole('searchbox',{name:'Марка, модель или код ошибки'}).fill('U029D');
    await p.getByRole('button',{name:'Найти',exact:true}).click();
    const isuzuResult=p.locator('.public-techbase-index').getByRole('button',{name:/Isuzu N-Series.*NOx/});
    await isuzuResult.locator('..').getByText('Год: 2011 · сверить комплектацию',{exact:true}).waitFor();
    const first=failCardOnce;
    await isuzuResult.click();
    if(first){
     await p.getByRole('alert').filter({hasText:'Не удалось открыть именно эту версию карточки.'}).waitFor();
     await p.getByRole('button',{name:'Повторить открытие',exact:true}).click();
    }
    const card=p.getByRole('article',{name:/Isuzu N-Series.*NOx/});
    await card.getByRole('heading',{name:'Что проверить сначала'}).waitFor();
    if(first){
     assert.deepEqual(initialCardReads,[cardPath+'/r1',cardPath+'/r1']);
     assert.equal(await p.getByRole('searchbox',{name:'Марка, модель или код ошибки'}).inputValue(),'U029D');
     await p.getByRole('button',{name:'К списку материалов',exact:true}).click();
     await p.waitForFunction(()=>document.activeElement?.textContent?.includes('Isuzu N-Series'));
     await isuzuResult.click();await card.getByRole('heading',{name:'Что проверить сначала'}).waitFor();
     console.log('PASS public TechBase retry same revision after transient failure',width);
    }
    assert.equal(await card.getByRole('figure').getByRole('listitem').count(),3);
    assert.equal(await card.getByRole('button',{name:'Увеличить схему'}).count(),0);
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
     assert.match(await tech.innerText(),/Открытые карточки и схемы · без входа/);
     assert.doesNotMatch(await tech.innerText(),/доступ после входа/);
     assert.equal(await tech.getAttribute('href'),'#/explore/tech');
     assert.equal(await q.getAttribute('aria-activedescendant'),await tech.getAttribute('id'));
    }
    await q.press('Tab');
    assert.equal(await tech.evaluate(e=>document.activeElement===e),true,'Tab can enter the sole result');
    await tech.press('Escape');
    assert.equal(await q.evaluate(e=>document.activeElement===e),true,'Escape from a result restores focus to search');
    await options.waitFor({state:'hidden'});
    assert.equal(await q.getAttribute('aria-expanded'),'false');
    await q.fill('ТехБаза');
    await q.press('Tab');
    assert.equal(await tech.evaluate(e=>document.activeElement===e),true);
    await tech.press('Tab');
    assert.equal(await p.evaluate(()=>!document.activeElement?.closest('.track-site-search')),true);
    await options.waitFor({state:'hidden'});
    await openSearch();
    await q.fill('ТехБаза');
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
    const details=p.locator('details.guest-mobile-catalog');
    await opener.waitFor({state:'visible'});
    await menu.waitFor({state:'hidden'});
    assert.equal(await details.getAttribute('open'),null,'choosing TechBase closes the mobile menu');
    await p.goBack();
    await p.waitForURL(u=>u.hash==='#/company');
    await opener.waitFor({state:'visible'});
    assert.equal(await details.getAttribute('open'),null,'Back does not reopen the previous menu');
    await opener.click();
    await entry.waitFor();
    assert.equal(await entry.count(),1);
    await entry.click();await entered();
    await menu.waitFor({state:'hidden'});
   }
   await p.getByRole('searchbox',{name:'Марка, модель или код ошибки'}).fill('Actros 2010');
   await p.getByRole('button',{name:'Найти',exact:true}).click();
   await p.getByText('В открытом разделе пока нет карточек по этому запросу.',{exact:true}).waitFor();
   await p.getByRole('searchbox',{name:'Марка, модель или код ошибки'}).fill('Actros 2013');
   await p.getByRole('button',{name:'Найти',exact:true}).click();
   await p.getByRole('heading',{name:'Найдено материалов: 16',exact:true}).waitFor();
   const vehicle=p.getByRole('combobox',{name:'Марка и модель',exact:true});
   const system=p.getByRole('combobox',{name:'Система',exact:true});
   await p.getByRole('heading',{name:'Mercedes-Benz · Actros MP4',exact:true}).waitFor();
   assert.equal(await system.isDisabled(),true);
   await vehicle.selectOption({label:'Mercedes-Benz · Actros MP4'});
   await p.locator('summary').filter({hasText:'КПП 715 · PowerShift 3'}).waitFor();
   await p.locator('summary').filter({hasText:'Тормозная система · ABS/EBS'}).waitFor();
   await system.selectOption({label:'КПП 715 · PowerShift 3'});
   await p.getByRole('heading',{name:'Найдено материалов: 3',exact:true}).waitFor();
   const gearbox=p.locator('.public-techbase-index').getByRole('button',{name:/Actros MP4.*A5 TCM/});
   await gearbox.locator('..').getByText('С 2011; верхняя граница не подтверждена. Сверьте исполнение.',{exact:true}).waitFor();
   await gearbox.click();
   console.log('PASS public TechBase exact and open-ended year qualification',width);
   await p.getByRole('article',{name:/Actros MP4.*A5 TCM/}).waitFor();
   await p.getByRole('button',{name:'К списку материалов',exact:true}).click();
   await p.waitForFunction(() => document.activeElement?.textContent?.includes('A5 TCM'));
   assert.equal(await system.inputValue(),'КПП 715 · PowerShift 3');
   await system.selectOption({label:'Тормозная система · ABS/EBS'});
   await p.getByRole('heading',{name:'Найдено материалов: 4',exact:true}).waitFor();
   assert.equal(await gearbox.count(),0);
   const ebs=p.locator('.public-techbase-index').getByRole('button',{name:/Actros MP4.*A20\/A20a/});
   await ebs.click();
   await p.getByRole('article',{name:/Actros MP4.*A20\/A20a/}).waitFor();
   assert.equal(new URL(p.url()).hash,'#/explore/tech');
   await p.getByRole('button',{name:'К списку материалов',exact:true}).click();
   await p.waitForFunction(() => document.activeElement?.textContent?.includes('A20/A20a'));
   assert.equal(await system.inputValue(),'Тормозная система · ABS/EBS');
   if(width===390||width===1440) await p.screenshot({path:shots+'/'+width+'-actros-system-chooser.png',fullPage:true});
   for (const [query, match, warning, slug] of [
      ['Actros 963 2013 PowerShift', /Actros MP4.*A5 TCM/, /31\.05\.2013/, 'powershift-a5-tcm'],
      ['актрос 963 ABS/EBS', /Actros MP4.*A20\/A20a/, /Z1H Wabco/, 'ebs-front-axle-modulator'],
      ['Actros 963 CPC', /Actros MP4.*A3 CPC/, /Не переносить на CPC5/, 'powertrain-a3-cpc'],
   ]) {
    await p.getByRole('searchbox',{name:'Марка, модель или код ошибки'}).fill(query);
    await p.getByRole('button',{name:'Найти',exact:true}).click();
    const apiPath='/api/public/techbase/materials/mercedes-actros-mp4-'+slug;
    const response=p.waitForResponse(r=>new URL(r.url()).pathname===apiPath+'/r1');
    await p.locator('.public-techbase-index').getByRole('button',{name:match}).click();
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
   // The guest role sees real drawings for twelve allowlisted cards, not
   // just the three text boxes. Other versions and protected cards stay absent.
   for(const [section,label,graphic] of [
     ['КПП 715 · PowerShift 3',/A5 TCM/,'actros-963-715-a5'],
     ['КПП 715 · PowerShift 3',/Y900/,'actros-963-715-y900'],
     ['КПП 715 · PowerShift 3',/B505/,'actros-963-715-b505'],
     ['Тормозная система · ABS/EBS',/B13\/B14/,'actros-963-ebs-front'],
     ['Тормозная система · ABS/EBS',/B15\/B16/,'actros-963-ebs-rear'],
     ['Тормозная система · ABS/EBS',/A20\/A20a/,'actros-963-ebs-front-modulator'],
     ['Тормозная система · ABS/EBS',/A21\/A21a/,'actros-963-ebs-rear-modulator'],
     ['Пневмоподвеска · уровень рамы',/A26 CLCS/,'actros-9634-a26'],
     ['Пневмоподвеска · уровень рамы',/B19 · давление/,'actros-body-air-front'],
     ['Пневмоподвеска · уровень рамы',/B20\/B21 · давление/,'actros-body-air-bellows'],
     ['Пневмоподвеска · уровень рамы',/B24\/B25 · положение/,'actros-body-air-level'],
     ['Пневмосистема · подготовка воздуха',/B1D Knorr · место/,'actros-9634-eapu-knorr'],
   ]){
    await p.getByRole('searchbox',{name:'Марка, модель или код ошибки'}).fill('Actros 2013');
    await p.getByRole('button',{name:'Найти',exact:true}).click();
    await p.getByRole('heading',{name:'Найдено материалов: 16',exact:true}).waitFor();
    await vehicle.selectOption({label:'Mercedes-Benz · Actros MP4'});await system.selectOption({label:section});
    const result=p.locator('.public-techbase-index').getByRole('button',{name:label});await result.click();
    const card=p.getByRole('article',{name:label});
    const diagram=card.locator('[data-public-placement="'+graphic+'"]');
    await diagram.locator('svg[role=img]').first().waitFor();
    if(graphic==='actros-963-ebs-front-modulator'){
      const launch=card.getByRole('button',{name:'Увеличить схему',exact:true});
      const original=await diagram.locator('svg[role=img]').first().evaluate(x=>x.getBoundingClientRect().width);
      await launch.click();
      const popup=p.getByRole('dialog',{name:'Увеличенная схема'});
      await popup.waitFor();
      const back=popup.getByRole('button',{name:'Назад к схеме'});
      assert.ok(await back.evaluate(x=>x===document.activeElement));
      const plot=popup.locator('svg[role=img]').first();
      assert.ok(await plot.evaluate(x=>x.getBoundingClientRect().width)>=600);
      const expanded=await plot.evaluate(x=>x.getBoundingClientRect().width);
      assert.ok(expanded>original);
      const scroll=popup.getByRole('region',{name:'Область прокрутки схемы'});
      if (height===320) {
        const metrics=await scroll.evaluate(el=>{
          const dlg=el.closest('dialog'), rect=dlg.getBoundingClientRect();
          return {height:el.clientHeight,outerScroll:dlg.scrollHeight-dlg.clientHeight,top:rect.top,bottom:rect.bottom,screen:innerHeight};
        });
        assert.ok(metrics.height>=205,JSON.stringify(metrics));
        assert.ok(metrics.outerScroll<=1,JSON.stringify(metrics));
        assert.ok(metrics.top>=0&&metrics.bottom<=metrics.screen+1,JSON.stringify(metrics));
        assert.ok(await scroll.evaluate(el=>{
          el.scrollTop=100;el.scrollLeft=100;const moved=el.scrollTop>0&&el.scrollLeft>0;
          el.scrollTop=0;el.scrollLeft=0;return moved;
        }),'the landscape diagram must pan in both directions inside the dialog');
        if(shots)await popup.screenshot({path:shots+'/568-guest-zoom.png'});
        console.log('Landscape guest zoom: '+JSON.stringify(metrics));
      }

      if(width<=390){
        assert.ok(await scroll.evaluate(x=>x.scrollWidth>x.clientWidth));
        assert.ok(await scroll.evaluate(x=>{x.scrollLeft=150;return x.scrollLeft>0;}));
      }
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
      if(width===390)await popup.screenshot({path:shots+'/390-actros-zoom.png'});
      if(surface==='mobile')await back.click();else await p.keyboard.press('Escape');
      await popup.waitFor({state:'hidden'});
      await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Увеличить схему');
      await diagram.locator('svg[role=img]').first().waitFor();
    }

    assert.equal(await card.getByRole('link').count(),0);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    if(width===390||width===1440)await diagram.screenshot({path:shots+'/'+width+'-'+graphic+'.png'});
    await p.getByRole('button',{name:'К списку материалов',exact:true}).click();
    await p.waitForFunction(()=>document.activeElement?.matches('button[aria-expanded="false"]')===true);
    assert.equal(await system.inputValue(),section);
   }
   await p.goBack();
   await p.getByRole('heading',{name:'Компания TrakSOS',exact:true}).waitFor();
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
   console.log('PASS guest TechBase search and menu',surface,width,height);
  }finally{await context.close();}
 }
}finally{await browser.close();}
