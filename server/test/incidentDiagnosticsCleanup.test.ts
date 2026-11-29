import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Db} from '../src/db/index.ts';
import {setup} from './helpers.ts';
import {IncidentDiagnosticsCleanup} from '../src/services/incidentDiagnosticsCleanup.ts';

const at=Date.parse('2026-11-29T12:00:00Z');
test('cleanup removes only old HTTP diagnostics and records actual worker completion', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const old=randomUUID(),recent=randomUUID();
    await t.db.query(`insert into diagnostic_events(request_id,category,method,path,status,code,occurred_at)
      values($1,'http_server_error','GET','/unmatched',500,'internal',now()-interval '31 days'),
        ($2,'http_server_error','GET','/unmatched',500,'internal',now()-interval '29 days')`,[old,recent]);
    const adapter=new IncidentDiagnosticsCleanup(t.db,60000,()=>at);
    const result=await adapter.runOnce();
    assert.equal(result.outcome,'succeeded');assert.equal(result.journal,'recorded');
    const rows=await t.db.query<{request_id:string}>('select request_id from diagnostic_events where request_id=any($1::uuid[])',[ [old,recent] ]);
    assert.deepEqual(rows.map(r=>r.request_id),[recent]);
    const op=await t.db.one('select source_key,outcome,disposition from incident_operations where correlation_id=$1',[result.correlationId]);
    assert.deepEqual(op,{source_key:'diagnostics_cleanup',outcome:'succeeded',disposition:'none'});
  }finally{await t.close();}
});

test('real cleanup failure is uncertain, without automatic replay or leaked error text', {timeout:60000},async()=>{
  const t=await setup();
  try{
    let deletes=0;
    const db:Db={...t.db,query:async(sql,params)=>{
      if(sql.startsWith('delete from diagnostic_events')){deletes++;throw Error('fixture-secret');}
      return t.db.query(sql,params);
    }};
    const result=await new IncidentDiagnosticsCleanup(db,60000,()=>at).runOnce();
    assert.equal(deletes,1);assert.equal(result.outcome,'unknown');assert.equal(result.journal,'recorded');
    const op=await t.db.one('select source_key,outcome,disposition from incident_operations where correlation_id=$1',[result.correlationId]);
    assert.deepEqual(op,{source_key:'diagnostics_cleanup',outcome:'unknown',disposition:'manual_review'});
    assert.equal(JSON.stringify(result).includes('fixture-secret'),false);
  }finally{await t.close();}
});

test('journal outage does not suppress existing privacy cleanup', {timeout:60000},async()=>{
  const t=await setup();
  try{
    let deletes=0;
    const db:Db={...t.db,tx:async()=>{throw Error('fixture-journal-unavailable');},
      query:async(sql,params)=>{
        if(sql.startsWith('delete from diagnostic_events'))deletes++;
        return t.db.query(sql,params);
      }};
    const result=await new IncidentDiagnosticsCleanup(db,60000,()=>at).runOnce();
    assert.equal(deletes,1);assert.equal(result.outcome,'succeeded');assert.equal(result.journal,'unavailable');
  }finally{await t.close();}
});

test('a hung journal start cannot block cleanup or accumulate outstanding writes', {timeout:60000},async()=>{
  const t=await setup();
  let release!:()=>void;
  const gate=new Promise<void>(r=>{release=r;});
  let writes=0,deletes=0;
  try{
    const db:Db={...t.db,tx:async fn=>{writes++;await gate;throw Error('fixture unavailable');},
      query:async(sql,params)=>{
        if(sql.startsWith('delete from diagnostic_events'))deletes++;
        return t.db.query(sql,params);
      }};
    const adapter=new IncidentDiagnosticsCleanup(db,60000,()=>at,10);
    const first=await adapter.runOnce();
    assert.equal(first.outcome,'succeeded');assert.equal(first.journalWrite,'timeout');
    const second=await adapter.runOnce();
    assert.equal(second.outcome,'succeeded');assert.equal(second.journalWrite,'saturated');
    assert.equal(writes,1);assert.equal(deletes,2);
  }finally{release();await t.close();}
});

test('a hung observation is reported as unknown journal persistence, not cleanup failure', {timeout:60000},async()=>{
  const t=await setup();
  let release!:()=>void;
  const gate=new Promise<void>(r=>{release=r;});
  let writes=0;
  try{
    const db:Db={...t.db,tx:async fn=>{
      if(++writes===2){await gate;throw Error('fixture unavailable');}
      return t.db.tx(fn);
    }};
    const result=await new IncidentDiagnosticsCleanup(db,60000,()=>at,1000).runOnce();
    assert.equal(result.outcome,'succeeded');assert.equal(result.journal,'unavailable');
    assert.equal(result.journalWrite,'timeout');
    assert.equal((await t.db.one<{outcome:string}>('select outcome from incident_operations where correlation_id=$1',[result.correlationId]))?.outcome,'pending');
  }finally{release();await t.close();}
});

test('concurrent cleanup callers share one actual deletion', {timeout:60000},async()=>{
  const t=await setup();
  let deletes=0,release!:()=>void;
  const gate=new Promise<void>(r=>{release=r;});
  try{
    const db:Db={...t.db,query:async(sql,params)=>{
      if(sql.startsWith('delete from diagnostic_events')){deletes++;await gate;}
      return t.db.query(sql,params);
    }};
    const adapter=new IncidentDiagnosticsCleanup(db,60000,()=>at,1000);
    const first=adapter.runOnce(),second=adapter.runOnce();
    release();
    const [a,b]=await Promise.all([first,second]);
    assert.deepEqual(a,b);assert.equal(deletes,1);
    assert.equal(a.outcome,'succeeded');
  }finally{release();await t.close();}
});
