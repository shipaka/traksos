import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';

test('priority history preserves recommendation sequence and exact cited quality revision',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const p=await t.login('+79996673901','master');
    const staff=await t.login('+79990000001');
    const episode=(await t.db.one<{id:string}>(
      'insert into performer_quality_priority_episodes(performer_id) values ($1) returning id',[p.id]))!.id;
    const cause=(await t.db.one<{id:string}>(
      'insert into performer_quality_causes(performer_id,occurred_at) values ($1,now()) returning id',[p.id]))!.id;
    await t.db.query("insert into performer_quality_revisions(cause_id,revision,state,reason,actor_id) values ($1,1,'pending','Synthetic history fixture',$2)",[cause,staff.id]);
    await t.db.query("insert into performer_quality_revisions(cause_id,revision,previous_revision,state,severity,performer_at_fault,reason,actor_id) values ($1,2,1,'confirmed','serious',true,'Synthetic confirmation',$2)",[cause,staff.id]);
    await t.db.query("insert into performer_quality_revisions(cause_id,revision,previous_revision,state,reason,actor_id) values ($1,3,2,'reversed','Synthetic correction',$2)",[cause,staff.id]);
    const add=(revision:number,previous:number|null,kind:string,basis:string|null,digest='a'.repeat(64))=>
      t.db.query(`insert into performer_quality_priority_events(episode_id,revision,previous_revision,kind,recovery_basis,policy_version,evidence_digest,actor_id)
        values ($1,$2,$3,$4,$5,'test-only-v1',$6,$7)`,[episode,revision,previous,kind,basis,digest,staff.id]);
    await assert.rejects(add(1,null,'recovery_candidate','corrected_findings'));
    await assert.rejects(add(1,null,'demotion_candidate',null,'invalid'));
    await add(1,null,'demotion_candidate',null);
    await assert.rejects(add(2,1,'recovery_candidate',null));
    await assert.rejects(add(3,2,'recovery_candidate','corrected_findings'));
    await add(2,1,'recovery_candidate','corrected_findings');
    const cite=(event:number,version:number)=>t.db.query(
      'insert into performer_quality_priority_citations(episode_id,event_revision,cause_id,cause_revision) values ($1,$2,$3,$4)',[episode,event,cause,version]);
    await cite(1,2);
    await cite(2,3);
    await assert.rejects(cite(1,3));
    await assert.rejects(cite(2,99));
    const links=await t.db.query<{event_revision:number;cause_revision:number}>(
      'select event_revision,cause_revision from performer_quality_priority_citations where episode_id=$1 order by event_revision',[episode]);
    assert.deepEqual(links,[{event_revision:1,cause_revision:2},{event_revision:2,cause_revision:3}]);
    const rows=await t.db.query<{kind:string;recovery_basis:string|null}>(
      'select kind,recovery_basis from performer_quality_priority_events where episode_id=$1 order by revision',[episode]);
    assert.deepEqual(rows,[{kind:'demotion_candidate',recovery_basis:null},{kind:'recovery_candidate',recovery_basis:'corrected_findings'}]);
  } finally{await t.close();}
});
