import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readRegionalAdvertisingSnapshot,type RegionalAdvertisingReaders} from '../src/services/regionalAdvertisingSnapshot.ts';

const actor:AuthUser={id:'11111111-1111-4111-8111-111111111111',phone:'synthetic',name:null,roles:['admin'],status:'active',owner_id:null};
const scope={regionId:'spb',service:'diag',from:'2026-11-23T00:00:00.000Z',to:'2026-11-30T00:00:00.000Z'};
const policy={minOrders:20,minFailed:5,minSlots:10,minSpendKopecks:10000,minFailureBps:2500,minUncoveredBps:3000};
const asOf='2026-12-01T10:00:00.000Z';

function fixture(){
  const calls:string[]=[];
  let live=true,after=true;
  const tx={query:async(sql:string)=>{calls.push(sql);return [];},
    one:async(sql:string)=>sql.includes('transaction_timestamp')?{as_of:asOf}:live?{id:actor.id}:null} as unknown as Queryable;
  const db={driver:'pg',tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(tx),
    one:async()=>after?{id:actor.id}:null} as unknown as Db;
  const readers:RegionalAdvertisingReaders={
    spend:async(q,c)=>{assert.equal(q,tx);assert.equal(c.asOf,asOf);assert.ok(Object.isFrozen(c.scope));calls.push('spend');
      return {context:c,revision:'s1',coverage:'complete',kind:'regional_spend',value:{confirmedKopecks:'10000',unattributedKopecks:'0'}};},
    demand:async(q,c)=>{assert.equal(q,tx);calls.push('demand');
      return {context:c,revision:'d1',coverage:'complete',kind:'regional_demand',value:{orders:20,failedNoProvider:5,attributedConversions:10,unknownAttribution:0}};},
    supply:async(q,c)=>{assert.equal(q,tx);calls.push('supply');
      return {context:c,revision:'a1',coverage:'complete',kind:'regional_eligible_slots',value:{observedSlots:10,slotsWithoutEligibleProvider:3}};},
  };
  return {db,calls,settings:{enabled:true,scope,policy,policyId:'fixture-v1',readers},
    revoke:()=>{live=false;},revokeAfter:()=>{after=false;}};
}

test('reads exact evidence sequentially on a single read-only snapshot',async()=>{
  const f=fixture();
  const result=await readRegionalAdvertisingSnapshot(f.db,actor,f.settings);
  assert.equal(result.status,'review_spend_and_coverage');
  assert.deepEqual(f.calls,['set transaction isolation level repeatable read read only','spend','demand','supply']);
});
test('default-off, role and live revocation prevent source access',async()=>{
  const f=fixture();
  await assert.rejects(readRegionalAdvertisingSnapshot(f.db,actor));
  await assert.rejects(readRegionalAdvertisingSnapshot(f.db,{...actor,roles:['client']},f.settings));
  f.revoke();
  await assert.rejects(readRegionalAdvertisingSnapshot(f.db,actor,f.settings));
  assert.ok(!f.calls.includes('spend'));
});
test('legacy sources remain explicitly insufficient, not complete regional observations',async()=>{
  const f=fixture();
  const readers:RegionalAdvertisingReaders={
    spend:async(_q,c)=>({context:c,revision:'s1',coverage:'partial',kind:'campaign_only'}),
    demand:async(_q,c)=>({context:c,revision:'d1',coverage:'partial',kind:'retained_creation_cohort'}),
    supply:async(_q,c)=>({context:c,revision:'a1',coverage:'partial',kind:'fixed_point_supply'}),
  };
  assert.deepEqual(await readRegionalAdvertisingSnapshot(f.db,actor,{...f.settings,readers}),{
    status:'insufficient_evidence',reasons:['spend_campaign_only_partial','demand_retained_creation_cohort_partial','supply_fixed_point_supply_partial']});
});
test('rejects mismatched snapshot, scope and false complete legacy labels',async()=>{
  const f=fixture();
  for(const overrides of [{context:{scope:{...scope,regionId:'lo'},policyId:'fixture-v1',asOf,currency:'RUB'}},
    {context:{scope,policyId:'fixture-v1',asOf:'2026-12-01T09:00:00.000Z',currency:'RUB'}},
    {kind:'fixed_point_supply'}]){
    const supply:RegionalAdvertisingReaders['supply']=async(q,c)=>({...await f.settings.readers.supply(q,c) as object,...overrides});
    await assert.rejects(readRegionalAdvertisingSnapshot(f.db,actor,{...f.settings,readers:{...f.settings.readers,supply}}),/regional evidence/);
  }
});
test('no rounded monetary overflow or silent source failure',async()=>{
  const f=fixture();
  const spend:RegionalAdvertisingReaders['spend']=async(q,c)=>({...await f.settings.readers.spend(q,c) as object,value:{confirmedKopecks:'9007199254740992',unattributedKopecks:'0'}});
  await assert.rejects(readRegionalAdvertisingSnapshot(f.db,actor,{...f.settings,readers:{...f.settings.readers,spend}}),/exact supported range/);
  const broken:RegionalAdvertisingReaders['spend']=async()=>{throw Error('source unavailable');};
  await assert.rejects(readRegionalAdvertisingSnapshot(f.db,actor,{...f.settings,readers:{...f.settings.readers,spend:broken}}),/source unavailable/);
});
test('rejects future scope and fresh authorization loss before returning exact aggregate',async()=>{
  const f=fixture();
  await assert.rejects(readRegionalAdvertisingSnapshot(f.db,actor,{...f.settings,scope:{...scope,to:'2026-12-02T00:00:00.000Z'}}),/snapshot period/);
  f.revokeAfter();
  await assert.rejects(readRegionalAdvertisingSnapshot(f.db,actor,f.settings));
});
