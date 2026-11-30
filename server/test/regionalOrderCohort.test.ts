import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRegionalOrderCohort, type RegionalOrderScope } from '../src/services/regionalOrderCohort.ts';
import { setup } from './helpers.ts';
import type { Queryable } from '../src/db/index.ts';

const scope:RegionalOrderScope={region:'spb',zone:'spb',service:'electric',night:false,
  from:new Date('2026-12-01T00:00:00Z'),until:new Date('2026-12-08T00:00:00Z')};

test('cohort uses current terminal evidence and separates scoped orders without leaking identities', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996663591');
    const preview=await t.login('+79996663592');
    await t.db.query("update users set admin_preview_until=now()+interval '1 day' where id=$1",[preview.id]);
    const add=async(status:string, overrides:{service?:string;region?:string|null;zone?:string;night?:boolean;created?:Date;actor?:string}={})=>{
      const row=await t.db.one<{id:string}>(`insert into orders(client_id,created_by,service,status,location_region,zone_id,night,created_at,dispatch_started_at)
        values($1,$2,$3,$4,$5,$6,$7,$8,case when $4='awaiting_owner' then null else $8::timestamptz end) returning id`,
        [a.id,overrides.actor??a.id,overrides.service??'electric',status,overrides.region===undefined?'spb':overrides.region,
         overrides.zone??'spb',overrides.night??false,overrides.created??scope.from]);
      return row!.id;
    };
    const event=(id:string,type:string,reason?:string)=>t.db.query(
      'insert into order_events(order_id,type,data) values($1,$2,$3)',[id,type,reason?{absenceReason:reason}:{}]);
    const missing=await add('no_performer');
    await event(missing,'no_performer','not_connected');
    const retry=await add('no_performer');
    await event(retry,'no_performer','not_connected');await event(retry,'retry');
    await event(retry,'no_performer','no_response');
    const stale=await add('no_performer');
    await event(stale,'no_performer','not_connected');await event(stale,'retry');
    const unavailable=await add('no_performer');
    await event(unavailable,'no_performer','temporarily_unavailable');
    const recovered=await add('completed');await event(recovered,'no_performer','not_connected');
    await add('awaiting_owner');await add('cancelled');
    await add('no_performer',{night:true});
    await add('no_performer',{region:'lo',zone:'gat'});
    await add('no_performer',{region:null});
    await add('no_performer',{service:'tow'});
    await add('no_performer',{created:scope.until});
    await add('no_performer',{actor:preview.id});
    const r=await readRegionalOrderCohort(t.db,scope,'production');
    assert.equal(r.coverage,'partial');
    assert.deepEqual(r.counts,{total:7,dispatched:6,awaitingOwner:1,cancelled:1,completed:1,other:0,
      absence:{not_connected:1,temporarily_unavailable:1,no_response:1,offers_withdrawn:0,unknown:1}});
    assert.ok(!JSON.stringify(r).includes(a.id));
    assert.equal((await readRegionalOrderCohort(t.db,scope,'sandbox')).counts,null);
  }finally{await t.close();}
});
test('invalid scopes and nonproduction never query; overflow does not publish misleading truncated counts',async()=>{
  let calls=0;
  const db={query:async()=>{calls++;return [{status:'no_performer',reason:'not_connected',n:5001,dispatched:5001}]},one:async()=>null} as unknown as Queryable;
  await assert.rejects(readRegionalOrderCohort(db,{...scope,zone:'gat'},'production'));
  assert.equal((await readRegionalOrderCohort(db,scope,'unknown')).counts,null);
  assert.equal(calls,0);
  const r=await readRegionalOrderCohort(db,scope,'production');
  assert.equal(r.reason,'cohort_limit');assert.equal(r.counts,null);assert.equal(calls,1);
});
