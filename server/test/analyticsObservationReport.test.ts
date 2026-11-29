import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {AnalyticsIngestion,type ObservationContext} from '../src/services/analyticsIngestion.ts';
import {AnalyticsObservationReport} from '../src/services/analyticsObservationReport.ts';

const ctx:ObservationContext={measurementAllowed:true,excludedTraffic:false,surface:'public_home',platform:'desktop_web',allowedServices:new Set(['electric','tow'])};
const ev=(serviceId:string,chainId:string,kind:string)=>({eventId:randomUUID(),serviceId,chainId,kind});
const from=new Date('2026-11-01T00:00:00Z');
const to=new Date('2026-11-02T00:00:00Z');
const period={from,to};

test('report uses persisted deduplicated observations, exclusive chain stages, and distinct sessions',async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const intake=new AnalyticsIngestion(t.db,Buffer.alloc(32,4));
    const report=new AnalyticsObservationReport(t.db);
    const sessionId=randomUUID(),chain=randomUUID();
    const batch={sessionId,events:[ev('electric',chain,'view'),ev('electric',chain,'click'),ev('electric',chain,'click'),ev('electric',chain,'search_start'),ev('electric',randomUUID(),'view'),ev('tow',chain,'call_attempt')]};
    assert.equal((await intake.record(batch,ctx)).inserted,6);
    assert.equal((await intake.record(batch,ctx)).inserted,0);
    assert.equal((await intake.record({sessionId:randomUUID(),events:[ev('electric',randomUUID(),'form_start')]},{...ctx,surface:'workspace',platform:'android'})).inserted,1);
    await t.db.query('update analytics_observations set received_at=$1',[from.toISOString()]);
    const full=await report.summarize(period);
    assert.equal(full.hasObservations,true);
    assert.equal(full.businessOutcomesMeasured,false);
    const electric=full.rows.find(r=>r.serviceId==='electric');
    assert.deepEqual(electric,{serviceId:'electric',events:6,sessions:2,chains:3,views:2,clicks:2,searches:1,cards:0,forms:1,calls:0,view_chains:1,interest_chains:0,search_chains:1,probable_request_chains:1});
    const tow=full.rows.find(r=>r.serviceId==='tow');
    assert.equal(tow?.sessions,1);
    assert.equal(tow?.probable_request_chains,1);
    const desktop=await report.summarize({...period,platform:'desktop_web',surface:'public_home'});
    assert.equal(desktop.rows[0].sessions,1);
    assert.equal(desktop.rows[0].events,5);
    assert.equal(desktop.rows[0].forms,0);
    const android=await report.summarize({...period,platform:'android'});
    assert.equal(android.rows.length,1);
    assert.equal(android.rows[0].forms,1);
    assert.ok(!JSON.stringify(full).includes(sessionId));
    assert.ok(!JSON.stringify(full).includes(chain));
    assert.ok(!('completed' in full.rows[0]));
  }finally{await t.close();}
});

test('half-open report periods, empty observations, and invalid ranges are explicit',async()=>{
  const t=await setup();
  try{
    const intake=new AnalyticsIngestion(t.db,Buffer.alloc(32,5));
    const report=new AnalyticsObservationReport(t.db);
    const empty=await report.summarize(period);
    assert.equal(empty.hasObservations,false);
    assert.deepEqual(empty.rows,[]);
    assert.equal(empty.businessOutcomesMeasured,false);
    await intake.record({sessionId:randomUUID(),events:[ev('electric',randomUUID(),'click')]},ctx);
    await t.db.query('update analytics_observations set received_at=$1',[to.toISOString()]);
    assert.equal((await report.summarize(period)).hasObservations,false);
    assert.equal((await report.summarize({from:to,to:new Date('2026-11-03T00:00:00Z')})).rows[0].clicks,1);
    await assert.rejects(report.summarize({from:to,to:from}),/Invalid observation report period/);
    await assert.rejects(report.summarize({from:new Date('2026-01-01'),to}),/Invalid observation report period/);
    await assert.rejects(report.summarize({from:new Date('invalid'),to}),/Invalid observation report period/);
  }finally{await t.close();}
});
