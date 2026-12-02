import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {FleetDefectPartsClient,type EvidenceIntent} from '../../web/src/screens/fleetDefectPartsClient.ts';
import type {PartsGrant} from '../../web/src/screens/fleetDefectPartsView.ts';

function fixture(){
  const grant:PartsGrant={accountId:randomUUID(),organizationId:randomUUID(),vehicleId:randomUUID(),
    sheetId:randomUUID(),revision:2,sessionEpoch:'session1',generation:1,canRead:true,canRequestReview:true};
  const selection={lineId:'l1',defectId:'d1',catalogPartId:'p1',article:'001',quantity:2};
  const intent:EvidenceIntent={grant,intentId:randomUUID(),previousId:null,selection};
  const posts:{path:string;body:any}[]=[];
  const state={online:true,current:grant,fail:false,wrongReceipt:false,wrongPreview:false};
  const client=new FleetDefectPartsClient({
    isCurrent:g=>JSON.stringify(g)===JSON.stringify(state.current),online:()=>state.online,
    now:()=>100,newId:randomUUID,
    async post(path,body){
      posts.push({path,body:structuredClone(body)});
      if(state.fail)throw Object.assign(Error('unknown result'),{status:403});
      if(path.endsWith('/evidence'))return {sheetId:grant.sheetId,revision:2,
        requestId:state.wrongReceipt?randomUUID():(body as {requestId:string}).requestId,eventId:randomUUID(),replayed:posts.length>1};
      return {organizationId:grant.organizationId,vehicleId:grant.vehicleId,sheetId:grant.sheetId,
        revision:2,canRequestReview:true,projection:{sheetId:grant.sheetId,revision:2,
          lines:[{...selection,quantity:state.wrongPreview?3:2,component:'Тормоза',state:'needs_mechanic_confirmation'}]},
        demand:{sheetId:grant.sheetId,revision:2,state:'unavailable',groups:[],
          unlinkedLineIds:['l1'],reservationCreated:false,purchaseCreated:false}};
    },
  });
  return {grant,intent,selection,posts,state,client};
}
test('G preview sends exact scoped selections and validates response',async()=>{
  const f=fixture(),v=await f.client.preview(f.grant,[f.selection]);
  assert.equal(v.grant.sheetId,f.grant.sheetId);
  assert.match(f.posts[0].path,/\/parts\/preview$/);
  assert.deepEqual(f.posts[0].body,{expectedRevision:2,selections:[f.selection]});
  f.state.wrongPreview=true;
  await assert.rejects(f.client.preview(f.grant,[f.selection]),/invalid_preview/);
});
test('G no explicit confirmation, stale grant or offline means no evidence call',async()=>{
  const f=fixture();
  await assert.rejects(f.client.submit(f.grant,f.intent,false));
  f.state.online=false;await assert.rejects(f.client.submit(f.grant,f.intent,true));
  f.state.online=true;f.state.current={...f.grant,generation:2};
  await assert.rejects(f.client.submit(f.grant,f.intent,true));assert.equal(f.posts.length,0);
});
test('G ambiguous 403 retains identical body and prevents a new write',async()=>{
  const f=fixture();f.state.fail=true;
  await assert.rejects(f.client.submit(f.grant,f.intent,true));
  assert.equal(f.client.hasUnresolvedEvidence,true);
  await assert.rejects(f.client.submit(f.grant,f.intent,true));
  await assert.rejects(f.client.preview(f.grant,[f.selection]));
  f.state.fail=false;const receipt=await f.client.retry(f.grant);
  assert.deepEqual(f.posts[0],f.posts[1]);assert.equal(receipt.requestId,f.posts[0].body.requestId);
  assert.equal(f.client.hasUnresolvedEvidence,false);
});
test('G malformed receipt cannot clear unresolved evidence',async()=>{
  const f=fixture();f.state.wrongReceipt=true;
  await assert.rejects(f.client.submit(f.grant,f.intent,true),/invalid_receipt/);
  assert.equal(f.client.hasUnresolvedEvidence,true);
  f.state.wrongReceipt=false;await f.client.retry(f.grant);
  assert.deepEqual(f.posts[0],f.posts[1]);
});
test('G retries never cross account, session or revision',async()=>{
  const f=fixture();f.state.fail=true;await assert.rejects(f.client.submit(f.grant,f.intent,true));
  for(const delta of [{accountId:randomUUID()},{sessionEpoch:'new'},{revision:3},{vehicleId:randomUUID()}]){
    f.state.current={...f.grant,...delta};await assert.rejects(f.client.retry(f.state.current));
  }
  assert.equal(f.posts.length,1);
  f.state.current={...f.grant,generation:2};f.state.fail=false;
  await f.client.retry(f.state.current);assert.deepEqual(f.posts[0],f.posts[1]);
});
test('G late preview is discarded after synchronous invalidation',async()=>{
  const f=fixture(),pending=f.client.preview(f.grant,[f.selection]);
  f.client.invalidate();await assert.rejects(pending,/obsolete_preview/);
});
test('G concurrent retry is blocked and obsolete ACK preserves original key',async()=>{
  const f=fixture(),pending=f.client.submit(f.grant,f.intent,true);
  await assert.rejects(f.client.retry(f.grant),/retry_not_available/);
  f.client.invalidate();await assert.rejects(pending,/obsolete_receipt/);
  assert.equal(f.client.hasUnresolvedEvidence,true);
  await f.client.retry(f.grant);assert.deepEqual(f.posts[0],f.posts[1]);
});
