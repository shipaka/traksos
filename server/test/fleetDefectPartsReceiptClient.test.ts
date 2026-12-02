import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {FleetDefectPartsClient} from '../../web/src/screens/fleetDefectPartsClient.ts';
import {decodeReceiptPage,visibleReceiptPage,type ReceiptGrant} from '../../web/src/screens/fleetDefectPartsReceiptModel.ts';

function fixture(){
  const scope={accountId:randomUUID(),organizationId:randomUUID(),vehicleId:randomUUID(),
    sheetId:randomUUID(),revision:2,sessionEpoch:'session',generation:1,canRead:true as const,canRequestReview:true};
  const grant:ReceiptGrant={scope,canReadReceipts:true};
  const selection={lineId:'l1',defectId:'d1',catalogPartId:'p1',article:'001',quantity:1};
  const requestId=randomUUID();
  const item={sheetId:scope.sheetId,revision:2,requestId,eventId:randomUUID(),recordedAt:'2026-12-01T10:00:00.000Z'};
  const page={sheetId:scope.sheetId,revision:2,items:[item],nextBeforeEventId:null as string|null,observation:'observed'};
  const state={online:true,current:true,allowed:true,posts:[] as {path:string;body:unknown}[]};
  const client=new FleetDefectPartsClient({online:()=>state.online,isCurrent:()=>state.current,now:()=>100,newId:()=>requestId,
    async post(path,body){state.posts.push({path,body:structuredClone(body)});
      if(path.endsWith('/evidence'))throw Error('uncertain');return page;}});
  const read=()=>client.readReceipts(grant,{requestId},()=>state.allowed);
  return {scope,grant,selection,requestId,item,page,state,client,read};
}
test('I exact historical search sends only scoped request id',async()=>{
  const f=fixture(),e=await f.read();
  assert.match(f.state.posts[0].path,/\/parts\/receipts$/);
  assert.deepEqual(f.state.posts[0].body,{expectedRevision:2,requestId:f.requestId});
  assert.equal(e.page.items[0].eventId,f.item.eventId);
  assert.equal(visibleReceiptPage(f.grant,e,200)?.observation,'observed');
});
test('I missing receipt never clears ambiguous write; observed also does not clear it',async()=>{
  const f=fixture();await assert.rejects(f.client.submit(f.scope,{grant:f.scope,intentId:randomUUID(),requestId:f.requestId,
    previousId:null,selection:f.selection},true));
  f.page.items=[];f.page.observation='not_observed';
  assert.equal((await f.read()).page.observation,'not_observed');
  assert.equal(f.client.hasUnresolvedEvidence,true);
  f.page.items=[f.item];f.page.observation='observed';
  await f.read();assert.equal(f.client.hasUnresolvedEvidence,true);
  await assert.rejects(f.client.submit(f.scope,{grant:f.scope,intentId:randomUUID(),requestId:f.requestId,
    previousId:null,selection:f.selection},true));
  assert.equal(f.state.posts.filter(p=>p.path.endsWith('/evidence')).length,1);
});
test('I independent receipt grant and online scope mandatory',async()=>{
  const f=fixture();f.state.allowed=false;await assert.rejects(f.read());
  f.state.allowed=true;f.state.current=false;await assert.rejects(f.read());
  f.state.current=true;f.state.online=false;await assert.rejects(f.read());
  assert.equal(f.state.posts.length,0);
});
test('I reject wrong request, revision, duplicate rows and extra private fields',()=>{
  const f=fixture(),filter={requestId:f.requestId};
  assert.throws(()=>decodeReceiptPage(f.grant,filter,{...f.page,revision:3}));
  assert.throws(()=>decodeReceiptPage(f.grant,{requestId:randomUUID()},f.page));
  assert.throws(()=>decodeReceiptPage(f.grant,{beforeEventId:null},{...f.page,items:[f.item,f.item]}));
  assert.throws(()=>decodeReceiptPage(f.grant,filter,{...f.page,items:[{...f.item,intentId:randomUUID()}]}));
});
test('I cursor must match last item of full page and cannot repeat input cursor',()=>{
  const f=fixture(),items=Array.from({length:20},()=>({...f.item,requestId:randomUUID(),eventId:randomUUID()}));
  const page={...f.page,items,nextBeforeEventId:items[19].eventId};
  assert.equal(decodeReceiptPage(f.grant,{beforeEventId:null},page).items.length,20);
  assert.throws(()=>decodeReceiptPage(f.grant,{beforeEventId:items[0].eventId},page));
  assert.throws(()=>decodeReceiptPage(f.grant,{beforeEventId:null},{...page,nextBeforeEventId:randomUUID()}));
});
test('I invalidation and newer read discard late pages',async()=>{
  const f=fixture(),first=f.read();f.client.invalidate();await assert.rejects(first,/obsolete_receipt_page/);
  const a=f.read(),b=f.read();await assert.rejects(a,/obsolete_receipt_page/);await b;
});
test('I displayed page expires and cannot cross session or generation',async()=>{
  const f=fixture(),e=await f.read();
  assert.equal(visibleReceiptPage(f.grant,e,30100),null);
  assert.equal(visibleReceiptPage({...f.grant,scope:{...f.scope,sessionEpoch:'other'}},e,200),null);
  assert.equal(visibleReceiptPage({...f.grant,scope:{...f.scope,generation:2}},e,200),null);
});
