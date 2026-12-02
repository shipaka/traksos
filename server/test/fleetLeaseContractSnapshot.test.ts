import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {LeaseContractEvidence} from '../src/domain/fleetLeaseContractEvidence.ts';
import {createFleetLeaseContractSnapshot,leaseContractManifestDigest,leaseContractRevisionDigest,type LeaseSnapshotSource} from '../src/services/fleetLeaseContractSnapshot.ts';
const scope={organizationId:'org',authorityEpoch:'epoch',snapshotRevision:'rev1'};
const vehicleId='00000000-0000-4000-8000-000000000001';
const vehicles=[{vehicleId,vehicleEpoch:'v1'}];
const caller={actorId:'00000000-0000-4000-8000-000000000002',sessionHash:'a'.repeat(64)};
const row=(p:Partial<LeaseContractEvidence>={}):LeaseContractEvidence=>({
  ...scope,vehicleId,vehicleEpoch:'v1',contractId:'contract',revision:1,kind:'rental',
  state:'confirmed',startOn:'2026-01-01',endOn:'2027-01-01',assetOwnerPartyId:'lessor',
  fleetPartyId:'fleet',documentRevisionId:'doc1',maintenance:'fleet',repair:'shared',...p
});
function fixture(rows:LeaseContractEvidence[],patch:Partial<LeaseSnapshotSource>={},actual=rows){
  const calls:string[]=[];
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]){
      calls.push('query');
      assert.match(sql,/limit 5001/);
      assert.deepEqual(params,['org','epoch']);
      return actual as unknown as T[];
    },
    async one<T>(){throw new Error('unexpected one');}
  };
  const provider:LeaseSnapshotSource={
    async select(){calls.push('select');return {scope,vehicles,manifestDigest:leaseContractManifestDigest(scope,vehicles,rows)};},
    async verifiedDocuments(){calls.push('proof');return rows.filter(r=>r.state!=='unconfirmed').map(leaseContractRevisionDigest);},
    async stillCurrent(){calls.push('current');return true;},...patch
  };
  return {q,calls,authority:createFleetLeaseContractSnapshot(provider)};
}
test('exact manifest and independent proofs compose redacted existing calendar contract',async()=>{
  const f=fixture([row()]);
  const report=await f.authority.read(f.q,caller);
  assert.deepEqual(report,{scope,coverage:'complete',revisions:[{
    organizationId:'org',authorityEpoch:'epoch',contractId:'contract',vehicleId,kind:'rental',
    revision:1,state:'confirmed',endOn:'2027-01-01'}]});
  assert.deepEqual(f.calls,['select','query','proof','current']);
});
test('grant denial or malformed caller never queries contract data',async()=>{
  const f=fixture([row()],{async select(){return null;}});
  assert.equal(await f.authority.read(f.q,caller),null);
  assert.equal(await f.authority.read(f.q,{...caller,sessionHash:'bad'}),null);
  assert.deepEqual(f.calls,[]);
});
test('omitted, changed or unexpected source row fails manifest before proof',async()=>{
  for(const actual of [[],[row({endOn:'2028-01-01'})],[row(),row({contractId:'extra'})]]){
    const f=fixture([row()],{},actual);
    assert.equal(await f.authority.read(f.q,caller),null);
    assert.equal(f.calls.includes('proof'),false);
  }
});
test('wrong vehicle epoch or history gap fails before proof even with matching manifest',async()=>{
  for(const rows of [[row({vehicleEpoch:'old'})],[row({revision:2})],[row(),row()]]){
    const f=fixture(rows);
    assert.equal(await f.authority.read(f.q,caller),null);
    assert.equal(f.calls.includes('proof'),false);
  }
});
test('missing, extra, wrong or duplicate document proofs fail closed',async()=>{
  const rows=[row(),row({revision:2,documentRevisionId:'doc2'})];
  const k=leaseContractRevisionDigest(rows[0]!);
  for(const keys of [[],[k,k],[k,'f'.repeat(64)],[k,leaseContractRevisionDigest(rows[1]!),'a'.repeat(64)]]){
    const f=fixture(rows,{async verifiedDocuments(){return keys;}});
    assert.equal(await f.authority.read(f.q,caller),null);
  }
});
test('empty authorized manifest is distinct from incomplete or denied snapshot',async()=>{
  const f=fixture([]);
  assert.deepEqual(await f.authority.read(f.q,caller),{scope,coverage:'complete',revisions:[]});
  assert.deepEqual(f.calls,['select','query','proof','current']);
});
test('fresh evidence fence rejects revoke and provider failure',async()=>{
  for(const provider of [async()=>false,async()=>{throw new Error('unavailable');}]){
    const f=fixture([row()],{stillCurrent:provider});
    assert.equal(await f.authority.read(f.q,caller),null);
    assert.equal(await f.authority.stillCurrent(f.q,caller,scope),false);
  }
});
test('manifest is order independent but binds exact source revision and vehicle epochs',()=>{
  const rows=[row(),row({revision:2,documentRevisionId:'doc2'})];
  const d=leaseContractManifestDigest(scope,vehicles,rows);
  assert.equal(d,leaseContractManifestDigest(scope,vehicles,[...rows].reverse()));
  assert.notEqual(d,leaseContractManifestDigest({...scope,snapshotRevision:'rev2'},vehicles,rows));
  assert.notEqual(d,leaseContractManifestDigest(scope,[{vehicleId,vehicleEpoch:'v2'}],rows));
  assert.notEqual(leaseContractRevisionDigest(rows[0]!),leaseContractRevisionDigest(row({repair:'fleet'})));
});
