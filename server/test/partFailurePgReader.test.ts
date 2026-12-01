import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {PartFailurePgReader,type FailurePgDependencies} from '../src/services/partFailurePgReader.ts';
import {failureCutoffMs} from '../src/domain/partFailureComponentBridge.ts';
import type {ComponentEvent} from '../src/domain/fleetComponentLifecycle.ts';

const actorId='00000000-0000-4000-8000-000000000001',org='00000000-0000-4000-8000-000000000002',
  vehicle='00000000-0000-4000-8000-000000000003',other='00000000-0000-4000-8000-000000000004';
const owner:AuthUser={id:actorId,phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const policy={part:{manufacturerId:'m',articleId:'a',variantId:'v'},metric:'days' as const,threshold:90,
  installedFrom:'2025-01-01',installedBefore:'2025-02-01',asOf:'2025-06-01'};
const cutoff=failureCutoffMs(policy.asOf),at=Date.parse('2025-01-01T10:00:00Z');
const event:ComponentEvent={kind:'registered',id:'registered',actorId,atMs:at,recordedAtMs:at,
  odometerKm:null,reason:'recorded',evidence:{sourceType:'inspection',sourceRef:'proof'},
  component:{componentId:'c',kind:'aggregate',label:'part',manufacturer:null,article:null,serial:null}};
function fixture(opts:{missing?:boolean;gap?:boolean;foreign?:boolean;revoke?:boolean;historicalOutside?:boolean;proofPartial?:boolean}={}){
  const calls:string[]=[];let transactions=0;let proofCalls=0;
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]){
      calls.push(sql);
      if(sql.includes('fleet_component_streams')){
        assert.equal(params?.[0],org);assert.deepEqual(params?.[1],[vehicle]);
        return (opts.missing?[]:[{vehicle_id:opts.foreign?other:vehicle}]) as T[];
      }
      if(sql.includes('fleet_component_events')){
        assert.equal(params?.[2],cutoff);
        return [{vehicle_id:vehicle,sequence:opts.gap?2:1,event_id:event.id,actor_id:actorId,recorded_at_ms:String(at),payload:{}}] as T[];
      }
      return [];
    },
    async one<T>(){return null as T|null;},
  };
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){transactions++;return fn(q);},
    async exec(){throw new Error('writes forbidden');},async close(){}};
  const deps:FailurePgDependencies={
    currentOwnerCohort:async(conn)=>{assert.equal(conn,q);return {complete:true,items:[{vehicleId:vehicle}]};},
    historicalGrant:async(conn)=>{assert.equal(conn,q);return {accessRevision:'rev',coverage:'complete',vehicleIds:[opts.historicalOutside?other:vehicle]};},
    verifyRevision:async(conn)=>{assert.equal(conn,q);return !opts.revoke;},
    decode:()=>[event],
    proofs:async(conn)=>{assert.equal(conn,q);proofCalls++;return {coverage:opts.proofPartial?'partial':'complete',proofs:[]};},
  };
  return {reader:new PartFailurePgReader(db,deps),calls,stats:()=>({transactions,proofCalls})};
}
test('loads exact canonical rows and proofs in same read-only snapshot, fresh authorization after',async()=>{
  const f=fixture();const snap=await f.reader.readAuthorized(owner,org,policy,cutoff);
  assert.equal(snap?.coverage,'complete');assert.equal(snap?.streams[0].events[0].id,event.id);
  assert.equal(f.calls[0],'set transaction isolation level repeatable read read only');
  assert.equal(await f.reader.stillAuthorized(owner,org,'rev'),true);
  assert.deepEqual(f.stats(),{transactions:2,proofCalls:1});
});
test('missing stream and incomplete evidence never return a complete empty cohort',async()=>{
  for(const opts of [{missing:true},{proofPartial:true},{historicalOutside:true}]){
    const f=fixture(opts);const snap=await f.reader.readAuthorized(owner,org,policy,cutoff);
    assert.equal(snap?.coverage,'partial');assert.deepEqual(snap?.streams,[]);
  }
});
test('foreign row and sequence gap fail closed before proof source',async()=>{
  for(const opts of [{foreign:true},{gap:true}]){
    const f=fixture(opts);
    await assert.rejects(f.reader.readAuthorized(owner,org,policy,cutoff),{status:409});
    assert.equal(f.stats().proofCalls,0);
  }
});
test('driver cannot open transaction and revoked revision fails fresh check',async()=>{
  const f=fixture({revoke:true});
  assert.equal(await f.reader.readAuthorized({...owner,roles:['driver']},org,policy,cutoff),null);
  assert.equal(f.stats().transactions,0);
  assert.equal(await f.reader.stillAuthorized(owner,org,'rev'),false);
});
