import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setup } from './helpers.ts';
import { prepareTechnicalMonitoringRuntime, type TechnicalRuntimePolicy } from '../src/services/technicalMonitoringRuntime.ts';
import type { TechnicalMetric } from '../src/services/technicalMetricStore.ts';

const gate={enabled:true,production:true,sandbox:false,singleWriterConfirmed:true};
function policy():TechnicalRuntimePolicy{
  const metrics:TechnicalMetric[]=['process_rss_bytes','process_heap_used_bytes','process_cpu_one_core_percent',
    'filesystem_available_bytes','postgres_roundtrip_ms'];
  return {filesystemPath:process.cwd(),probeTimeoutMs:2000,sampleIntervalMs:60000,
    telemetry:{maxEntries:10,maxCpuIntervalMs:120000,policies:Object.fromEntries(metrics.map(metric=>[metric,{
      seriesId:randomUUID(),
      risk:{direction:'high',warning:100,critical:200,warningForMs:1000,criticalForMs:1000,maxAgeMs:120000,maxGapMs:120000},
      alert:{recoveryForMs:2000,recoveryMaxGapMs:120000,reminderEveryMs:60000}
    }])) as TechnicalRuntimePolicy['telemetry']['policies']},
    http:{bucketMs:1000,windowBuckets:2,minResponses:1,durationBoundsMs:[10,100,1000]},
    ingest:{intervalMs:1000,reportingTimeoutMs:1000},
    providers:{bucketMs:1000,windowBuckets:2,minCalls:1,durationBoundsMs:[10,100,1000]},
    activeProviderOperations:[],maxAlertAgeMs:120000,alertLimit:10};
}
test('runtime is absent unless all explicit gates pass and prepared runtime performs no writes',async()=>{
  const t=await setup();
  try{
    for(const patch of [{enabled:false},{production:false},{sandbox:true},{singleWriterConfirmed:false}])
      assert.equal(prepareTechnicalMonitoringRuntime(t.db,{...gate,...patch}),null);
    assert.throws(()=>prepareTechnicalMonitoringRuntime(t.db,gate),RangeError);
    assert.throws(()=>prepareTechnicalMonitoringRuntime(t.db,gate,{...policy(),filesystemPath:'relative'}),RangeError);
    const runtime=prepareTechnicalMonitoringRuntime(t.db,gate,policy())!;
    assert.equal(runtime.status().lifecycle,'prepared');
    assert.equal(runtime.status().history.running,false);
    assert.equal((await t.db.query('select metric from technical_metric_history')).length,0);
    assert.equal(runtime.appDeps.technicalOverview?.http,runtime.appDeps.technicalHttpMetrics);
    assert.equal(runtime.appDeps.technicalOverview?.providers,runtime.appDeps.technicalProviderObserver);
    await runtime.stop();
    assert.equal(runtime.start(),false);
    assert.equal(runtime.status().lifecycle,'stopped');
  }finally{await t.close();}
});
test('explicit start samples real local runtime and drains the active cycle before shutdown', {timeout:30000},async()=>{
  const t=await setup();
  const runtime=prepareTechnicalMonitoringRuntime(t.db,gate,policy())!;
  try{
    assert.equal(runtime.start(),true);assert.equal(runtime.start(),false);
    const deadline=Date.now()+10000;
    while(runtime.status().lastCycle===null&&Date.now()<deadline)
      await new Promise(r=>setTimeout(r,25));
    assert.equal(runtime.status().lastCycle,'complete');
    const rows=await t.db.query<{metric:string;status:string}>('select metric,status from technical_metric_history');
    assert.equal(rows.length,5);
    assert.equal(rows.find(r=>r.metric==='process_cpu_one_core_percent')?.status,'baseline_required');
    assert.equal(rows.find(r=>r.metric==='postgres_roundtrip_ms')?.status,'observed');
    const stop=runtime.stop();assert.equal(runtime.stop(),stop);await stop;
    assert.equal(runtime.status().lifecycle,'stopped');
    assert.equal(runtime.status().cycleInFlight,false);
    assert.equal(runtime.status().history.running,false);
    assert.equal(runtime.start(),false);
  }finally{await runtime.stop();await t.close();}
});
