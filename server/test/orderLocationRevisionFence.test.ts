import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {readLocationRevisionFence,isForwardLocationOrderRevision} from '../src/services/orderLocationRevisionFence.ts';
const orderId='00000000-0000-4000-8000-000000000001',ownerId='00000000-0000-4000-8000-000000000002',
  performerId='00000000-0000-4000-8000-000000000003';
const scope={orderId,ownerId,performerId};
function fixture(opts:{order?:unknown;owner?:unknown;performer?:unknown;profile?:unknown;foreign?:boolean;
  missingUser?:boolean;missingProfile?:boolean;wrongProfile?:boolean;reverseUsers?:boolean}={}){
  const calls:string[]=[];
  const q={
    async one(sql:string,args:unknown[]=[]){
      if(sql.includes('from orders')){
        calls.push('order');assert.match(sql,/client_id=\$2 and performer_id=\$3 for update/);
        assert.deepEqual(args,[orderId,ownerId,performerId]);
        return opts.foreign?null:{id:orderId,client_id:ownerId,performer_id:performerId,revision:opts.order??'9007199254740993'};
      }
      if(sql.includes('from performer_profiles')){
        calls.push('profile');assert.match(sql,/for update/);assert.deepEqual(args,[performerId]);
        return opts.missingProfile?null:{user_id:opts.wrongProfile?ownerId:performerId,revision:opts.profile??'13'};
      }
      throw new Error('unexpected one '+sql);
    },
    async query(sql:string,args:unknown[]){
      calls.push('users');assert.match(sql,/order by id for update/);assert.deepEqual(args,[ownerId,performerId]);
      const rows=[{id:ownerId,revision:opts.owner??'11'},{id:performerId,revision:opts.performer??'12'}];
      return opts.missingUser?rows.slice(0,1):opts.reverseUsers?rows.reverse():rows;
    }
  } as unknown as Queryable;
  return {q,calls};
}
test('locks exact order, participants and profile; keeps bigint precision',async()=>{
  const f=fixture(),r=await readLocationRevisionFence(f.q,scope);
  assert.ok(r);assert.equal(r.orderRevision,'r:9007199254740993');assert.match(r.authorityEpoch,/^a:[0-9a-f]{64}$/);
  assert.equal(r.coverage,'row_revisions_only');assert.deepEqual(f.calls,['order','users','profile']);
});
test('invalid scope and self assignment fail before any query',async()=>{
  const f=fixture();
  for(const s of [{...scope,orderId:'invalid'},{...scope,performerId:ownerId}]){
    assert.equal(await readLocationRevisionFence(f.q,s),null);
  }
  assert.deepEqual(f.calls,[]);
});
test('missing or mismatched assignment, participant or profile fails closed',async()=>{
  for(const opts of [{foreign:true},{missingUser:true},{missingProfile:true},{wrongProfile:true}]){
    assert.equal(await readLocationRevisionFence(fixture(opts).q,scope),null);
  }
});
test('rejects malformed, truncated numeric and overflowing database revisions',async()=>{
  for(const v of ['0','01','-1','1.0','1e3','9223372036854775808',123,{},'']){
    for(const field of ['order','owner','performer','profile'] as const){
      assert.equal(await readLocationRevisionFence(fixture({[field]:v}).q,scope),null);
    }
  }
});
test('owner, performer and recreated profile revisions independently invalidate authority epoch',async()=>{
  const a=await readLocationRevisionFence(fixture().q,scope);assert.ok(a);
  for(const opts of [{owner:'14'},{performer:'15'},{profile:'16'}]){
    const b=await readLocationRevisionFence(fixture(opts).q,scope);assert.ok(b);
    assert.notEqual(a.authorityEpoch,b.authorityEpoch);assert.equal(a.orderRevision,b.orderRevision);
  }
});
test('order changes invalidate revision independently of authority; row order does not change epoch',async()=>{
  const a=await readLocationRevisionFence(fixture().q,scope),b=await readLocationRevisionFence(fixture({order:'9007199254740994',reverseUsers:true}).q,scope);
  assert.ok(a&&b);assert.equal(a.authorityEpoch,b.authorityEpoch);
  assert.ok(isForwardLocationOrderRevision(a.orderRevision,b.orderRevision));
});
test('strict forward comparison rejects equality, rollback and old opaque tokens',()=>{
  assert.equal(isForwardLocationOrderRevision('r:9007199254740992','r:9007199254740993'),true);
  assert.equal(isForwardLocationOrderRevision('r:9223372036854775806','r:9223372036854775807'),true);
  for(const [a,b] of [['r:2','r:2'],['r:2','r:1'],['r1','r2'],['r:01','r:2'],['r:1','r:9223372036854775808']]){
    assert.equal(isForwardLocationOrderRevision(a,b),false);
  }
});
