// Test the shared grouping and actual compact menu in Chromium without any
// external network, accounts or data mutations.
import {build} from 'esbuild';
import {chromium} from 'playwright';
const bundle=await build({
  stdin:{contents:`
    import {createRoot} from 'react-dom/client';
    import {MobileRoleMenu} from './web/src/mobileRoleMenu.tsx';
    import {groupCabinetMenu} from './web/src/cabinetMenuGroups.ts';
    const account=[['/work','Рабочий стол'],['/air','Эфир водителей'],['/profile','Аккаунт'],['/support','Поддержка'],['/work/docs','Проверка и документы'],['/work/me/money','Выплаты'],['/work/me/tax','Налоги'],['/work/me/schedule','График'],['/work/filter','Фильтры заявок'],['/work/me/cars','Машины'],['/shop','Магазин запчастей']];
    const help=[['/air','Эфир водителей'],['/support','Поддержка'],['/help','Помощь и подсказки'],['/training','Обучение'],['/rules','Правила площадки'],['/offer/performer','Оферта'],['/offer/privacy','Оферта'],['/offer/privacy','Политика персональных данных'],['/privacy','Мои персональные данные'],['/economics','Комиссии, баллы и рефералы'],['/techbase/master','Закрытая ТехБаза'],['/mini-diagnostic','Мои диагностики'],['/notifications','Уведомления']];
    const groups=groupCabinetMenu(account,help);
    window.groups=groups;
    window.adminGroups=groupCabinetMenu([['/admin','Сводка'],['/admin/section/access','Доступы'],['/admin/section/offers','Оферты площадки'],['/admin/section/payments','Платежи'],['/pricing-lab','Калькулятор · проект'],['/admin/mini-research','Журнал исследований']], [['/help','Помощь'],['/notifications','Уведомления']]);
    window.noAir=groupCabinetMenu(account.filter(([p])=>p!=='/air'),help.filter(([p])=>p!=='/air'));
    window.quickAir=groupCabinetMenu(account,help,['/air']);
    window.helpOnlyAir=groupCabinetMenu([],help.filter(([p])=>p==='/air'));
    createRoot(document.getElementById('root')).render(<MobileRoleMenu mode="performer" quick={[['/work','⌂','Главная'],['/menu','menu','Меню']]} account={account} help={help} onLogout={()=>{}}/>);
  `,resolveDir:process.cwd(),loader:'tsx',sourcefile:'cabinet-menu-groups-test.tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
});
const browser=await chromium.launch();
const assert=(ok,message)=>{if(!ok)throw Error(message)};
try{
  for(const width of [320,390,1440]){
    const ctx=await browser.newContext({viewport:{width,height:900}});
    const page=await ctx.newPage();
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const menu=page.locator('main.tr-mobile-menu-page');
    await menu.waitFor();
    const groupOrder=await menu.locator('details > summary').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label')));
    assert(groupOrder.join('|')==='Быстрый доступ|Разделы кабинета|Финансы|Аккаунт и настройки|Помощь|Документы','Mobile and desktop group order diverged: '+groupOrder.join('|'));
    const help=menu.locator('details').filter({has:page.locator('summary[aria-label="Помощь"]')});
    const docs=menu.locator('details').filter({has:page.locator('summary[aria-label="Документы"]')});
    assert(await help.count()===1&&await docs.count()===1,'Missing independent sections');
    assert(await help.getAttribute('open')===null&&await docs.getAttribute('open')===null,'Secondary groups must start collapsed');
    await help.locator('summary').click();
    assert(await help.locator('a[href="#/help"]').isVisible(),'Help inaccessible');
    assert(await help.locator('a[href="#/support"]').isVisible(),'Support inaccessible');
    assert(await help.locator('a[href="#/training"]').isVisible(),'Training inaccessible');
    assert(await help.locator('a[href="#/air"]').count()===0,'Operational Air incorrectly classified as Help');
    assert(await docs.getAttribute('open')===null,'Opening Help expanded Documents');
    await docs.locator('summary').click();
    for(const route of ['/work/docs','/rules','/offer/performer','/offer/privacy','/privacy'])
      assert(await docs.locator('a[href="#'+route+'"]').isVisible(),'Missing document '+route);
    const finance=menu.locator('details').filter({has:page.locator('summary[aria-label="Финансы"]')});
    const settings=menu.locator('.tr-mobile-menu-account');
    const work=menu.locator('details').filter({has:page.locator('summary[aria-label="Разделы кабинета"]')});
    assert(await finance.count()===1&&await finance.getAttribute('open')===null,'Finance section missing or expanded');
    await finance.locator('summary').click();
    for(const path of ['/work/me/money','/work/me/tax','/economics'])
      assert(await finance.locator('a[href="#'+path+'"]').isVisible(),'Finance link misplaced '+path);
    await settings.locator('summary').click();
    for(const path of ['/profile','/work/me/schedule','/work/filter'])
      assert(await settings.locator('a[href="#'+path+'"]').isVisible(),'Settings link misplaced '+path);
    await work.locator('summary').click();
    for(const path of ['/shop','/techbase/master','/work/me/cars','/air','/mini-diagnostic','/notifications'])
      assert(await work.locator('a[href="#'+path+'"]').isVisible(),'Working tool misplaced '+path);
    const groups=await page.evaluate(()=>window.groups);
    const admin=await page.evaluate(()=>window.adminGroups);
    const pathList=entries=>entries.map(x=>x[0]);
    assert(pathList(admin.finance).join('|')==='/admin/section/payments|/pricing-lab','Admin finance routes misplaced');
    assert(pathList(admin.settings).join('|')==='/admin/section/access','Admin access misplaced');
    assert(pathList(admin.documents).join('|')==='/admin/section/offers','Admin offers misplaced');
    assert(pathList(admin.work).join('|')==='/admin|/admin/mini-research|/notifications','Admin operational routes misplaced');
    assert(pathList(admin.guidance).join('|')==='/help','Admin guidance misplaced');
    assert(!Object.values(admin).flat().some(x=>x[0]==='/shop'||x[0]==='/air'),'Absent role routes invented');
    assert(groups.work.slice(0,2).map(x=>x[0]).join('|')==='/shop|/techbase/master','Working tools not prioritized');
    assert(!groups.work.some(x=>x[0]==='/work/me/tax'||x[0]==='/work/me/schedule'),'Finance or settings still mixed with work');
    assert(groups.documents.find(x=>x[0]==='/offer/privacy')[1]==='Политика персональных данных','Incorrect policy label');
    assert(groups.guidance.filter(x=>x[0]==='/support').length===1,'Duplicate support');
    assert(groups.work.filter(x=>x[0]==='/air').length===1,'Missing or duplicate operational Air');
    const variants=await page.evaluate(()=>({noAir:window.noAir,quickAir:window.quickAir,helpOnly:window.helpOnlyAir}));
    assert(!Object.values(variants.noAir).flat().some(x=>x[0]==='/air'),'Menu granted an absent route');
    assert(!Object.values(variants.quickAir).flat().some(x=>x[0]==='/air'),'Quick-access route duplicated');
    assert(variants.helpOnly.work.filter(x=>x[0]==='/air').length===1,'Authorized staff Air not in work');
    assert(!groups.work.some(x=>x[0]==='/work/docs'),'Documents still mixed with work');
    const links=await menu.locator('.tr-mobile-menu-links a[href]').evaluateAll(a=>a.map(el=>el.getAttribute('href')));
    assert(new Set(links).size===links.length,'Duplicate route in menu');
    await docs.locator('a[href="#/rules"]').click();
    assert(new URL(page.url()).hash==='#/rules','Rules link did not navigate');
    assert(errors.length===0,'JS errors: '+errors.join('; '));
    await ctx.close();
  }
  console.log('PASS separate cabinet help and documents, no duplicate routes');
}finally{await browser.close();}
