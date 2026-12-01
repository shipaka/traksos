import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {readLockedLocationBaseline} from '../src/services/orderLocationLockedEvidence.ts';

const orderId='00000000-0000-4000-8000-000000000001',ownerId='00000000-0000-4000-8000-000000000002',
  performerId='00000000-0000-4000-8000-000000000003',sessionHash='a'.repeat(64);
const scope={orderId,actorId:ownerId,sessionHash};
function fixture(opts:{foreign?:boolean;status?:string;linked?:boolean;preview?:boolean;deleted?:boolean;
  blocked?:boolean;role?:string;profile?:string;sessionMismatch?:boolean;clock?:string[];
  financialState?:string;overflow?:boolean;payload?:string;driverCreated?:boolean}={}){
  const calls:string[]=[];let ci=0;
  const person=(id:string,roles:string[])=>({id,roles,status:'active',owner_id:null,admin_preview_until:null,
    delete_requested_at:null,deleted_at:null});
  const q={
    async one(sql:string,args:unknown[]=[]){
      if(sql.startsWith('select id,client_id')){
        calls.push('order');return opts.foreign?null:{id:orderId,client_id:ownerId,created_by:opts.driverCreated?performerId:ownerId,
          performer_id:performerId,service:'electric',status:opts.status??'en_route',location_region:'spb',zone_id:'spb',
          lat:59.9,lng:30.3,call_out_amount:100000,case_root_id:null,continuation_of:null,consult_of:null,
          parallel_consent:null,estimate:{callOut:100000},bill:null,payment_method:'online',client_fee_pct:'5.00',
          discount_amount:0,work_amount:null};
      }
      if(sql.startsWith('select id from orders')){calls.push('linked');return opts.linked?{id:orderId}:null;}
      if(sql.startsWith('select user_id,kind')){calls.push('profile');return {user_id:performerId,kind:'master',verification:opts.profile??'approved'};}
      if(sql.includes('from sessions')){calls.push('session');return {user_id:args[1],token_hash:opts.sessionMismatch?'b'.repeat(64):sessionHash,expires_ms:'1000'};}
      if(sql.includes('clock_timestamp()')){calls.push('clock');return {ms:opts.clock?.[ci++]??'400'};}
      throw new Error('unexpected one '+sql);
    },
    async query(sql:string){
      if(sql.includes('from users')){calls.push('users');assert.match(sql,/order by id for update/);
        return [{...person(ownerId,['client']),admin_preview_until:opts.preview?'preview':null,
          delete_requested_at:opts.deleted?'pending':null,status:opts.blocked?'blocked':'active'},
          person(performerId,[opts.role??'master'])];
      }
      const m=/from ([a-z_]+) t where/.exec(sql);if(!m)throw new Error('unexpected query '+sql);
      calls.push(m[1]);assert.match(sql,/limit 129 for update of t/);
      if(m[1]==='payments'){
        if(opts.overflow)return Array.from({length:129},(_,i)=>({identity:String(i),payload:'{}',state:'held'}));
        return [{identity:'payment-1',payload:opts.payload??'{"amount":100000}',state:opts.financialState??'held'}];
      }
      return [];
    }
  } as unknown as Queryable;
  return {q,calls};
}
test('real session and both participants must be read before financial baseline',async()=>{
  const f=fixture(),r=await readLockedLocationBaseline(f.q,scope);
  assert.ok(r);assert.equal(r.authority.role,'owner');assert.equal(r.authority.sessionExpiresAtMs,1000);
  assert.match(r.baselineDigest,/^[a-f0-9]{64}$/);assert.equal(r.coverage,'partial');
  assert.equal(r.financialChangeVerified,false);
  assert.deepEqual(f.calls,['order','linked','users','profile','session','clock','payments','ledger_entries','payouts',
    'bonus_entries','payment_create_intents','payment_capture_intents','payment_cancel_intents','payment_refund_requests',
    'tochka_invoice_documents','clock']);
  assert.ok(!JSON.stringify(r).includes(sessionHash));
});
test('performer authority derives from locked assignment and exact session',async()=>{
  const f=fixture(),r=await readLockedLocationBaseline(f.q,{...scope,actorId:performerId});
  assert.equal(r?.authority.role,'performer');assert.equal(r?.authority.actorId,performerId);
});
test('foreign, arrived, linked or driver-created order does not reach financial reads',async()=>{
  for(const opts of [{foreign:true},{status:'arrived'},{linked:true},{driverCreated:true}]){
    const f=fixture(opts);assert.equal(await readLockedLocationBaseline(f.q,scope),null);
    assert.ok(!f.calls.includes('payments'));
  }
});
test('preview, deletion, blocked account, wrong role or profile are refused',async()=>{
  for(const opts of [{preview:true},{deleted:true},{blocked:true},{role:'service'},{profile:'pending'}]){
    const f=fixture(opts);assert.equal(await readLockedLocationBaseline(f.q,scope),null);
    assert.ok(!f.calls.includes('payments'));
  }
});
test('invalid hash or mismatched/expired session cannot yield evidence',async()=>{
  const f=fixture();assert.equal(await readLockedLocationBaseline(f.q,{...scope,sessionHash:'bad'}),null);
  assert.deepEqual(f.calls,[]);
  for(const opts of [{sessionMismatch:true},{clock:['1000']},{clock:['invalid']}]){
    const g=fixture(opts);assert.equal(await readLockedLocationBaseline(g.q,scope),null);
    assert.ok(!g.calls.includes('payments'));
  }
});
test('financial in-flight or oversized history blocks even partial evidence',async()=>{
  for(const opts of [{financialState:'pending'},{financialState:'created'},{overflow:true}]){
    const f=fixture(opts);assert.equal(await readLockedLocationBaseline(f.q,scope),null);
  }
});
test('financial snapshot changes digest; session expiry or backwards DB clock during reads blocks',async()=>{
  const a=await readLockedLocationBaseline(fixture().q,scope),b=await readLockedLocationBaseline(fixture({payload:'{"amount":999}'}).q,scope);
  assert.ok(a&&b);assert.notEqual(a.baselineDigest,b.baselineDigest);
  for(const clock of [['400','1000'],['400','399']]){
    assert.equal(await readLockedLocationBaseline(fixture({clock}).q,scope),null);
  }
});
