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
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']}:{});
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
    async function referenceAdmission(){
      const dbName='traksos-reviewed-reference-index';
      await new Promise((resolve,reject)=>{const r=indexedDB.deleteDatabase(dbName);r.onsuccess=resolve;r.onerror=()=>reject(r.error);});
      const prefix='/api/shop/catalog/index/',fakeVin='TESTA1234A1234567';
      const id=n=>'00000000-0000-4000-8000-0000000000'+String(n).padStart(2,'0');
      const record=(n,article,name,alias=null)=>[id(n),'electric','SYNTHETIC',article,name,alias];
      const safe1=record(21,'OFF-ADM-001','Legacy safe CAN bus');
      const safe2=record(22,'Q1234567890123456','Passenger seat switch');
      const unsafe1=record(23,fakeVin,'Fixture unsafe article');
      const unsafe2=record(24,'OFF-ADM-002','Fixture component for buses');
      const legacy=record(25,'OFF-ADM-003','Legacy private alias','VIN: TEST A1234A 1234567');
      const safe3=record(26,'OFF-ADM-004','Safe truck part');
      let revision='1', mode='snapshot';
      window.__ciShopGet=async path=>{
        if(path===prefix+'manifest')return {enabled:true,revision,count:mode==='snapshot'?4:2};
        if(path.startsWith(prefix+'page'))return {enabled:true,rows:[safe1,safe2,unsafe1,unsafe2],next:null};
        if(path.startsWith(prefix+'changes')){
          if(mode==='old-delta')return {enabled:true,rows:[
            ['2',...record(21,'OFF-ADM-001','Updated unsafe alias',fakeVin)],
            ['3',...record(27,'OFF-ADM-005','Fixture city bus part')],
            ['4',...safe3]],next:null,revision};
          if(mode==='tombstone')return {enabled:true,rows:[['5',id(25)]],next:null,revision};
        }
        throw Error('unexpected admission fixture request '+path);
      };
      const sync=module.syncOfflineReferences,search=module.searchOfflineReferences;
      const inspect=async(write=null)=>new Promise((resolve,reject)=>{
        const open=indexedDB.open(dbName,1);open.onerror=()=>reject(open.error);
        open.onsuccess=()=>{
          const db=open.result,tx=db.transaction(['parts','meta'],write?'readwrite':'readonly');
          const parts=tx.objectStore('parts'),meta=tx.objectStore('meta');
          if(write){const [id,category,brand,article,name,aliases]=write;parts.put({id,category,brand,article,name,aliases});}
          const all=parts.getAll(),checkpoint=meta.get('index');
          tx.oncomplete=()=>{db.close();resolve({rows:all.result,meta:checkpoint.result});};
          tx.onerror=()=>{db.close();reject(tx.error);};
        };
      });
      const snapshot=await sync();
      if(!snapshot.complete||snapshot.removed!==2)throw Error('Unsafe old-server snapshot rows not rejected');
      let saved=await inspect();
      if(saved.rows.length!==2||saved.rows.some(x=>x.article===fakeVin||x.id===id(24))||saved.meta.revision!=='1')
        throw Error('Unsafe old-server snapshot stored or checkpoint lost');
      // Simulate already-existing local data from a previous app version.
      // No refresh, so the legacy row must be invisible immediately.
      await inspect(legacy);
      window.__ciShopGet=()=>{throw Error('offline admission search unexpectedly contacted network');};
      const found=await search('Legacy');
      if(found.length!==1||found[0].id!==id(21)||(await search(fakeVin)).length)
        throw Error('Legacy invalid cached reference visible before refresh');
      window.__ciShopGet=async path=>{
        if(path===prefix+'manifest')return {enabled:true,revision,count:2};
        if(path.startsWith(prefix+'changes')){
          if(mode==='old-delta')return {enabled:true,rows:[
            ['2',...record(21,'OFF-ADM-001','Updated unsafe alias',fakeVin)],
            ['3',...record(27,'OFF-ADM-005','Fixture city bus part')],
            ['4',...safe3]],next:null,revision};
          if(mode==='tombstone')return {enabled:true,rows:[['5',id(25)]],next:null,revision};
        }
        throw Error('unexpected incremental admission fixture request '+path);
      };
      mode='old-delta';revision='4';
      const update=await sync();
      if(!update.complete||update.removed!==2)throw Error('Unsafe old-server delta not deleted');
      saved=await inspect();
      if(saved.meta.revision!=='4'||saved.rows.some(r=>r.id===id(21)||r.id===id(27))||
        !saved.rows.some(r=>r.id===id(22))||!saved.rows.some(r=>r.id===id(26)))
        throw Error('Unsafe update persisted or valid rows/checkpoint lost');
      if((await search('Legacy')).length)throw Error('Legacy cached row leaked after invalid delta');
      mode='tombstone';revision='5';
      const removed=await sync();saved=await inspect();
      if(!removed.complete||removed.removed!==1||saved.rows.length!==2||saved.meta.revision!=='5'||
        saved.rows.some(r=>r.id===id(25)))throw Error('Legacy row was not physically removed by tombstone');
      if(!(await sync()).unchanged||(await search('Passenger seat')).length!==1||(await search('Safe truck part')).length!==1)
        throw Error('Valid cache/checkpoint regressed after removal');
      return true;
    }
    async function referenceCanonicalParity(){
      const dbName='traksos-reviewed-reference-index';
      await new Promise((resolve,reject)=>{const r=indexedDB.deleteDatabase(dbName);r.onsuccess=resolve;r.onerror=()=>reject(r.error);});
      const prefix='/api/shop/catalog/index/';
      const rows=[
        ['electric','MAKER-A','SYN 123 456','Fixture electric part'],
        ['brakes','MAKER-B','SYN123456','Fixture brake part'],
        ['electric','MAKER-A','000123456','Fixture leading zeros'],
        ['air','MAKER-C','A-1234567','Осушитель воздуха в сборе'],
        ['electric','MAKER-C','A 1234567','Fixture electric component'],
        ['electric','MAKER-X','TESTA1234A1234567','Unsafe fixture']
      ].map((row,i)=>['00000000-0000-4000-8000-0000000000'+String(31+i).padStart(2,'0'),...row,null]);
      window.__ciShopGet=async path=>{
        if(path===prefix+'manifest')return {enabled:true,revision:'1',count:rows.length};
        if(path.startsWith(prefix+'page'))return {enabled:true,rows,next:null};
        throw Error('unexpected fixture request '+path);
      };
      if(!(await module.syncOfflineReferences()).complete)throw Error('canonical fixture did not sync');
      window.__ciShopGet=()=>{throw Error('offline canonical search contacted network');};
      const search=module.searchOfflineReferences;
      const pair=async(query,category,expected)=>{
        const actual=(await search(query,category)).map(p=>p.brand+'/'+p.article).sort();
        if(JSON.stringify(actual)!==JSON.stringify([...expected].sort()))
          throw Error('canonical parity '+query+' / '+category+': '+JSON.stringify(actual));
      };
      const a='MAKER-A/SYN 123 456',b='MAKER-B/SYN123456';
      await pair('SYN123456','all',[a,b]);
      await pair('SYN-123-456','all',[a,b]);
      await pair('SYN 123 456','all',[a,b]);
      await pair('SYN123456','electric',[a]);
      await pair('SYN123456','brakes',[b]);
      await pair('SYN123456','air',[]);
      await pair('000123456','all',['MAKER-A/000123456']);
      await pair('123456','all',[b,'MAKER-A/000123456','MAKER-C/A-1234567','MAKER-C/A 1234567']); // ordinary substring, no invented exact identity
      await pair('Fixture brake SYN123456','all',[b]);
      await pair('A1234567','all',['MAKER-C/A-1234567','MAKER-C/A 1234567']);
      await pair('A1234567','air',['MAKER-C/A-1234567']);
      await pair('осушитель A1234567','all',[]); // ambiguous/name-qualified query cannot use canonical bypass
      await pair('TESTA1234A1234567','all',[]);
      await pair('TEST A1234A 1234567','all',[]);
      return true;
    }
    const parts=await exercise(false,module.syncOfflineParts,module.searchOfflineParts,partId);
    const references=await exercise(true,module.syncOfflineReferences,module.searchOfflineReferences,refId);
    references.admission=await referenceAdmission();
    references.canonicalParity=await referenceCanonicalParity();
    return {parts,references};
  });
  for(const type of ['parts','references'])
    for(const [key,value] of Object.entries(results[type]))
      assert.equal(value,true,type+':'+key);
  console.log('PASS: Chromium/IndexedDB checkpoint integrity and offline jargon separation on both indexes');
}finally{await browser.close()}
