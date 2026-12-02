import assert from 'node:assert/strict';
import test from 'node:test';
import {summarizeManualInterventions as summarize,type InterventionSnapshot,type InterventionObservation} from '../src/domain/manualInterventionMetrics.ts';

const first={source:'orders',operationId:'1',kind:'order',startedAtMs:100} as const;
const second={source:'payments',operationId:'1',kind:'payment',startedAtMs:110} as const;
const e:InterventionObservation={source:'orders',operationId:'1',eventId:'a',occurredAtMs:120,reason:'technical_failure',result:'unresolved',measuredMinutes:5};
const sample:InterventionSnapshot={fromMs:100,toMs:200,operationCoverage:'complete',eventCoverage:'complete',
  operations:[first,second],interventions:[e]};

test('unique operation cohort and distinct repeated interventions',()=>{
  const report=summarize({...sample,operations:[first,first,second],interventions:[e,e,{...e,eventId:'b',reason:'manual_review',result:'resolved',measuredMinutes:null}]});
  assert.equal(report.coverage,'complete');
  assert.equal(report.observedOperations,2);
  assert.equal(report.observedIntervenedOperations,1);
  assert.equal(report.observedInterventions,2);
  assert.equal(report.observedRepeatedOperations,1);
  assert.equal(report.interventionRateBps,5000);
  assert.equal(report.measuredTotalMinutes,5);
  assert.equal(report.unknownDurationEvents,1);
  assert.deepEqual(report.byKind?.order,{operations:1,intervened:1,events:2});
  assert.deepEqual(report.byKind?.payment,{operations:1,intervened:0,events:0});
  assert.equal(report.byReason?.manual_review,1);
  assert.equal(report.byResult?.resolved,1);
});

test('same IDs in different source namespaces do not collapse operations',()=>{
  const r=summarize({...sample,interventions:[e,{...e,source:'payments'}]});
  assert.equal(r.observedIntervenedOperations,2);
  assert.equal(r.observedRepeatedOperations,0);
  assert.equal(r.interventionRateBps,10000);
});

test('incomplete or unavailable input does not imply a true rate or zero',()=>{
  const partial=summarize({...sample,eventCoverage:'partial'});
  assert.equal(partial.coverage,'partial');
  assert.equal(partial.observedInterventions,1);
  assert.equal(partial.interventionRateBps,null);
  const unavailable=summarize({...sample,eventCoverage:'unavailable',interventions:[]});
  assert.equal(unavailable.coverage,'unavailable');
  assert.equal(unavailable.observedInterventions,null);
  assert.equal(unavailable.measuredTotalMinutes,null);
  const empty=summarize({...sample,operations:[],interventions:[]});
  assert.equal(empty.interventionRateBps,null);
  assert.equal(empty.observedOperations,0);
  assert.equal(empty.measuredTotalMinutes,0);
});

test('unknown durations are not silently replaced by zero or elapsed time',()=>{
  const r=summarize({...sample,interventions:[{...e,measuredMinutes:null}]});
  assert.equal(r.measuredTotalMinutes,null);
  assert.equal(r.unknownDurationEvents,1);
  assert.equal(summarize({...sample,interventions:[{...e,measuredMinutes:0}]}).measuredTotalMinutes,0);
});

test('orphan events invalidate complete cohort but are excluded from partial cohort',()=>{
  const orphan={...e,eventId:'orphan-event',operationId:'foreign'};
  assert.equal(summarize({...sample,interventions:[orphan]}).coverage,'invalid');
  const r=summarize({...sample,operationCoverage:'partial',interventions:[e,orphan]});
  assert.equal(r.coverage,'partial');
  assert.equal(r.observedInterventions,1);
  assert.equal(r.interventionRateBps,null);
});

test('conflicting duplicate evidence, out-of-window and invalid values fail closed',()=>{
  const cases:InterventionSnapshot[]=[
    {...sample,operations:[first,{...first,kind:'payment'}]},
    {...sample,interventions:[e,{...e,result:'resolved'}]},
    {...sample,interventions:[{...e,occurredAtMs:200}]},
    {...sample,operations:[{...first,startedAtMs:130}],interventions:[e]},
    {...sample,interventions:[{...e,measuredMinutes:-1}]},
    {...sample,interventions:[{...e,measuredMinutes:1.5}]},
    {...sample,interventions:[{...e,reason:'invented' as InterventionObservation['reason']}]}
  ];
  for(const s of cases){const r=summarize(s);assert.equal(r.coverage,'invalid');assert.equal(r.observedOperations,null);assert.equal(r.byReason,null);}
});
