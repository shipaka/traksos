import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const base='http://techbase-folders-stand.invalid',root=resolve('web/dist'),assets=resolve('web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const t=await setup();let browser;
try{
 const master=await t.login('+79997623388','master');
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
 for(const [width,height] of [[1440,900],[390,844],[320,568]]){
  const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','fixture');localStorage.setItem('traksos.mode','master');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   const reads=[],errors=[];
   let materialsMode='unavailable',materialRequests=0,releasePartial;
   const holdPartial=new Promise(done=>{releasePartial=done;});
   await c.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(a==='/api/auth/realtime-ticket'&&req.method()==='POST')return r.fulfill({json:{ticket:'fixture-only'}});
    if(req.method()!=='GET')return r.abort();
    if(a==='/api/me')return r.fulfill({json:{id:'qa-master',name:'Учебный мастер',roles:['master']}});
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true}});
    if(a==='/api/techbase'||a.startsWith('/api/techbase/')){
     if(a==='/api/techbase'){
      materialRequests++;
      if(materialsMode==='unavailable'){
       reads.push([a,503]);return r.fulfill({status:503,json:{error:'Временная недоступность каталога'}});
      }
      if(materialsMode==='partial'){
       await holdPartial;
       const res=await t.api('GET',a+u.search,undefined,master.token);reads.push([a,res.status]);
       return r.fulfill({status:res.status,json:{...res.body,documents:[...res.body.documents,null]}});
      }
     }
     const res=await t.api('GET',a+u.search,undefined,master.token);reads.push([a,res.status]);
     return r.fulfill({status:res.status,json:res.body});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    for(const dir of [root,assets]){
      const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
      try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(8000);
   await p.goto(base+'/#/techbase/master');
   const pasteOverflowYear=async field=>{
    await field.fill('');await field.focus();
    await p.keyboard.insertText('20130');
    assert.equal(await field.inputValue(),'20130','a five-digit paste must not become the real year 2013');
    assert.equal(await field.getAttribute('aria-invalid'),'true');
   };
   const listYear=p.getByRole('textbox',{name:'Год выпуска',exact:true});
   await pasteOverflowYear(listYear);
   await p.getByText('Введите четырёхзначный год от 1900 до 2100; пока год не применён.',{exact:true}).waitFor();
   await listYear.fill('');
   await p.getByRole('button',{name:'Структура техники',exact:true}).click();
   const tree=p.getByRole('region',{name:'Структура каталога техники'});
   const button=name=>tree.getByRole('button',{name,exact:true});
   const follow=async names=>{for(const n of names)await button(n).click();};
   await follow(['Грузовики','МАЗ','5440С5','Электрика и питание','АКБ и выключатель питания','Батареи','Проверки и ремонт']);
   const empty='В этом разделе пока нет подтверждённых материалов.';
   const year=tree.getByRole('textbox',{name:'Год выпуска для проверки применимости'});
   await year.fill('2020');
   await tree.getByRole('alert').getByText('Не удалось загрузить карточки раздела.',{exact:true}).waitFor();
   assert.equal(await tree.getByText('Нет подтверждённых материалов для этого года.',{exact:true}).count(),0);
   const retry=button('Повторить загрузку карточек');
   materialsMode='partial';
   await retry.press('Enter');
   const pending=button('Карточки загружаются…');
   await pending.waitFor();
   assert.equal(await pending.getAttribute('aria-disabled'),'true');
   await tree.getByRole('status').getByText('Загружаем карточки раздела…',{exact:true}).waitFor();
   assert.equal(await tree.getByText(empty,{exact:true}).count(),0);
   await pending.press('Enter');
   assert.equal(materialRequests,2);
   releasePartial();
   await tree.getByRole('alert').getByText('Карточки раздела загружены не полностью.',{exact:true}).waitFor();
   assert.equal(await year.inputValue(),'2020');
   const storedBattery=button('МАЗ-5440С5/С9 · Стартерные батареи в контейнере');
   assert.equal(await tree.getByText(empty,{exact:true}).count(),0);
   assert.equal(await tree.getByText('Нет подтверждённых материалов для этого года.',{exact:true}).count(),0);
   materialsMode='ready';
   await retry.press('Enter');
   await p.waitForFunction(()=>document.activeElement?.textContent==='Материалы раздела');
   assert.equal(await year.inputValue(),'2020');
   assert.equal(materialRequests,3);
   await year.fill('');
   await storedBattery.click();
   await tree.getByRole('button',{name:'Схема',exact:true}).click();
   await tree.getByRole('figure').waitFor();
   assert.ok(reads.some(([a,s])=>a==='/api/techbase/materials/maz-5440-s-battery-pair/r1'&&s===200));
   console.log('PASS',width,'503, pending, partial and true ready remain distinct; exact card, year and focus recover');
   await follow(['Структура','Грузовики','Scania','R420','Трансмиссия','GMS · управление КПП','Контроллеры','Коды ошибок']);
   await tree.getByRole('status').getByText('В этом разделе пока нет подтверждённых материалов.',{exact:true}).waitFor();
   assert.equal(reads.filter(([a])=>a.startsWith('/api/techbase/materials/')).length,1);
   await follow(['Структура','Грузовики','МАЗ','5440С5','Электрика и питание','АКБ и выключатель питания','Батареи','Проверки и ремонт']);
   const battery=button('МАЗ-5440С5/С9 · Стартерные батареи в контейнере');
   await battery.click();
   await tree.getByRole('button',{name:'Схема',exact:true}).click();
   await tree.getByRole('figure').waitFor();
   assert.ok(reads.some(([a,s])=>a==='/api/techbase/materials/maz-5440-s-battery-pair/r1'&&s===200));
   await button('К материалам раздела').click();
   await battery.waitFor();
   await p.waitForFunction(()=>document.activeElement?.textContent?.includes('Стартерные батареи в контейнере'));
   await follow(['Структура','Грузовики','Mercedes-Benz','Actros MP4','Кабина и кузов','Двери, стеклоочистители и кабина','A16 · дверь водителя','Коды ошибок']);
   const code=tree.getByRole('button',{name:/A16 40F0E3/});
   await code.waitFor();
   assert.equal(await tree.getByRole('button',{name:/A17 40F0E3/}).count(),0);
   await pasteOverflowYear(tree.getByRole('textbox',{name:'Год выпуска для проверки применимости'}));
   await tree.getByRole('alert').getByText('Укажите четырёхзначный год или оставьте поле пустым.',{exact:true}).waitFor();
   assert.equal(await code.count(),0);
   await tree.getByRole('textbox',{name:'Год выпуска для проверки применимости'}).fill('2008');
   await tree.getByText('Нет подтверждённых материалов для этого года.',{exact:true}).waitFor();
   assert.equal(await code.count(),0);
   await tree.getByRole('textbox',{name:'Год выпуска для проверки применимости'}).fill('');
   await code.click();
   await tree.getByRole('button',{name:'Схема',exact:true}).click();
   await tree.getByRole('figure').waitFor();
   assert.ok(reads.some(([a,s])=>a==='/api/techbase/materials/actros-door-dtc-a16-40f0e3/r1'&&s===200));
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
   await button('К материалам раздела').click();
   await button('Поиск кодов по этой модели').click();
   const dtcYear=p.getByRole('textbox',{name:'Год выпуска',exact:true});
   await p.getByRole('textbox',{name:'Код ошибки',exact:true}).fill('40F0E3');
   await pasteOverflowYear(dtcYear);
   const find=p.getByRole('button',{name:'Найти расшифровку',exact:true});
   assert.equal(await find.isDisabled(),true);
   const dtcCount=()=>reads.filter(([a])=>a==='/api/techbase/dtc').length;
   const before=dtcCount();
   await dtcYear.press('Enter');
   assert.equal(dtcCount(),before,'invalid year must not query the catalogue');
   await dtcYear.fill('2013');
   assert.equal(await find.isEnabled(),true);
   const read=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/techbase/dtc'&&new URL(r.url()).searchParams.get('year')==='2013');
   await find.click();assert.equal((await read).status(),200);
   await p.getByRole('button',{name:'Материалы',exact:true}).click();
   await p.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-session-change')));
   await tree.waitFor({state:'detached'});
   assert.deepEqual(errors,[]);
   console.log('PASS',width,'Scania empty structure; exact MAZ and Actros folders, year, route and session');
  }finally{await c.close();}
 }
}finally{await browser?.close();await t.close();}
