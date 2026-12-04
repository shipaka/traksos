import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeTechnicalWorkspace,filterTechnicalQueue,type TechnicalRequest} from '../../web/src/screens/fleetTechnicalWorkspaceView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const req:TechnicalRequest={organizationId:id(1),audience:'mechanic',period:null};
const item={vehicleId:id(2),vehicleLabel:'Тягач',defectId:id(3),description:'Тормоза',priority:'critical',status:'open',dueMs:90,overdue:true,assigned:false};
const base={organizationId:id(1),audience:'mechanic',asOfMs:100,vehicles:{complete:true,observedCount:1},
  defects:{complete:true,observedUnresolved:1,observedCritical:1,observedOverdue:1,observedUnassigned:1,observedInRepair:0,
    observedAwaitingConfirmation:0,observedAffectedVehicles:1,queue:[item],more:false},
  purchases:null,stock:null,readiness:null,roadworthinessAssessed:false,purchaseCreated:false};
test('queue filter preserves scoped data and rejects wrong organization or audience',()=>{
  const r=decodeTechnicalWorkspace(base,req)!;
  assert.equal(filterTechnicalQueue(r.defects!.queue,{query:'торм',priority:'critical',status:'all',overdue:true,unassigned:true}).length,1);
  assert.equal(decodeTechnicalWorkspace({...base,organizationId:id(5)},req),null);
  assert.equal(decodeTechnicalWorkspace({...base,audience:'owner'},req),null);
});
test('mechanic cannot receive owner aggregates; invalid queue and wrong overdue flag rejected',()=>{
  assert.equal(decodeTechnicalWorkspace({...base,purchases:{complete:true,observedAwaitingApproval:1}},req),null);
  assert.equal(decodeTechnicalWorkspace({...base,defects:{...base.defects,queue:[{...item,overdue:false}]}},req),null);
  assert.equal(decodeTechnicalWorkspace({...base,defects:{...base.defects,queue:[]}},req),null);
});
test('owner readiness preserves unknown duration and exact report period',()=>{
  const owner:TechnicalRequest={...req,audience:'owner',period:{fromMs:0,toMs:100}};
  const readiness={period:owner.period,vehicleCount:1,exposureMs:100,readyMs:25,downMs:0,unknownMs:75,conflictMs:0,readinessPct:100,coveragePct:25};
  const r=decodeTechnicalWorkspace({...base,audience:'owner',readiness},owner)!;
  assert.equal(r.readiness?.unknownMs,75);
  assert.equal(decodeTechnicalWorkspace({...base,audience:'owner',readiness:{...readiness,coveragePct:100}},owner),null);
  assert.equal(decodeTechnicalWorkspace({...base,audience:'owner',readiness}, {...owner,period:null}),null);
});
test('unavailable and incomplete observed zero are not complete zero',()=>{
  assert.equal(decodeTechnicalWorkspace({...base,vehicles:null,defects:null},req)?.defects,null);
  assert.equal(decodeTechnicalWorkspace({...base,defects:{...base.defects,complete:false}},req)?.defects?.complete,false);
});
