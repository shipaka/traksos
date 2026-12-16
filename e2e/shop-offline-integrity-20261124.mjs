/**
 * Actual Chromium / IndexedDB synthetic race test for both public indexes.
 * Does not contact production, load private history, or alter real accounts.
 */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const BASE=process.env.BASE_URL??'http://127.0.0.1:8080';
if(!['localhost','127.0.0.1'].includes(new URL(BASE).hostname))
  throw Error('Only local CI is supported');
const compiled=await build({
  stdin:{
    contents:'export {syncOfflineParts,searchOfflineParts} from "../web/src/shopOffline.ts";\n'
      +'export {syncOfflineReferences,searchOfflineReferences} from "../web/src/shopReferenceOffline.ts";',
    resolveDir:new URL('../e2e/',import.meta.url).pathname,
    sourcefile:'shop-offline-test-entry.ts',loader:'ts',
  },
  bundle:true,write:false,platform:'browser',format:'esm',target:'es2022',
  plugins:[{
    name:'synthetic-offline-api',
    setup(b){
      b.onResolve({filter:/^\.\/api\.ts$/},()=>({path:'offline-api',namespace:'mock'}));
      b.onLoad({filter:/.*/,namespace:'mock'},()=>({
        contents:'export const get=(path)=>window.__ciShopGet(path);',loader:'js',
      }));
    },
  }],
});
const browser=await chromium.launch();
try{
  const page=await browser.newPage({serviceWorkers:'block'});
  await page.route('**/__ci_shop_offline_host',r=>r.fulfill({
    contentType:'text/html',body:'<!doctype html><meta charset="utf-8">Private CI fixture',
  }));
  await page.route('**/__ci_shop_offline.mjs',r=>r.fulfill({
    contentType:'text/javascript',body:compiled.outputFiles[0].text,
  }));
  await page.goto(BASE+'/__ci_shop_offline_host');
  const results=await page.evaluate(async()=>{
    const module=await import('/__ci_shop_offline.mjs');
    const partId='00000000-0000-4000-8000-000000000001';
    const refId='00000000-0000-4000-8000-000000000002';
    const row=(id,name)=>[id,'engine','Scania','A-123',name,null];
    const jargonRows=[
      ['air','OFF-AIR-001','Осушитель воздуха в сборе'],
      ['air','OFF-CART-001','Картридж осушителя воздуха'],
      ['cabin','OFF-AC-001','Ресивер-осушитель кондиционера'],
      ['air','OFF-BODY-001','Корпус осушителя воздуха'],
      ['cooling','OFF-PUMP-001','Насос водяной охлаждения двигателя'],
      ['transmission','OFF-BOX-001','Сапун КПП'],
      ['engine','OFF-ENG-001','Сапун двигателя'],
    ].map(([category,article,name],i)=>[String(4+i),'00000000-0000-4000-8000-00000000001'+i,category,'Учебный производитель',article,name,'осушитель помпа сапун']);
    const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    async function exercise(reference,sync,search,id){
      const prefix=reference?'/api/shop/catalog/index/':'/api/shop/index/';
      const dbName=reference?'traksos-reviewed-reference-index':'traksos-parts-index';
      await new Promise((resolve,reject)=>{
        const r=indexedDB.deleteDatabase(dbName);
        r.onsuccess=resolve;r.onerror=()=>reject(r.error);
      });
      let mode='bad-snapshot',revision='1',queue=[];
      window.__ciShopGet=async path=>{
        if(path===prefix+'manifest')return {enabled:true,revision,count:mode==='jargon-delta'?8:1};
        if(path.startsWith(prefix+'page'))return {
          enabled:true,rows:[row(id,'старый насос')],
          next:mode==='bad-snapshot'?'00000000-0000-4000-8000-000000000099':null,
        };
        if(path.startsWith(prefix+'changes')){
          if(mode==='jargon-delta')return {enabled:true,rows:jargonRows,next:null,revision};
          if(mode==='race')return new Promise(resolve=>queue.push(resolve));
          // PostgreSQL bigint sequences are serialized as decimal strings
          // by both real index endpoints; numeric JSON is deliberately invalid.
          if(mode==='numeric-delta')return {
            enabled:true,rows:[[4,...row(id,'плохой насос')]],next:null,revision:'4',
          };
          if(mode==='bad-delta')return {
            enabled:true,rows:[['4',...row(id,'плохой насос')]],next:'5',revision:'4',
          };
          return {enabled:true,rows:[],next:null,revision};
        }
        throw Error('Unexpected offline request: '+path);
      };
      let rejected=false;
      try{await sync()}catch{rejected=true}
      if(!rejected||(await search('старый')).length)throw Error('Invalid snapshot committed');
      mode='seed';
      if(!(await sync()).complete||(await search('старый')).length!==1)
        throw Error('Valid initial snapshot failed');
      mode='race';revision='3';
      // Two independent IDB connections read the same committed checkpoint.
      // Establish request order explicitly rather than assuming promise order.
      const first=sync().then(()=>({ok:true}),e=>({ok:false,error:String(e.message)}));
      for(let n=0;n<160&&queue.length<1;n++)await pause(10);
      if(queue.length!==1)throw Error(dbName+': first race barrier was never reached');
      const second=sync().then(()=>({ok:true}),e=>({ok:false,error:String(e.message)}));
      for(let n=0;n<160&&queue.length<2;n++)await pause(10);
      if(queue.length!==2)throw Error(dbName+': second race barrier was never reached');
      queue[1]({enabled:true,rows:[['3',...row(id,'новый насос')]],next:null,revision:'3'});
      const fresh=await second;
      if(!fresh.ok)throw Error(dbName+': Fresh tab did not commit: '+fresh.error);
      queue[0]({enabled:true,rows:[['2',...row(id,'старый после обновления')]],next:null,revision:'2'});
      const stale=await first;
      if(stale.ok||!stale.error.includes('другой вкладке'))throw Error('Stale tab not rejected');
      if((await search('новый')).length!==1||(await search('старый после')).length)
        throw Error('Stale data overwrote the committed delta');
      revision='4';
      for(const invalidMode of ['numeric-delta','bad-delta']){
        mode=invalidMode;rejected=false;
        try{await sync()}catch{rejected=true}
        if(!rejected||(await search('новый')).length!==1||(await search('плохой')).length)
          throw Error(dbName+': malformed delta committed: '+invalidMode);
      }
      mode='idle';revision='3';
      if(!(await sync()).unchanged)throw Error('Committed revision was rolled back');
      mode='jargon-delta';revision='10';
      if(!(await sync()).complete)throw Error(dbName+': jargon fixture did not sync');
      // Answer only from IndexedDB: every catalog request after syncing is an error.
      window.__ciShopGet=()=>{throw Error('offline search attempted a network request');};
      const one=async(input,expected)=>{
        const ids=(await search(input)).map(item=>item.article);
        if(JSON.stringify(ids)!==JSON.stringify([expected]))throw Error(dbName+': wrong offline result '+input+': '+ids);
      };
      for(const q of ['осушитель','помпа','сапун','картридж осушителя'])
        if((await search(q)).length)throw Error(dbName+': ambiguous offline query returned an item: '+q);
      await one('осушитель пневматики в сборе','OFF-AIR-001');
      await one('картридж осушителя пневматики','OFF-CART-001');
      await one('осушитель кондиционера','OFF-AC-001');
      await one('помпа водяная','OFF-PUMP-001');
      await one('сапун кпп','OFF-BOX-001');
      await one('сапун двигателя','OFF-ENG-001');
      return {snapshotGuard:true,initialPage:true,crossTabCas:true,deltaGuard:true,numericSequenceGuard:true,checkpoint:true,jargonOffline:true};
    }
    return {
      parts:await exercise(false,module.syncOfflineParts,module.searchOfflineParts,partId),
      references:await exercise(true,module.syncOfflineReferences,module.searchOfflineReferences,refId),
    };
  });
  for(const type of ['parts','references'])
    for(const [key,value] of Object.entries(results[type]))
      assert.equal(value,true,type+':'+key);
  console.log('PASS: Chromium/IndexedDB checkpoint integrity and offline jargon separation on both indexes');
}finally{await browser.close()}
