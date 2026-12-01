import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeTechnicalHistory,historyRows,technicalHistoryPath} from '../../web/src/screens/vehicleTechnicalHistoryView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={organizationId:id(1),vehicleId:id(2),fromMs:0,toMs:100};
const workKey=JSON.stringify(['internal_repair',id(3)]);
const work={workKey,kind:'internal_repair',repairId:id(3),finishedAtMs:30,confirmedAtMs:40,summary:'Замена масла',
  materials:[{skuId:id(4),issueId:id(5),quantity:2}],postingRefs:[{source:'ledger_entries',operationId:id(6)}]};
const change={eventId:id(7),componentId:id(8),label:'Фильтр',article:'A1',serial:null,kind:'installed',atMs:25,odometerKm:1000,
  fromPosition:null,toPosition:'A',sourceType:'internal_repair',workKey};
const cycle={componentId:id(8),label:'Фильтр',installationEventId:id(7),revisionId:id(9),finishedAtMs:30,confirmedAtMs:40,baselineKm:null,workKey};
const report={...scope,asOfMs:100,coverage:{internal:'complete',external:'unavailable',components:'complete',cycles:'complete',postings:'partial'},
  works:[work],componentChanges:[change],serviceCycles:[cycle],costTotalsCalculated:false,materialsProveInstallation:false,roadworthinessAssessed:false};
const decode=(r:unknown)=>decodeTechnicalHistory({status:'available',report:r},scope);
test('exact source contract and timeline filters keep work, material and component evidence distinct',()=>{
  const r=decode(report);assert.equal(r?.status,'available');if(r?.status!=='available')return;
  assert.equal(historyRows(r.report,'all','').length,3);assert.equal(historyRows(r.report,'materials','').length,1);
  assert.equal(historyRows(r.report,'expenses','').length,1);assert.equal(historyRows(r.report,'components','A1').length,1);
  assert.equal(historyRows(r.report,'service','').length,1);
  assert.ok(technicalHistoryPath(scope)?.includes('/technical-history?'));
});
test('wrong scope, duplicate posting or mismatched cycle proof fails closed',()=>{
  assert.equal(decode({...report,vehicleId:id(10)}),null);
  assert.equal(decode({...report,works:[{...work,postingRefs:[...work.postingRefs,...work.postingRefs]}]}),null);
  assert.equal(decode({...report,serviceCycles:[{...cycle,finishedAtMs:31}]}),null);
});
test('out-of-period linked work permitted for physical change only, not service cycle',()=>{
  assert.ok(decode({...report,works:[],serviceCycles:[]}));
  assert.equal(decode({...report,works:[]}),null);
});
test('unavailable sections cannot contain records, and unknown mileage stays null',()=>{
  assert.equal(decode({...report,coverage:{...report.coverage,components:'unavailable'}}),null);
  const r=decode(report);if(r?.status!=='available')assert.fail('expected report');
  assert.equal(r.report.serviceCycles[0].baselineKm,null);
  assert.deepEqual(decodeTechnicalHistory({status:'unavailable',report:null},scope),{status:'unavailable'});
});
