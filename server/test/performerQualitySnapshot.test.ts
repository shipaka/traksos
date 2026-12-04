import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {PerformerQualityReview} from '../src/services/performerQualityReview.ts';
import {readPerformerQualitySnapshot} from '../src/services/performerQualitySnapshot.ts';

test('quality snapshot distinguishes current and stale findings, never claims full coverage',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const client=await t.login('+79996674101'), p=await t.login('+79996674102','master');
    const other=await t.login('+79996674103','master'),admin=await t.login('+79990000001');
    const a:AuthUser={id:admin.id,roles:['admin'],status:'active',phone:'',name:null,owner_id:null};
    const id=ok(await t.api('POST','/api/orders',{service:'consult'},client.token)).order.id;
    await t.db.query("update orders set performer_id=$2,status='completed',completed_at=now()-interval '1 minute' where id=$1",[id,p.id]);
    const d=(await t.db.one<{id:string}>(
      "insert into mod_cases(kind,title,opened_by,target_id,order_id,status,decision,decided_at,decided_by) values ('dispute','fixture',$1,$2,$3,'resolved','client',now(),$4) returning id",
      [client.id,p.id,id,admin.id]))!.id;
    const cause=(await t.db.one<{id:string}>(
      'insert into performer_quality_causes(performer_id,root_order_id,occurred_at) values ($1,$2,now()) returning id',[p.id,id]))!.id;
    await t.db.query('insert into performer_quality_source_links(cause_id,dispute_id) values ($1,$2)',[cause,d]);
    await t.db.query("insert into performer_quality_revisions(cause_id,revision,state,reason,actor_id) values ($1,1,'pending','Synthetic initial fixture',$2)",[cause,admin.id]);
    const review=new PerformerQualityReview(t.db);
    await review.append(a,cause,{expectedRevision:1,state:'confirmed',severity:'serious',performerAtFault:true,reason:'Synthetic confirmation fixture'});
    const end=(await t.db.one<{at:Date}>('select now() as at'))!.at.getTime();
    const range={fromMs:end-86400000,throughMs:end};
    const first=await readPerformerQualitySnapshot(t.db,p.id,range);
    assert.equal(first.completedOrdersObserved,'1');
    assert.equal(first.causes[0].freshness,'current');
    assert.equal(first.completeEvidence,false);
    assert.equal(first.rankingAvailable,false);
    assert.deepEqual((await readPerformerQualitySnapshot(t.db,other.id,range)).causes,[]);
    await t.db.query("update mod_cases set decision_note='Changed after review' where id=$1",[d]);
    assert.equal((await readPerformerQualitySnapshot(t.db,p.id,range)).causes[0].freshness,'stale');
    await t.db.query('insert into performer_quality_causes(performer_id,occurred_at) values ($1,now())',[p.id]);
    const bounded=await readPerformerQualitySnapshot(t.db,p.id,{...range,limit:1});
    assert.equal(bounded.truncated,true);
    assert.equal(bounded.completeEvidence,false);
    await assert.rejects(readPerformerQualitySnapshot(t.db,p.id,{...range,limit:51}),{status:400});
  }finally{await t.close();}
});
