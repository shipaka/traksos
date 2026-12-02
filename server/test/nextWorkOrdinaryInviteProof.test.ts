import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {NextWorkOrdinaryInviteProof,validOrdinaryInviteProofPolicy} from '../src/services/nextWorkOrdinaryInviteProof.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={performerId:id(1),completedOrderId:id(2),sessionHash:'ab'.repeat(32)};
const row={performer_id:id(1),completed_id:id(2),dispatch_id:id(3),order_id:id(4),
  location_ms:'900',observed_ms:'1000',session_ms:'5000',completed_ms:'800',ring_ms:'2000',sent_ms:'950',
  lat:59.94,lng:30.3,target_lat:59.93,target_lng:30.32,closure:'none',service:'electric',region:'spb',zone:'spb'};
function fixture(rows:unknown[],permit=true,policy={enabled:true,maxLocationAgeMs:500}){
  let checked=0;const calls:{sql:string;params?:unknown[]}[]=[];
  const q:Queryable={async query<T>():Promise<T[]>{throw Error('unexpected write');},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{calls.push({sql,params});return (rows.shift()??null) as T|null;}};
  const svc=new NextWorkOrdinaryInviteProof({async permits(tx,s,d,o){
    assert.equal(tx,q);assert.deepEqual(s,scope);assert.equal(d,id(3));assert.equal(o,id(4));checked++;return permit;
  }},policy);
  return {q,svc,calls,checked:()=>checked,run:()=>svc.permits(q,scope,id(3),id(4))};
}
test('exact fresh ordinary invite and independent policy required',async()=>{
  const f=fixture([row,{...row,observed_ms:'1001'}]);assert.equal(await f.run(),true);
  assert.equal(f.checked(),1);assert.deepEqual(f.calls[0]?.params,[id(1),id(2),id(3),id(4),scope.sessionHash,500,null,null]);
  assert.match(f.calls[0]!.sql,/p.location_at/);
  assert.match(f.calls[0]!.sql,/o.continuation_of is null/);
  assert.match(f.calls[0]!.sql,/o.consult_of is null/);
  assert.match(f.calls[0]!.sql,/child.case_root_id=o.id/);
  assert.match(f.calls[0]!.sql,/uc.status='accepted'/);
  assert.match(f.calls[0]!.sql,/performer_time_reservations/);
});
test('independent denial never becomes eligibility',async()=>{
  const f=fixture([row],false);assert.equal(await f.run(),false);assert.equal(f.calls.length,1);
});
test('stale future unknown and zero coordinates fail closed',async()=>{
  for(const r of [{...row,location_ms:'500'},{...row,location_ms:'1001'},{...row,location_ms:null},
    {...row,lat:0,lng:0},{...row,target_lat:91},{...row,observed_ms:'x'}]){
    const f=fixture([r]);assert.equal(await f.run(),false);assert.equal(f.checked(),0);
  }
});
test('wrong scope, unsupported service and unknown closure denied',async()=>{
  for(const r of [{...row,performer_id:id(9)},{...row,order_id:id(9)},{...row,completed_id:id(9)},
    {...row,dispatch_id:id(9)},{...row,closure:'disputed'},{...row,service:'consult'},{...row,region:'other'}]){
    const f=fixture([r]);assert.equal(await f.run(),false);assert.equal(f.checked(),0);
  }
});
test('accepted unilateral completion can pass ordinary gate',async()=>{
  const r={...row,closure:'accepted'};assert.equal(await fixture([r,r]).run(),true);
});
test('expiry and evidence changes during policy check deny, never substitute another invite',async()=>{
  for(const after of [null,{...row,location_ms:'901'},{...row,ring_ms:'2001'},{...row,observed_ms:'1400'},
    {...row,observed_ms:'999'},{...row,target_lat:59.92},{...row,session_ms:'5001'}]){
    assert.equal(await fixture([row,after]).run(),false);
  }
});
test('session and ring expiry at boundary fail closed',async()=>{
  for(const r of [{...row,session_ms:'1000'},{...row,ring_ms:'1000'},{...row,sent_ms:'1001'}])
    assert.equal(await fixture([r]).run(),false);
});
test('explicit bounded rollout policy, malformed scope no reads',async()=>{
  for(const p of [undefined,{enabled:false,maxLocationAgeMs:500},{enabled:true,maxLocationAgeMs:0},{enabled:true,maxLocationAgeMs:300001}])
    assert.equal(validOrdinaryInviteProofPolicy(p),false);
  const f=fixture([row]);assert.equal(await f.svc.permits(f.q,{...scope,sessionHash:'bad'},id(3),id(4)),false);
  assert.equal(f.calls.length,0);
});
