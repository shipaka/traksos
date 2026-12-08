// Approved 617 PC public header and approved mobile "Возможности" navigation.
// The old guest search overlay intentionally is not visible; verify live links
// rather than reintroducing a deleted legacy search bar.
import {chromium} from 'playwright';
import {build} from 'esbuild';
const BASE=process.env.BASE_URL??'http://127.0.0.1:8080';
if(!['127.0.0.1','localhost'].includes(new URL(BASE).hostname))
  throw Error('Header navigation smoke is local only');
const browser=await chromium.launch();
const errors=[];
async function desktop(href,heading){
 const page=await browser.newPage({viewport:{width:1440,height:900},locale:'ru-RU'});
 page.on('pageerror',error=>errors.push(error.message));
 try{
   await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
   await page.locator('.owner20-home').waitFor({state:'visible'});
   const link=page.locator(href);
   await link.waitFor({state:'visible'});
   await link.click();
   await page.getByRole('dialog',{name:'Вход по номеру телефона'}).waitFor({state:'visible'});
   if(!page.url().includes(heading))throw Error('Approved desktop tile went to wrong route '+page.url());
   if(!await page.locator('.owner20-home').isVisible())throw Error('Approved PC page disappeared behind service auth');
   const dims=await page.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
   if(dims.scroll>dims.client+3)throw Error('Approved PC navigation horizontal overflow '+JSON.stringify(dims));
 } finally {await page.close();}
}
async function mobile(){
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'ru-RU'});
 page.on('pageerror',error=>errors.push(error.message));
 try{
   await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
   await page.locator('.public-landing').waitFor({state:'visible'});
   const catalogue=page.locator('.guest-mobile-catalog summary');
   await catalogue.waitFor({state:'visible'});
   await catalogue.click();
   const nav=page.locator('.guest-mobile-catalog nav[aria-label="Возможности TrakSOS"]');
   const parts=nav.locator('a[href="#/explore/parts"]');
   await parts.waitFor({state:'visible'});
   await parts.click();
   await page.getByRole('dialog',{name:'Вход по номеру телефона'}).waitFor({state:'visible'});
   if(!page.url().endsWith('#/explore/parts'))throw Error('Mobile catalogue parts link broken');
   const width=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
   if(width>3)throw Error('Approved mobile header horizontal overflow '+width);
 } finally {await page.close();}
}

async function roleSearch(){
 const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',sourcefile:'role-search-fixture.tsx',contents:`
   import React from 'react';import {createRoot} from 'react-dom/client';
   import {SiteQuickSearch} from './web/src/screens/siteQuickSearch.tsx';
   const root=createRoot(document.getElementById('root'));
   window.renderSearch=(mode,roles,ownerId)=>root.render(<SiteQuickSearch authenticated mode={mode} roles={roles} accountId={mode+roles.join(',')} ownerId={ownerId}/>);
 `},bundle:true,format:'iife',platform:'browser',jsx:'automatic',write:false,plugins:[{
  name:'search-fixture',setup(b){
    b.onResolve({filter:/^\.\.\/api\.ts$/},a=>a.importer.endsWith('siteQuickSearch.tsx')?{path:'api',namespace:'search-fixture'}:undefined);
    b.onResolve({filter:/^\.\/privateRead20261124\.ts$/},a=>a.importer.endsWith('siteQuickSearch.tsx')?{path:'private',namespace:'search-fixture'}:undefined);
    b.onLoad({filter:/.*/,namespace:'search-fixture'},a=>({loader:'js',contents:a.path==='api'?'export const get=async()=>null;':'export function usePrivateRead(fn,key){return {data:key.startsWith("search-shop")?{enabled:false}:{allow:{tow:true,shop:true,inspection:true}},loading:false};}'}));
  }
 }]});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.on('pageerror',e=>errors.push(e.message));
 try{
   await page.setContent('<div id="root"></div>');
   await page.addScriptTag({content:bundle.outputFiles[0].text});
   await page.evaluate(()=>window.renderSearch('performer',['master']));
   const search=page.getByRole('combobox');
   await search.fill('Мои заявки');
   const option=page.getByRole('option').first();
   if(await option.getAttribute('href')!=='#/work/jobs')throw Error('Master search uses client orders');
   await search.fill('ОСАГО');
   await page.getByText('Раздел не найден среди доступных в вашем кабинете.').waitFor();
   await search.fill('ТехБаза');
   if(await option.getAttribute('href')!=='#/techbase/master')throw Error('Wrong master TechBase');
   await search.fill('График');
   if(await option.getAttribute('href')!=='#/work/me/schedule')throw Error('Schedule not found');
   await search.press('Escape');
   await search.press('Enter');
   if(new URL(page.url()).hash)throw Error('Hidden search result navigated');
   await page.evaluate(async()=>{window.renderSearch('client',['client']);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
   await search.fill('эвакуатор');
   if(await option.getAttribute('href')!=='#/new/tow')throw Error('Exact tow result not first');
   await search.fill('гараж');
   if(await option.getAttribute('href')!=='#/garage')throw Error('Garage not found');
   await search.fill('запчасти');
   await option.getByText('Каталог пока закрыт · доступна история покупок').waitFor();
   await page.evaluate(async()=>{window.renderSearch('client',['driver'],'owner');await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
   await search.fill('осаго');
   await page.getByText('Раздел не найден среди доступных в вашем кабинете.').waitFor();
 }finally{await page.close();}
}
try {
 await roleSearch();
 await desktop('.owner20-feature-parts','#/explore/parts');
 await desktop('.owner20-quick a[href="#/explore/consult"]','#/explore/consult');
 await mobile();
 if(errors.length)throw Error('Page errors: '+errors.join(' | '));
 console.log('Approved 617 PC live service tiles and mobile capability navigation — PASS');
} finally {await browser.close();}
