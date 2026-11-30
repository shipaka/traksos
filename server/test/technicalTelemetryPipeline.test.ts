import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setup } from './helpers.ts';
import { TechnicalTelemetryPipeline, type TelemetryPipelineOptions } from '../src/services/technicalTelemetryPipeline.ts';
import { TechnicalMetricStore, type TechnicalMetric } from '../src/services/technicalMetricStore.ts';
import { TechnicalAlertStore } from '../src/services/technicalAlertStore.ts';
import { BoundedInfrastructureProbe, readFilesystemAvailableBytes, readPostgresRoundtripMs } from '../src/services/technicalInfrastructureProbes.ts';

const metricNames:TechnicalMetric[]=['process_rss_bytes','process_heap_used_bytes','process_cpu_one_core_percent',
  'filesystem_available_bytes','postgres_roundtrip_ms'];
function options():TelemetryPipelineOptions {
  return {runId:randomUUID(),maxEntries:10,maxCpuIntervalMs:5000,
    policies:Object.fromEntries(metricNames.map(metric=>[metric,{seriesId:randomUUID(),
      risk:{direction:'high',warning:50,critical:100,warningForMs:1000,criticalForMs:1000,maxAgeMs:2000,maxGapMs:1500},
      alert:{recoveryForMs:2000,recoveryMaxGapMs:1500,reminderEveryMs:10000}
    }])) as TelemetryPipelineOptions['policies']};
}
test('real process, filesystem and PostgreSQL readings are persisted before evaluating alerts',async()=>{
  const t=await setup();
  try{
    const o=options(),history=new TechnicalMetricStore(t.db),alerts=new TechnicalAlertStore(t.db);
    const disk=new BoundedInfrastructureProbe('filesystem_available_bytes',1000,()=>readFilesystemAvailableBytes(process.cwd()));
    const pg=new BoundedInfrastructureProbe('postgres_roundtrip_ms',1000,()=>readPostgresRoundtripMs(t.db));
    const pipeline=new TechnicalTelemetryPipeline(history,alerts,disk,pg,o);
    const result=await pipeline.runOnce();
    assert.equal(result.state,'complete');
    assert.equal(result.metrics.length,5);
    for(const metric of metricNames){
      const rows=await history.recent(o.runId,metric,10);
      assert.equal(rows.readings.length,1);
      assert.equal(rows.readings[0]?.status,metric==='process_cpu_one_core_percent'?'baseline_required':'observed');
      assert.equal(typeof rows.readings[0]?.value,metric==='process_cpu_one_core_percent'?'object':'number');
    }
    assert.equal((await t.db.query('SELECT series_id FROM technical_alert_state')).length,5);
  }finally{await t.close();}
});
test('failed history write breaks continuity and cannot create a risk from unconfirmed readings',async()=>{
  const t=await setup();
  try{
    const o=options(),history=new TechnicalMetricStore(t.db),alerts=new TechnicalAlertStore(t.db);
    let now=1000,fail=false;
    const writer={record:async(s:Parameters<TechnicalMetricStore['record']>[0])=>{
      if(fail&&s.metric==='process_rss_bytes')throw new Error('private storage failure');
      return history.record(s);
    }};
    const disk=new BoundedInfrastructureProbe('filesystem_available_bytes',100,async()=>10,()=>now);
    const pg=new BoundedInfrastructureProbe('postgres_roundtrip_ms',100,async()=>10,()=>now);
    const pipeline=new TechnicalTelemetryPipeline(writer,alerts,disk,pg,o,
      ()=>({atMs:now,monotonicMs:now,rssBytes:150,heapUsedBytes:10,cpuMicros:now*100}),()=>now);
    const rss=(r:Awaited<ReturnType<typeof pipeline.runOnce>>)=>r.metrics.find(m=>m.metric==='process_rss_bytes');
    assert.equal(rss(await pipeline.runOnce())?.assessment?.level,'pending');
    fail=true;now=2000;
    assert.equal(rss(await pipeline.runOnce())?.status,'history_unavailable');
    fail=false;now=3000;
    assert.equal(rss(await pipeline.runOnce())?.assessment?.level,'pending');
    now=4000;
    assert.equal(rss(await pipeline.runOnce())?.assessment?.level,'critical');
    assert.deepEqual((await history.recent(o.runId,'process_rss_bytes',10)).readings.map(r=>r.observedAtMs),[1000,3000,4000]);
    const intents=(await alerts.listIntents(100)).intents.filter(n=>n.seriesId===o.policies.process_rss_bytes.seriesId);
    assert.equal(intents.filter(n=>n.kind==='opened').length,1);
  }finally{await t.close();}
});
test('single-flight cycle and source identity check prevent overlapping or mislabeled observations',async()=>{
  const o=options();
  let release!:(v:number)=>void;
  const pending=new Promise<number>(r=>{release=r;});
  const disk=new BoundedInfrastructureProbe('postgres_roundtrip_ms',1000,()=>pending,()=>1000);
  const pg=new BoundedInfrastructureProbe('postgres_roundtrip_ms',1000,async()=>10,()=>1000);
  let writes=0;
  const history={async record(){writes++;return 'inserted' as const;}};
  const alerts={async evaluate(){throw new Error('should not evaluate');}};
  const pipeline=new TechnicalTelemetryPipeline(history,alerts,disk,pg,o,
    ()=>({atMs:1000,monotonicMs:1000,rssBytes:1,heapUsedBytes:1,cpuMicros:1}),()=>1000);
  const first=pipeline.runOnce();
  assert.equal((await pipeline.runOnce()).state,'busy');
  release(10);
  assert.equal((await first).state,'source_failed');
  assert.equal(writes,0);
});
