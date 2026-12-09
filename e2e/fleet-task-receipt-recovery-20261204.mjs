// Real browser IndexedDB, no production requests. Same-scope recovery,
 // session and grant isolation, concurrent reservations and exact removal.
import {build} from 'esbuild';
import {chromium} from 'playwright';
const bundle=await build({stdin:{contents:`
import {fleetTaskReceiptSlot,fleetTaskReceiptStore,planFleetTaskReceipt} from './web/src/screens/fleetTaskReceiptStore.ts';
window.receipt={slot:fleetTaskReceiptSlot,store:fleetTaskReceiptStore,plan:planFleetTaskReceipt};
`,resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',format:'iife'});
const browser=await chromium.launch();
try{
 const context=await browser.newContext();
 await context.route('http://localhost:18654/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>receipt CI</title>'}));
 const a=await context.newPage(),b=await context.newPage();
 const load=async page=>{await page.goto('http://localhost:18654/');await page.addScriptTag({content:bundle.outputFiles[0].text});};
 await load(a);await load(b);
 const scope='11111111-1111-4111-8111-111111111111';
 const slot=await a.evaluate(scope=>window.receipt.slot('synthetic-session',scope,'owner'),scope);
 const ids=['22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333'];
 const reserve=(page,id)=>page.evaluate(({slot,id})=>window.receipt.store(slot,{kind:'reserve',requestId:id},()=>true),{slot,id});
 const result=await Promise.all([reserve(a,ids[0]),reserve(b,ids[1])]);
 if(!result[0]||result[0].requestId!==result[1]?.requestId)throw Error('Concurrent reservation not serialized');
 await load(a);
 const actual=await a.evaluate(slot=>window.receipt.store(slot,{kind:'read'},()=>true),slot);
 if(actual?.requestId!==result[0].requestId||Object.keys(actual).sort().join(',')!=='createdAt,requestId,slot')throw Error('Receipt lost or private payload persisted');
 const other=await a.evaluate(scope=>window.receipt.slot('new-session',scope,'owner'),scope);
 const newGrant=await a.evaluate(()=>window.receipt.slot('synthetic-session','44444444-4444-4444-8444-444444444444','owner'));
 for(const key of [other,newGrant])if(await a.evaluate(key=>window.receipt.store(key,{kind:'read'},()=>true),key)!==null)throw Error('Cross-session/grant receipt');
 const wrong=ids.find(x=>x!==actual.requestId);
 const same=await a.evaluate(({slot,wrong})=>window.receipt.store(slot,{kind:'clear',requestId:wrong},()=>true),{slot,wrong});
 if(same?.requestId!==actual.requestId)throw Error('Wrong request removed receipt');
 const cleared=await a.evaluate(({slot,id})=>window.receipt.store(slot,{kind:'clear',requestId:id},()=>true),{slot,id:actual.requestId});
 if(cleared!==null)throw Error('Exact clear failed');
 const denied=await a.evaluate(slot=>window.receipt.store(slot,{kind:'read'},()=>false).then(()=>false,()=>true),slot);
 if(!denied)throw Error('Stale fence accepted');
 console.log('PASS: durable scoped fleet receipt, cross-tab reservation, reload, exact clear and stale fence');
}finally{await browser.close();}

// Owner maintenance panels: isolated browser scope and delayed writes.
await import('./fleet-maintenance-scope.mjs');

await import('./insurance-reminder-setting-scope.mjs');

await import('./finance-doc-fleet-audit-432.mjs');
