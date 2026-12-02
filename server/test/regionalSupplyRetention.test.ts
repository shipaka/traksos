import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db} from '../src/db/index.ts';
import {pruneRegionalSupplyHistory} from '../src/services/regionalSupplyRetention.ts';
import {setup} from './helpers.ts';

const options={enabled:true,environment:'production' as const,retentionDays:31,batchSize:2};

test('regional retention requires explicit production PG enable and bounded policy without touching DB otherwise',async()=>{
  const db={driver:'pg',tx:async()=>{throw Error('unexpected transaction')}} as unknown as Db;
  for(const patch of [{enabled:false},{environment:'sandbox' as const},{environment:'unknown' as const}]){
    assert.deepEqual(await pruneRegionalSupplyHistory(db,{...options,...patch}),{status:'disabled',removed:null});
  }
  const mini={driver:'mini',tx:async()=>{throw Error('unexpected transaction')}} as unknown as Db;
  assert.deepEqual(await pruneRegionalSupplyHistory(mini,options),{status:'disabled',removed:null});
  for(const patch of [{retentionDays:30},{retentionDays:3651},{retentionDays:31.5},
    {batchSize:0},{batchSize:1001},{batchSize:NaN}]){
    assert.deepEqual(await pruneRegionalSupplyHistory(db,{...options,...patch}),{status:'invalid_configuration',removed:null});
  }
});

test('retention deletes bounded old slots, preserves recent slots and skips held locks',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const h='a'.repeat(64),other='b'.repeat(64);
    const now=await t.db.one<{at:Date}>('select statement_timestamp() as at');
    assert.ok(now);
    const hour=3600000,day=24*hour,base=Math.floor(+new Date(now.at)/hour)*hour;
    const slots=[{hash:h,at:base-50*day},{hash:other,at:base-45*day},
      {hash:h,at:base-40*day},{hash:h,at:base-29*day},{hash:other,at:base-hour}];
    for(const s of slots)await t.db.query(`insert into regional_point_supply_history
      (scope_hash,bucket_start,cadence_seconds,observed_at,coverage,nearby_count,unknown_position_count,outside_radius_count)
      values($1,$2,3600,$2,'partial',0,0,0)`,[s.hash,new Date(s.at)]);
    await t.db.tx(async q=>{
      await q.query("select pg_advisory_xact_lock(hashtextextended('regional-supply-retention-v1',0))");
      assert.deepEqual(await pruneRegionalSupplyHistory(t.db,options),{status:'busy',removed:null});
    });
    await t.db.tx(async q=>{
      await q.query('select 1 from regional_point_supply_history where scope_hash=$1 and bucket_start=$2 for update',[h,new Date(slots[0]!.at)]);
      assert.deepEqual(await pruneRegionalSupplyHistory(t.db,options),{status:'completed',removed:2});
      const held=await q.one('select 1 from regional_point_supply_history where scope_hash=$1 and bucket_start=$2',[h,new Date(slots[0]!.at)]);
      assert.ok(held);
    });
    assert.deepEqual(await pruneRegionalSupplyHistory(t.db,options),{status:'completed',removed:1});
    assert.deepEqual(await pruneRegionalSupplyHistory(t.db,options),{status:'completed',removed:0});
    const remaining=await t.db.query<{scope_hash:string;bucket_start:Date}>('select scope_hash,bucket_start from regional_point_supply_history where scope_hash=any($1::text[]) order by bucket_start',[[h,other]]);
    assert.deepEqual(remaining.map(r=>({hash:r.scope_hash,at:+new Date(r.bucket_start)})),slots.slice(3));
  }finally{await t.close();}
});
