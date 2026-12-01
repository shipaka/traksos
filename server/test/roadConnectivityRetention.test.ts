import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {RoadConnectivityRetention,validateRoadRetentionPolicy,type RoadRetentionAuthority} from '../src/services/roadConnectivityRetention.ts';

const day=86400000;
const policy={version:'fixture-v1',retainMs:30*day,maximumAcceptedAgeMs:day,maxRowsPerOrder:10};
const allow:RoadRetentionAuthority=async(_q,s)=>({...s,approved:true,noHold:true,irreversibleClosure:true});
test('retention rejects unbounded or insufficient policy',()=>{
  assert.equal(validateRoadRetentionPolicy(policy),true);
  assert.equal(validateRoadRetentionPolicy({...policy,retainMs:day}),false);
  assert.equal(validateRoadRetentionPolicy({...policy,maxRowsPerOrder:1001}),false);
  assert.equal(validateRoadRetentionPolicy({...policy,version:''}),false);
});
test('PG: cleanup requires exact independent approval and preserves unrelated orders',async()=>{
  const t=await setup();
  try{
    const c=await t.login('+79992220131','client');
    const order=async(status:string)=>{
      const o=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,status,completed_at)
        values($1,$1,'electric',$2,now()-interval '60 days') returning id`,[c.id,status]);
      assert.ok(o);return o.id;
    };
    const note=async(id:string,age:number)=>{
      await t.db.query(`insert into road_connectivity_notes(order_id,account_id,request_id,observation,observed_at,recorded_at)
        values($1,$2,$3,'weak',now()-$4::int*interval '1 day',now()-$4::int*interval '1 day')`,[id,c.id,randomUUID(),age]);
    };
    const old=await order('completed'),active=await order('searching'),mixed=await order('completed');
    await note(old,60);await note(old,59);await note(active,60);await note(mixed,60);await note(mixed,1);
    const count=async(id:string)=>(await t.db.one<{n:number}>('select count(*)::int as n from road_connectivity_notes where order_id=$1',[id]))?.n;
    const denied=new RoadConnectivityRetention(t.db,policy,async()=>null);
    assert.deepEqual(await denied.purgeOrder(old),{status:'retained',deleted:0});
    const wrong=new RoadConnectivityRetention(t.db,policy,async(_q,s)=>({...s,orderId:randomUUID(),approved:true,noHold:true,irreversibleClosure:true}));
    assert.deepEqual(await wrong.purgeOrder(old),{status:'retained',deleted:0});
    const service=new RoadConnectivityRetention(t.db,policy,allow);
    assert.deepEqual(await service.purgeOrder(active),{status:'retained',deleted:0});
    assert.deepEqual(await service.purgeOrder(mixed),{status:'retained',deleted:0});
    assert.equal(await count(mixed),2);
    const capped=new RoadConnectivityRetention(t.db,{...policy,maxRowsPerOrder:1},allow);
    assert.deepEqual(await capped.purgeOrder(old),{status:'retained',deleted:0});
    assert.deepEqual(await service.purgeOrder(old),{status:'purged',deleted:2});
    assert.deepEqual(await service.purgeOrder(old),{status:'retained',deleted:0});
    assert.equal(await count(old),0);assert.equal(await count(active),1);assert.equal(await count(mixed),2);
    assert.equal((await t.db.one<{status:string}>('select status from orders where id=$1',[old]))?.status,'completed');
  }finally{await t.close();}
});
test('PG: active sharing grant blocks deletion even on a terminal row',async()=>{
  const t=await setup();
  try{
    const c=await t.login('+79992220132','client'),p=await t.login('+79992220133','client');
    const o=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,status,completed_at)
      values($1,$1,'electric','completed',now()-interval '60 days') returning id`,[c.id]);
    assert.ok(o);const id=randomUUID();
    await t.db.query(`insert into road_connectivity_notes(order_id,account_id,request_id,observation,observed_at,recorded_at)
      values($1,$2,$3,'none',now()-interval '60 days',now()-interval '60 days')`,[o.id,c.id,id]);
    await t.db.query(`insert into road_connectivity_sharing(order_id,account_id,request_id,performer_id,granted_at)
      values($1,$2,$3,$4,now()-interval '60 days')`,[o.id,c.id,id,p.id]);
    let calls=0;
    const service=new RoadConnectivityRetention(t.db,policy,async(q,s)=>{calls++;return allow(q,s);});
    assert.deepEqual(await service.purgeOrder(o.id),{status:'retained',deleted:0});assert.equal(calls,0);
    await t.db.query('update road_connectivity_sharing set revoked_at=now() where order_id=$1',[o.id]);
    assert.deepEqual(await service.purgeOrder(o.id),{status:'purged',deleted:1});assert.equal(calls,1);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from road_connectivity_sharing where order_id=$1',[o.id]))?.n,0);
  }finally{await t.close();}
});
