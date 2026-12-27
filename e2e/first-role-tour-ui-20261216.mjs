import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {build} from 'esbuild';

// The real tour and account-local state, served in a fake first-login cabinet.
// No session key, customer record, network write or real order is used.
const {outputFiles}=await build({
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {FirstRoleTour,useRoleTourPending} from './web/src/screens/roleTour.tsx';
    import {enrollFirstRoleTour} from './web/src/screens/firstRoleTour.ts';
    enrollFirstRoleTour('register',{id:'qa-only',inserted:true},['client']);
    function App(){
      return useRoleTourPending('qa-only')?<main><FirstRoleTour/></main>:<main><h1>Запчасти</h1><a href="#/orders">Заказы</a></main>;
    }
    createRoot(document.getElementById('root')).render(<App/>);
  `},bundle:true,format:'iife',platform:'browser',jsx:'automatic',write:false,loader:{'.css':'empty'},
  plugins:[{name:'first-tour-synthetic-account',setup(b){
    b.onResolve({filter:/^\.(?:\.\/ui|\/training)\.tsx$/},args=>{
      if(!args.importer.endsWith('roleTour.tsx'))return;
      return {path:args.path,namespace:'first-tour-account'};
    });
    b.onLoad({filter:/.*/,namespace:'first-tour-account'},a=>({contents:a.path.includes('ui.tsx')
      ?'export const useMe=()=>({me:{id:"qa-only",roles:["client"]},mode:"client"});'
      :'export const trainingRole=()=>"owner";'}));
  }}],
});
const browser=await chromium.launch();
const origin='http://tour.fixture.invalid';
try{
  for(const [width,height] of [[320,568],[1440,900]]){
    const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'}),page=await context.newPage();
    page.setDefaultTimeout(7500);
    const unexpected=[];
    await context.route('**/*',r=>{
      const parsed=new URL(r.request().url());
      if(parsed.origin===origin&&parsed.pathname==='/'&&r.request().method()==='GET')return r.fulfill({contentType:'text/html',body:'<main id="root"></main>'});
      unexpected.push(r.request().method()+' '+parsed.pathname);return r.abort();
    });
    await page.goto(origin+'/#/shop');await page.addScriptTag({content:outputFiles[0].text});
    const group=page.getByRole('group',{name:'Учебные кнопки'});
    await group.waitFor();
    await page.getByText(/Сам обзор не привязывает машину/).waitFor();
    assert.equal(await page.getByRole('link',{name:'Нужна срочная помощь'}).getAttribute('href'),'#/sos');
    for(const [index,count] of [3,4,3,4].entries()){
      const next=page.getByRole('button',{name:index===3?'Завершить обзор':'Дальше',exact:true});
      assert.equal(await next.isDisabled(),true);
      const topics=group.getByRole('button');assert.equal(await topics.count(),count);
      for(let j=0;j<count;j++){
        await topics.nth(j).press('Enter');
        if(index===0&&j===2){
          const hint=await page.locator('.trakbot-onboarding-hint').innerText();
          assert.match(hint,/Водитель автопарка/);assert.match(hint,/приглашению или QR-коду/);
          console.log('PASS first-use fleet-driver instruction without changing joining or tour controls');
        }
        if(index===1&&j===1){
          assert.match(await topics.nth(j).innerText(),/Выездной мастер/);
          assert.equal(await page.locator('.trakbot-onboarding-hint').innerText(),"Опишите проблему и выберите «Сейчас» для срочного выезда. Запись на время ещё недоступна; для будущего выезда можно сохранить черновик.");
        }
        assert.equal(await next.isDisabled(),j<count-1);
      }
      await next.press('Enter');
    }
    await page.getByRole('heading',{name:'Запчасти',exact:true}).waitFor();
    await page.waitForFunction(()=>document.activeElement?.textContent==='Запчасти');
    assert.equal(new URL(page.url()).hash,'#/shop');assert.deepEqual(unexpected,[]);
    assert.equal(await group.count(),0);
    await context.close();
    console.log('TrakBot: 14 training controls, retained route and keyboard focus, no side effects',width,height);
  }
}finally{await browser.close();}
