import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {OdometerDraftStore,ODOMETER_DRAFT_KEY,ODOMETER_DRAFT_MAX_AGE} from '../../web/src/fleetOdometerDraft.ts';
import type {OdometerSubmission} from '../../web/src/screens/fleetOdometerView.ts';
const actorId='00000000-0000-4000-8000-000000000001',ownerId='00000000-0000-4000-8000-000000000002',vehicleId='00000000-0000-4000-8000-000000000003';
const scope={actorId,ownerId,vehicleId};
const payload:OdometerSubmission={requestKey:'00000000-0000-4000-8000-000000000004',
  observedAt:'2026-12-01T10:00:00.000Z',value:1000,unit:'km',photo:'data:image/jpeg;base64,'+'A'.repeat(1600)};
function fixture(){
  let token:string|null='test-bearer',now=Date.parse('2026-12-01T12:00:00Z');
  const map=new Map<string,string>();
  const storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);}};
  const store=new OdometerDraftStore(storage,()=>token,webcrypto as unknown as Crypto,()=>now);
  return {store,map,changeToken:(v:string|null)=>{token=v;},advance:(ms:number)=>{now+=ms;}};
}
test('saved payload encrypted, same request survives restore',async()=>{
  const f=fixture();await f.store.save(scope,payload);
  const raw=f.map.get(ODOMETER_DRAFT_KEY)!;assert.ok(!raw.includes(payload.photo));assert.ok(!raw.includes(vehicleId));
  assert.deepEqual((await f.store.read(scope))?.payload,payload);
  assert.equal((await f.store.save(scope,payload)).savedAt,(await f.store.read(scope))?.savedAt);
});
test('other company, vehicle, account or bearer cannot restore payload',async()=>{
  const f=fixture();await f.store.save(scope,payload);
  assert.equal(await f.store.read({...scope,ownerId:actorId}),null);
  assert.equal(await f.store.read({...scope,vehicleId:ownerId}),null);
  f.changeToken('different-bearer');assert.equal(await f.store.read(scope),null);
});
test('one pending slot never overwrites other request or vehicle',async()=>{
  const f=fixture();await f.store.save(scope,payload);
  await assert.rejects(f.store.save(scope,{...payload,value:1001}));
  await assert.rejects(f.store.save({...scope,vehicleId:ownerId},payload));
  assert.deepEqual((await f.store.read(scope))?.payload,payload);
});
test('expired draft is removed; tampered metadata cannot decrypt',async()=>{
  const f=fixture();await f.store.save(scope,payload);
  const changed=JSON.parse(f.map.get(ODOMETER_DRAFT_KEY)!);changed.savedAt--;
  f.map.set(ODOMETER_DRAFT_KEY,JSON.stringify(changed));assert.equal(await f.store.read(scope),null);
  f.advance(ODOMETER_DRAFT_MAX_AGE+1);assert.equal(await f.store.read(scope),null);
  assert.equal(f.map.has(ODOMETER_DRAFT_KEY),false);
});
test('remove only exact acknowledged or explicitly discarded request',async()=>{
  const f=fixture();await f.store.save(scope,payload);
  assert.equal(await f.store.remove(scope,actorId),false);
  assert.equal(await f.store.remove({...scope,ownerId:actorId},payload.requestKey),false);
  assert.equal(await f.store.remove(scope,payload.requestKey),true);
  assert.equal(await f.store.read(scope),null);
});
test('late encryption cannot resurrect draft after account switch',async()=>{
  const f=fixture();const pending=f.store.save(scope,payload);
  f.changeToken('new-bearer');
  await assert.rejects(pending);assert.equal(f.map.has(ODOMETER_DRAFT_KEY),false);
});
