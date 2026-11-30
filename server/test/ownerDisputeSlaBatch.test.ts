import test from 'node:test';
import assert from 'node:assert/strict';
import {createOwnerDisputeBatch,createPgOwnerDisputeBatch,type OwnerDisputeBatchPolicy} from '../src/services/ownerDisputeSlaBatch.ts';
import {setup} from './helpers.ts';

const id=(n:number)=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const rule={dueAfterMs:1000,remindBeforeMs:200,escalateAfterMs:500,unassignedAfterMs:100};
const config:OwnerDisputeBatchPolicy={enabled:true,recipientId:id(100),batchSize:2,sla:{version:'test',rules:{1:rule,2:rule,3:rule}}};
const observed={status:'observed' as const,created:1,existing:0};
test('disabled worker does not access any dependency; enabled batches cycle without starving later IDs',async()=>{
  let reads=0;
  const deps={
    async recipientAvailable(){reads++;return true;},
    async page(after:string|null,limit:number){return [id(1),id(2),id(3)].filter(x=>after===null||x>after).slice(0,limit);},
    async materialize(){return observed;},
  };
  assert.equal((await createOwnerDisputeBatch(deps).tick()).status,'disabled');
  assert.equal(reads,0);
  const batch=createOwnerDisputeBatch(deps,config);
  assert.deepEqual(await batch.tick(),{status:'advanced',scanned:2,created:2,existing:0,sourceClosed:0,cursor:id(2)});
  assert.equal((await batch.tick()).status,'cycle_end');
  assert.equal((await batch.tick()).cursor,id(2));
});
test('failed case does not advance cursor, revoked recipient pauses, overlapping tick is rejected',async()=>{
  let fail=true,available=true;
  const batch=createOwnerDisputeBatch({
    async recipientAvailable(){return available;},
    async page(after,limit){return [id(1),id(2),id(3)].filter(x=>after===null||x>after).slice(0,limit);},
    async materialize(_p,x){if(x===id(2)&&fail)throw Error('fixture');return observed;},
  },config);
  const running=batch.tick();
  assert.equal((await batch.tick()).status,'busy');
  const result=await running;
  assert.equal(result.status,'failed');assert.equal(result.cursor,id(1));assert.equal(result.scanned,1);
  available=false;
  assert.equal((await batch.tick()).status,'recipient_unavailable');
  fail=false;available=true;
  const rest=await batch.tick();
  assert.equal(rest.status,'cycle_end');assert.equal(rest.scanned,2);
});
test('invalid page fails closed without materializing; caller config mutation cannot redirect recipient',async()=>{
  let writes=0;
  const cfg=structuredClone(config);
  const batch=createOwnerDisputeBatch({
    async recipientAvailable(){return true;},
    async page(){return [id(2),id(1)];},
    async materialize(){writes++;return observed;},
  },cfg);
  assert.equal((await batch.tick()).status,'failed');assert.equal(writes,0);
  const safe=createOwnerDisputeBatch({
    async recipientAvailable(){return true;},
    async page(){return [id(1)];},
    async materialize(p){assert.equal(p.recipientId,id(100));assert.equal(p.sla.rules[1].dueAfterMs,1000);return observed;},
  },cfg);
  cfg.recipientId=id(200);cfg.sla.rules[1].dueAfterMs=99;
  assert.equal((await safe.tick()).status,'cycle_end');
});
test('PG batch resumes across pages and restart cannot duplicate durable notices',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const owner=await t.login('+79990000001');
    for(let i=1;i<=3;i++)await t.db.query("insert into mod_cases(id,kind,title,priority,created_at) values($1,'dispute','fixture',1,now()-interval '10 minutes')",[id(i)]);
    const cfg={...config,recipientId:owner.id};
    const batch=createPgOwnerDisputeBatch(t.db,cfg);
    assert.equal((await batch.tick()).created,4);
    assert.equal((await batch.tick()).created,2);
    const restarted=createPgOwnerDisputeBatch(t.db,cfg);
    assert.equal((await restarted.tick()).created,0);
    assert.equal((await restarted.tick()).created,0);
    const n=await t.db.one<{n:number}>("select count(*)::int as n from notifications where user_id=$1 and kind='owner_dispute_sla'",[owner.id]);
    assert.equal(n?.n,6);
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[owner.id]);
    assert.equal((await batch.tick()).status,'recipient_unavailable');
  }finally{await t.close();}
});
