import test from 'node:test';
import assert from 'node:assert/strict';
import {componentHistoryPath,componentHistorySessionKey,decodeComponentHistory} from '../../web/src/screens/fleetComponentReplacementView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={organizationId:id(1),vehicleId:id(2),fromMs:100,toMs:200};
const component={componentId:id(3),kind:'aggregate',label:'Агрегат',manufacturer:'maker',article:'A1',serial:null};
const evidence={sourceType:'internal_repair',sourceRef:id(4)};
const installed={eventId:id(5),kind:'installed',component,atMs:150,odometerKm:null,fromPosition:null,toPosition:'P1',evidence};
const removed={...installed,eventId:id(6),kind:'removed',component:{...component,componentId:id(7)},atMs:90,fromPosition:'P1',toPosition:null};
const pair={position:'P1',removed,installed,relation:'same_recorded_repair_position'};
const report={organizationId:scope.organizationId,vehicleId:scope.vehicleId,period:{fromMs:100,toMs:200},asOfMs:210,
  streamVersion:4,scope:'recorded_component_stream',changes:[installed],pairs:[pair],
  counts:{installed:1,removed:0,repositioned:0,paired:1},purchaseCoverage:'not_assessed',failureCoverage:'not_assessed',roadworthinessAssessed:false};
const payload=(r:Record<string,unknown>=report)=>({status:'available',reason:null,report:r});
test('scope and period must be explicit, valid and bounded',()=>{
  assert.ok(componentHistoryPath(scope)?.includes(scope.organizationId));
  assert.equal(componentHistoryPath({...scope,organizationId:'owner'}),null);
  assert.equal(componentHistoryPath({...scope,toMs:scope.fromMs}),null);
  assert.equal(componentHistorySessionKey('',scope.organizationId,scope.vehicleId),null);
});
test('valid report allows removal before requested period without inferring mileage',()=>{
  const r=decodeComponentHistory(payload(),scope);
  assert.equal(r?.status,'available');
  if(r?.status==='available'){assert.equal(r.changes[0].odometerKm,null);assert.equal(r.pairs[0].removed.atMs,90);}
});
test('reject cross-scope, stale period, wrong counts or duplicate operations',()=>{
  for(const r of [{...report,vehicleId:id(99)},{...report,period:{fromMs:1,toMs:200}},
    {...report,counts:{...report.counts,installed:2}},{...report,changes:[installed,installed]}])
    assert.equal(decodeComponentHistory(payload(r),scope),null);
});
test('reject mismatched replacement references, fabricated pair, and invalid evidence',()=>{
  for(const pairs of [[{...pair,installed:{...installed,odometerKm:10}}],[pair,pair],
    [{...pair,removed:{...removed,evidence:{...evidence,sourceType:'inspection'}}}]])
    assert.equal(decodeComponentHistory(payload({...report,pairs}),scope),null);
});
test('unavailable is not an empty or successful report',()=>{
  assert.deepEqual(decodeComponentHistory({status:'unavailable',reason:'no_recorded_stream',report:null},scope),
    {status:'unavailable',reason:'no_recorded_stream'});
  assert.equal(decodeComponentHistory({status:'unavailable',reason:'no_recorded_stream',report},scope),null);
});
