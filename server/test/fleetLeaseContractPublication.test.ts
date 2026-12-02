import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {bindFleetLeasePublishedGrant,createFleetLeasePublicationWriter,readFleetLeasePublication,
  type LeasePublicationPolicy} from '../src/services/fleetLeaseContractPublication.ts';
const scope={organizationId:'org',authorityEpoch:'epoch',snapshotRevision:'s1'};
const next={...scope,snapshotRevision:'s2'};
const caller={actorId:'00000000-0000-4000-8000-000000000001',sessionHash:'a'.repeat(64)};
const vehicleId='00000000-0000-4000-8000-000000000002';
const old={snapshot_revision:'s1',generation:1,manifest_digest:'b'.repeat(64),approval_id:'approval1'};
const newer={snapshot_revision:'s2',generation:2,manifest_digest:'c'.repeat(64),approval_id:'approval2'};
const authorized={scope,vehicles:[{vehicleId,vehicleEpoch:'v1'}]};
function fixture(current:unknown[]=[old],inserted:unknown[]=[newer],patch:Partial<LeasePublicationPolicy>={}){
  const events:string[]=[];
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
      if(sql.startsWith('select snapshot_revision')){
        events.push('read');assert.match(sql,/order by generation desc limit 1/);
        assert.deepEqual(params,['org','epoch']);return current as T[];
      }
      if(sql.startsWith('insert into fleet_lease_contract_publications')){
        events.push('insert');assert.match(sql,/not exists/);assert.match(sql,/on conflict do nothing/);
        assert.deepEqual(params,['org','epoch','s2',newer.manifest_digest,'approval2',
          caller.actorId,'s1',1,old.manifest_digest,'approval1']);
        return inserted as T[];
      }
      throw new Error('unexpected query');
    },
    async one<T>():Promise<T|null>{throw new Error('unexpected one');}
  };
  const policy:LeasePublicationPolicy={
    async approveLocked(_q,c,previous,proposal){
      events.push('approve');assert.deepEqual(c,caller);assert.deepEqual(previous.scope,scope);
      assert.equal(previous.manifestDigest,old.manifest_digest);assert.equal(previous.approvalId,'approval1');
      assert.deepEqual(proposal.scope,next);assert.equal(proposal.generation,2);
      assert.equal(proposal.manifestDigest,newer.manifest_digest);return 'approval2';
    },
    async stillApprovedLocked(_q,_c,change){
      events.push('fence');assert.equal(change.next.approvalId,'approval2');return true;
    },...patch
  };
  return {q,events,write:createFleetLeasePublicationWriter(policy)};
}
test('exact independent approval and predecessor CAS publish next generation',async()=>{
  const f=fixture();
  assert.equal(await f.write(f.q,caller,scope,next,newer.manifest_digest),true);
  assert.deepEqual(f.events,['read','approve','fence','insert']);
});
test('no bootstrap and no fallback when current metadata absent or malformed',async()=>{
  for(const rows of [[],[{...old,generation:0}],[{...old,manifest_digest:'bad'}],[old,newer]]){
    const f=fixture(rows);
    assert.equal(await f.write(f.q,caller,scope,next,newer.manifest_digest),false);
    assert.deepEqual(f.events,['read']);
  }
});
test('stale previous or exhausted generation cannot publish',async()=>{
  for(const rows of [[newer],[{...old,generation:2147483647}]]){
    const f=fixture(rows);
    assert.equal(await f.write(f.q,caller,scope,next,newer.manifest_digest),false);
    assert.deepEqual(f.events,['read']);
  }
});
test('namespace change, reused current version or malformed session denied before read',async()=>{
  const f=fixture();
  assert.equal(await f.write(f.q,caller,scope,{...next,authorityEpoch:'other'},newer.manifest_digest),false);
  assert.equal(await f.write(f.q,caller,scope,scope,newer.manifest_digest),false);
  assert.equal(await f.write(f.q,{...caller,sessionHash:'bad'},scope,next,newer.manifest_digest),false);
  assert.deepEqual(f.events,[]);
});
test('approval denial or revocation blocks insert',async()=>{
  for(const patch of [{async approveLocked(){return null;}},{async stillApprovedLocked(){return false;}}]){
    const f=fixture([old],[newer],patch);
    assert.equal(await f.write(f.q,caller,scope,next,newer.manifest_digest),false);
    assert.equal(f.events.includes('insert'),false);
  }
});
test('CAS conflict or incorrect returned tuple fails (C must roll back)',async()=>{
  for(const rows of [[],[{...newer,generation:3}],[{...newer,approval_id:'other'}],[{...newer,manifest_digest:old.manifest_digest}]]){
    const f=fixture([old],rows);
    assert.equal(await f.write(f.q,caller,scope,next,newer.manifest_digest),false);
    assert.equal(f.events.includes('insert'),true);
  }
});
test('approved live grant binds exact latest manifest and vehicle scope',async()=>{
  const f=fixture();
  assert.deepEqual(await readFleetLeasePublication(f.q,scope),{
    scope,generation:1,manifestDigest:old.manifest_digest,approvalId:'approval1'});
  assert.deepEqual(await bindFleetLeasePublishedGrant(f.q,authorized,async(_q,p)=>{
    assert.equal(p.approvalId,'approval1');return true;
  }),{...authorized,manifestDigest:old.manifest_digest});
});
test('grant rejects stale scope, duplicate vehicles and absent approval',async()=>{
  const stale=fixture([newer]);
  assert.equal(await bindFleetLeasePublishedGrant(stale.q,authorized,async()=>true),null);
  const f=fixture();
  assert.equal(await bindFleetLeasePublishedGrant(f.q,{...authorized,vehicles:[...authorized.vehicles,...authorized.vehicles]},async()=>true),null);
  assert.deepEqual(f.events,[]);
  assert.equal(await bindFleetLeasePublishedGrant(f.q,authorized,async()=>false),null);
});
