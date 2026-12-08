import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
const r=await build({entryPoints:['web/src/cabinetMenuGroups.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod={exports:{}};new Function('module','exports','require',r.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url));
const {groupCabinetMenu}=mod.exports;
const account=[['/profile','Профиль'],['/orders','История'],['/fleet-staff','Рабочее пространство'],['/insurance/finance','Финансы'],['/support','Поддержка']];
const help=[['/profile','Дубликат'],['/support','Поддержка'],['/learn','Обучение'],['/offer/privacy','Политика'],['/rules','Правила'],['/economics','Комиссии']];
const g=groupCabinetMenu(account,help);
assert.deepEqual(g.history,[account[1]]);
assert.deepEqual(g.finance,[account[3],help[5]]);
assert.deepEqual(g.documents,[['/offer/privacy','Политика персональных данных'],help[4]]);
assert.equal(Object.values(g).flat().length,9);
assert.equal(new Set(Object.values(g).flat().map(x=>x[0])).size,9);
const v=groupCabinetMenu(account,help,['/orders','/profile']);
assert.equal(v.history.length,0);assert.equal(v.settings.length,0);
assert.deepEqual(v.work,[account[2]]);
assert.deepEqual(v.guidance,[account[4],help[2]]);
console.log('PASS cabinet groups: role-provided destinations only, deduplicated finance/history/help/documents');


// Exercise the actual compact menu in Chromium, not just its pure classifier.
// Fixtures are deliberately role-filtered; no server or account mutations.
const {chromium}=await import('playwright');
const bundle=await build({
  stdin:{contents:`
    import {createRoot} from 'react-dom/client';
    import {MobileRoleMenu} from './web/src/mobileRoleMenu.tsx';
    const isPerformer=location.hash==='#performer';
    const account=isPerformer
      ? [['/work','Рабочий стол'],['/profile','Аккаунт'],['/work/me/money','Выплаты'],['/work/me/cars','Автомобили'],['/work/jobs','История заявок'],['/work/docs','Проверка и документы'],['/shop','Магазин']]
      : [['/','Рабочий стол'],['/profile','Аккаунт'],['/orders','История заявок'],['/garage','Гараж'],['/shop','Магазин']];
    const help=[['/support','Поддержка'],['/support','Повтор'],['/help','Помощь'],['/learn','Обучение'],['/offer/privacy','Оферта'],['/rules','Правила'],['/economics','Комиссии']];
    const quick=[[isPerformer?'/work':'/','⌂','Главная'],['/menu','menu','Меню'],['/profile','◉','Профиль']];
    createRoot(document.getElementById('root')).render(<MobileRoleMenu mode={isPerformer?'performer':'client'} quick={quick} account={account} help={help} onLogout={()=>{window.logoutCount=(window.logoutCount||0)+1;}}/>);
  `,resolveDir:process.cwd(),loader:'tsx',sourcefile:'cabinet-menu-browser.tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
});
const browser=await chromium.launch();
try {
  for(const width of [320,390,1440]){
    for(const role of ['client','performer']){
      const ctx=await browser.newContext({viewport:{width,height:800}});
      try {
        const page=await ctx.newPage();
        const errors=[];page.on('pageerror',error=>errors.push(error.message));
        await page.goto('about:blank#'+role);
        await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
        await page.addScriptTag({content:bundle.outputFiles[0].text});
        const menu=page.locator('main.tr-mobile-menu-page');
        await menu.waitFor();
        const section=title=>menu.locator('details').filter({has:page.locator('summary[aria-label="'+title+'"]')});
        const labels=await menu.locator('details > summary').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-label')));
        assert.deepEqual(labels,['Быстрый доступ','Разделы кабинета','Финансы','Аккаунт и настройки','История','Помощь','Документы']);
        const help=section('Помощь'),docs=section('Документы'),history=section('История'),settings=section('Аккаунт и настройки'),finance=section('Финансы');
        for(const group of [help,docs,history,settings,finance])assert.equal(await group.getAttribute('open'),null);
        await help.locator('summary').click();
        assert.equal(await help.locator('a[href="#/support"]').count(),1);
        assert.equal(await help.locator('a[href="#/help"]').isVisible(),true);
        assert.equal(await docs.getAttribute('open'),null);
        await docs.locator('summary').click();
        assert.equal(await docs.locator('a[href="#/offer/privacy"] span').first().innerText(),'Политика персональных данных');
        assert.equal(await docs.locator('a[href="#/rules"]').isVisible(),true);
        await settings.locator('summary').click();
        assert.equal(await settings.locator('a[href="#/profile"]').isVisible(),true);
        await finance.locator('summary').click();
        assert.equal(await finance.locator('a[href="#/economics"]').isVisible(),true);
        await history.locator('summary').click();
        const historyRoute=role==='performer'?'/work/jobs':'/orders';
        assert.equal(await history.locator('a[href="#'+historyRoute+'"]').isVisible(),true);
        const performerRoutes=['/work/me/money','/work/me/cars','/work/jobs','/work/docs'];
        for(const route of performerRoutes)assert.equal(await menu.locator('a[href="#'+route+'"]').count(),role==='performer'?1:0);
        const links=await menu.locator('.tr-mobile-menu-links a[href]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')));
        assert.equal(new Set(links).size,links.length,'Duplicate primary menu destination');
        await settings.getByRole('button',{name:'Выйти из аккаунта'}).click();
        assert.equal(await page.evaluate(()=>window.logoutCount),1);
        await docs.locator('a[href="#/rules"]').click();
        assert.equal(new URL(page.url()).hash,'#/rules');
        assert.deepEqual(errors,[]);
      } finally {await ctx.close();}
    }
  }
  console.log('PASS actual mobile cabinet menu: two role fixtures, three viewport widths');
} finally {await browser.close();}
