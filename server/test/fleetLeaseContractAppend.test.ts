import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {LeaseContractEvidence} from '../src/domain/fleetLeaseContractEvidence.ts';
import {appendFleetLeaseContract,type LeaseAppendAuthority,type LeaseAppendCommand} from '../src/services/fleetLeaseContractAppend.ts';
import {leaseContractManifestDigest,leaseContractRevisionDigest} from '../src/services/fleetLeaseContractSnapshot.ts';
const actorId='00000000-0000-4000-8000-000000000001';
const vehicleId='00000000-0000-4000-8000-000000000002';
const requestId='00000000-0000-4000-8000-000000000003';
const caller={actorId,sessionHash:'a'.repeat(64)};
const scope={organizationId:'org',authorityEpoch:'epoch',snapshotRevision:'s1'};
const vehicles=[{vehicleId,vehicleEpoch:'v1'}];
const row=(p:Partial<LeaseContractEvidence>={}):LeaseContractEvidence=>({
  organizationId:'org',authorityEpoch:'epoch',vehicleId,vehicleEpoch:'v1',
  contractId:'lease1',revision:1,kind:'leasing',state:'confirmed',startOn:'2026-01-01',
  endOn:'2027-01-01',assetOwnerPartyId:'lessor',fleetPartyId:'fleet',documentRevisionId:'doc1',
  maintenance:'fleet',repair:'shared',...p
});
const cmd=(p:Partial<LeaseContractEvidence>={},expectedRevision=0):LeaseAppendCommand=>({requestId,expectedRevision,row:row(p)});
type Receipt={actor_id:string;contract_id:string;revision:number};
function fixture(rows:LeaseContractEvidence[]=[],receipt:Receipt|null=null,patch:Partial<LeaseAppendAuthority>={}){
  const events:string[]=[];
  let committed=false,rolledBack=false;
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
      if(sql.startsWith('set local'))return [];
      if(sql.includes('limit 5001')){events.push('read');return rows as unknown as T[];}
      if(sql.includes('limit 2')){events.push('receipt');return (receipt?[receipt]:[]) as unknown as T[];}
      if(sql.startsWith('insert into fleet_lease_contract_revisions')){
        events.push('insert');
        assert.equal(params?.[15],requestId);
        assert.equal(params?.[16],actorId);
        return [{request_id:requestId,actor_id:actorId,revision:params?.[3]}] as unknown as T[];
      }
      throw new Error('unexpected query');
    },
    async one<T>():Promise<T|null>{throw new Error('unexpected one');}
  };
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    try{const result=await fn(q);committed=true;return result;}
    catch(e){rolledBack=true;throw e;}
  },async exec(){throw new Error('unexpected exec');},async close(){}};
  const authority:LeaseAppendAuthority={
    async lockAndAuthorize(){events.push('lock');return {scope,vehicles,nextSnapshotRevision:'s2',
      manifestDigest:leaseContractManifestDigest(scope,vehicles,rows)};},
    async verifiedDocuments(_q,_c,_s,rs){events.push('proof');return rs.map(leaseContractRevisionDigest);},
    async stillCurrent(_q,_c,s){events.push('current:'+s.snapshotRevision);return true;},
    async approveChange(){events.push('approve');return true;},
    async publish(_q,_c,previous,next,digest){
      events.push('publish');assert.equal(previous.snapshotRevision,'s1');
      assert.equal(next.snapshotRevision,'s2');assert.match(digest,/^[0-9a-f]{64}$/);return true;
    },...patch
  };
  return {db,authority,events,get committed(){return committed;},get rolledBack(){return rolledBack;}};
}
test('new exact authorized revision and publication occur in same transaction',async()=>{
  const f=fixture();
  assert.deepEqual(await appendFleetLeaseContract(f.db,caller,cmd(),f.authority),{status:'saved',revision:1});
  assert.deepEqual(f.events,['lock','read','receipt','proof','current:s1','approve','current:s1','insert','publish','current:s2']);
  assert.equal(f.committed,true);
});
test('confirmed extension appends next revision, stale expected revision rejected',async()=>{
  const f=fixture([row()]);
  assert.deepEqual(await appendFleetLeaseContract(f.db,caller,cmd({revision:2,documentRevisionId:'doc2',endOn:'2028-01-01'},1),f.authority),{status:'saved',revision:2});
  const stale=fixture([row()]);
  assert.deepEqual(await appendFleetLeaseContract(stale.db,caller,cmd(),stale.authority),{status:'unavailable'});
  assert.equal(stale.events.includes('insert'),false);
});
test('exact receipt replay under current scope does not append or publish',async()=>{
  const f=fixture([row(),row({revision:2,documentRevisionId:'doc2'})],{actor_id:actorId,contract_id:'lease1',revision:1});
  assert.deepEqual(await appendFleetLeaseContract(f.db,caller,cmd(),f.authority),{status:'replayed',revision:1});
  assert.equal(f.events.includes('insert'),false);assert.equal(f.events.includes('publish'),false);
});
test('changed payload, other actor or malformed null on replay is denied',async()=>{
  const receipt={actor_id:actorId,contract_id:'lease1',revision:1};
  const inputs=[{f:fixture([row()],receipt),command:cmd({endOn:'2028-01-01'})},
    {f:fixture([row()],{...receipt,actor_id:vehicleId}),command:cmd()},
    {f:fixture([row({endOn:null})],receipt),command:cmd({endOn:undefined})}];
  for(const {f,command} of inputs){
    assert.deepEqual(await appendFleetLeaseContract(f.db,caller,command,f.authority),{status:'unavailable'});
    assert.equal(f.events.includes('insert'),false);
  }
});
test('unconfirmed extension, resurrection and simultaneous active contracts denied',async()=>{
  const cases=[
    {rows:[row()],command:cmd({revision:2,state:'unconfirmed',maintenance:'unknown',repair:'unknown',documentRevisionId:null},1)},
    {rows:[row(),row({revision:2,state:'ended',documentRevisionId:'doc2'})],command:cmd({revision:3,documentRevisionId:'doc3'},2)},
    {rows:[row()],command:cmd({contractId:'second'})},
    {rows:[],command:cmd({state:'ended'})}
  ];
  for(const c of cases){const f=fixture(c.rows);
    assert.deepEqual(await appendFleetLeaseContract(f.db,caller,c.command,f.authority),{status:'unavailable'});
    assert.equal(f.events.includes('insert'),false);}
});
test('authorization, independent proof and approval each required',async()=>{
  for(const patch of [{async lockAndAuthorize(){return null;}},{async verifiedDocuments(){return [];}},{async approveChange(){return false;}}]){
    const f=fixture([],null,patch);
    assert.deepEqual(await appendFleetLeaseContract(f.db,caller,cmd(),f.authority),{status:'unavailable'});
    assert.equal(f.events.includes('insert'),false);
  }
});
test('failure to publish or final scope revocation rejects transaction after insert',async()=>{
  for(const patch of [{async publish(){return false;}},{async stillCurrent(_q:Queryable,_c:typeof caller,s:typeof scope){return s.snapshotRevision!=='s2';}}]){
    const f=fixture([],null,patch);
    assert.deepEqual(await appendFleetLeaseContract(f.db,caller,cmd(),f.authority),{status:'unavailable'});
    assert.equal(f.events.includes('insert'),true);assert.equal(f.rolledBack,true);assert.equal(f.committed,false);
  }
});
test('wrong vehicle epoch or non-PG driver fails closed',async()=>{
  const f=fixture();
  assert.deepEqual(await appendFleetLeaseContract(f.db,caller,cmd({vehicleEpoch:'old'}),f.authority),{status:'unavailable'});
  assert.equal(f.events.includes('insert'),false);
  assert.deepEqual(await appendFleetLeaseContract({...f.db,driver:'mini'},caller,cmd(),f.authority),{status:'unavailable'});
});
