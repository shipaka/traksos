import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {LocationOrderSnapshot,LocationTariffEvidence,LocationChangeProposal} from '../src/domain/orderLocationConsent.ts';
import {OrderLocationProposalStore,type LocationIssuePolicy,type LocationIssueScope} from '../src/services/orderLocationProposalStore.ts';

const orderId='00000000-0000-4000-8000-000000000001',ownerId='00000000-0000-4000-8000-000000000002',
  performerId='00000000-0000-4000-8000-000000000003';
const scope:LocationIssueScope={orderId,actorId:ownerId,sessionHash:'a'.repeat(64)};
const order:LocationOrderSnapshot={orderId,ownerId,performerId,revision:'r1',status:'en_route',service:'electric',
  location:{lat:59.90,lng:30.3,regionId:'spb',zoneId:'spb'},agreedCallOut:100000,
  standaloneRoadCall:true,reconsentEligible:true};
const location={lat:59.95,lng:30.4,regionId:'spb',zoneId:'spb'};
const command={requestId:'request-01',location};
type Row={proposal_id:string;proposal_digest:string;order_revision:string;authority_epoch:string;
  proposal:LocationChangeProposal;issued_by:string;issue_request_id:string;expires_ms:string;
  retired_ms:string|null;applied_ms:string|null};
function fixture(opts:{enabled?:boolean;driver?:'pg'|'mini';deny?:boolean;foreign?:boolean;badQuote?:boolean;failInsert?:boolean;sessionExpiry?:number}={}){
  const calls:string[]=[];let rows:Row[]=[];let now=400,expiry=1000,epoch='epoch-1',finalTime:number|undefined;
  const q={
    async one(sql:string,args:unknown[]=[]){
      if(sql.startsWith('select id,client_id')){calls.push('lock');return opts.foreign?null:{id:orderId,client_id:ownerId,performer_id:performerId,service:'electric'};}
      if(sql.includes('clock_timestamp()')){calls.push('clock');return {ms:String(now)};}
      if(sql.includes('issue_request_id=$3 for update')){calls.push('replay');return rows.find(r=>r.issued_by===args[1]&&r.issue_request_id===args[2])??null;}
      if(sql.includes('retired_ms is null and applied_ms is null for update')){calls.push('current');return rows.find(r=>r.retired_ms===null&&r.applied_ms===null)??null;}
      if(sql.startsWith('update order_location_proposals')){calls.push('retire');const r=rows.find(r=>r.proposal_id===args[1]);
        if(!r)return null;r.retired_ms=String(args[2]);return {proposal_id:r.proposal_id};}
      if(sql.startsWith('insert into order_location_proposals')){
        calls.push('insert');if(opts.failInsert)return null;
        const p=JSON.parse(String(args[5])) as LocationChangeProposal;
        rows.push({proposal_id:p.proposalId,proposal_digest:p.digest,order_revision:p.orderRevision,
          authority_epoch:String(args[4]),proposal:p,issued_by:String(args[6]),issue_request_id:String(args[7]),
          expires_ms:String(args[8]),retired_ms:null,applied_ms:null});
        if(finalTime!==undefined)now=finalTime;
        return {proposal_id:p.proposalId};
      }
      throw new Error('unexpected SQL '+sql);
    }
  } as unknown as Queryable;
  const db={driver:opts.driver??'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    calls.push('tx');const old=structuredClone(rows);try{return await fn(q);}catch(e){rows=old;calls.push('rollback');throw e;}
  }} as Db;
  const policy:LocationIssuePolicy=async(_,s,l)=>{
    calls.push('policy');if(opts.deny)return null;
    const quote:LocationTariffEvidence={orderId,orderRevision:order.revision,quoteId:'q'+expiry,tariffRevision:'t1',
      location:opts.badQuote?{...l,lat:l.lat+0.01}:{...l},callOut:120000,currency:'RUB',
      issuedAtMs:100,expiresAtMs:expiry,verified:true};
    return {ownerAuthorized:true,actorId:s.actorId,order:structuredClone(order),quote,epoch,sessionExpiresAtMs:opts.sessionExpiry??999999};
  };
  return {store:new OrderLocationProposalStore(db,policy,opts.enabled??true),calls,rows:()=>rows,
    advance:(n:number,e:number)=>{now=n;expiry=e;},setEpoch:(e:string)=>{epoch=e;},afterInsert:(n:number)=>{finalTime=n;}};
}
test('disabled and mini do not transact, malformed location rejected',async()=>{
  for(const f of [fixture({enabled:false}),fixture({driver:'mini'})]){
    assert.equal((await f.store.issue(scope,command)).kind,'blocked');assert.deepEqual(f.calls,[]);
  }
  const f=fixture();assert.equal((await f.store.issue(scope,{...command,location:{...location,lat:NaN}})).kind,'blocked');
  assert.deepEqual(f.calls,[]);
});
test('owner-only issuance uses exact canonical quote and does not consent or alter order',async()=>{
  const f=fixture(),r=await f.store.issue(scope,command);
  assert.equal(r.kind,'issued');if(r.kind==='blocked')throw new Error('expected issued');
  assert.deepEqual(r.proposal.nextLocation,location);assert.equal(r.proposal.newCallOut,120000);
  assert.equal(r.proposal.oldCallOut,100000);assert.equal(f.rows().length,1);
  assert.deepEqual(f.calls,['tx','lock','policy','clock','replay','current','insert','clock']);
  assert.equal(f.rows()[0].issued_by,ownerId);assert.equal(f.rows()[0].applied_ms,null);
});
test('same request returns original proposal; changed location or epoch blocks replay',async()=>{
  const f=fixture(),r=await f.store.issue(scope,command),replay=await f.store.issue(scope,command);
  assert.equal(replay.kind,'duplicate');
  if(r.kind==='blocked'||replay.kind==='blocked')throw new Error('expected receipt');
  assert.equal(replay.proposal.digest,r.proposal.digest);
  assert.equal((await f.store.issue(scope,{...command,location:{...location,lat:59.96}})).kind,'blocked');
  f.setEpoch('epoch-2');assert.equal((await f.store.issue(scope,command)).kind,'blocked');
  assert.equal(f.rows().length,1);
});
test('no new proposal before expiry; after expiry previous one is retired and cannot replay',async()=>{
  const f=fixture();await f.store.issue(scope,command);
  const next={...command,requestId:'request-02'};
  assert.equal((await f.store.issue(scope,next)).kind,'blocked');
  f.advance(1000,1500);assert.equal((await f.store.issue(scope,next)).kind,'issued');
  assert.equal(f.rows().length,2);assert.equal(f.rows()[0].retired_ms,'1000');
  f.advance(400,1000);assert.equal((await f.store.issue(scope,command)).kind,'blocked');
});
test('foreign scope, denied policy, inconsistent quote and unsupported region zone fail closed',async()=>{
  for(const f of [fixture({foreign:true}),fixture({deny:true}),fixture({badQuote:true})]){
    assert.equal((await f.store.issue(scope,command)).kind,'blocked');assert.equal(f.rows().length,0);
  }
  const f=fixture();
  assert.equal((await f.store.issue({...scope,actorId:performerId},command)).kind,'blocked');
  assert.equal((await f.store.issue(scope,{...command,location:{...location,zoneId:'gat'}})).kind,'blocked');
  assert.equal(f.rows().length,0);
});
test('expiry and rollback clock after insertion roll back issuance and retirement',async()=>{
  for(const n of [1500,999]){
    const f=fixture();await f.store.issue(scope,command);f.advance(1000,1500);f.afterInsert(n);
    await assert.rejects(f.store.issue(scope,{...command,requestId:'request-02'}),/expired_during_write/);
    assert.equal(f.rows().length,1);assert.equal(f.rows()[0].retired_ms,null);
  }
});
test('excessive quote lifetime and failed insert do not produce proposal',async()=>{
  const f=fixture();f.advance(400,400000);assert.equal((await f.store.issue(scope,command)).kind,'blocked');
  const g=fixture({failInsert:true});await assert.rejects(g.store.issue(scope,command),/insert_failed/);
  assert.equal(g.rows().length,0);
});

test('session expiry after insertion rolls back proposal',async()=>{
  const f=fixture({sessionExpiry:500});f.afterInsert(500);
  await assert.rejects(f.store.issue(scope,command),/expired_during_write/);assert.equal(f.rows().length,0);
});
