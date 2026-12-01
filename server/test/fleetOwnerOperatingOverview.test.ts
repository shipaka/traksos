import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFleetOwnerOperatingOverview,type OwnerOverviewInput} from '../src/domain/fleetOwnerOperatingOverview.ts';
import {projectFleetInternalRepair} from '../src/domain/fleetInternalRepair.ts';
import {decodeOwnerOverview} from '../../web/src/screens/fleetOwnerOverviewView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const organizationId=id(1),payerId=id(2),vehicleId=id(3),period={fromMs:10,toMs:90};
const repair=projectFleetInternalRepair({organizationId,vehicleId,repairId:id(4)},[{id:id(5),actorId:payerId,atMs:20,
  kind:'opened',description:'ТО',defectIds:[],plannedEndMs:50}],100);
const i:OwnerOverviewInput={organizationId,payerId,asOfMs:100,period,vehicles:{complete:true,items:[{vehicleId,label:'Тягач'}]},
  repairs:{complete:true,items:[repair]},downtime:{organizationId,period,members:[{vehicleId,...period}],
    evidence:[{vehicleId,fromMs:20,toMs:40,state:'down',confirmed:true,observationId:'o',sourceRef:'doc'}],
    causes:[{vehicleId,observationId:'o',sourceRef:'doc',causeKey:'repair',causeLabel:'Ремонт',verificationRef:'proof'}],causeCoverageComplete:true},
  financial:{organizationId,payerId,period,vehicleIds:[vehicleId],coverage:'partial',observedKopecks:'15000',totalKopecks:null,
    movementCount:1,basis:'canonical_posted_client_movements',reconciled:true}};
const req={organizationId,audience:'owner' as const,period};
test('current repair state, historical downtime and canonical costs stay separate',()=>{
  const r=buildFleetOwnerOperatingOverview(i);
  assert.equal(r.repairs?.overdue,1);assert.equal(r.repairs?.planned,1);
  assert.equal(r.downtime?.confirmedDownMs,20);assert.equal(r.financial?.totalKopecks,null);
  assert.ok(decodeOwnerOverview(r,req,100,1));
  assert.equal(decodeOwnerOverview(r,{...req,audience:'mechanic'},100,1),null);
});
test('foreign payer/cohort or period and duplicate repair rejected',()=>{
  assert.throws(()=>buildFleetOwnerOperatingOverview({...i,financial:{...i.financial!,payerId:id(9)}}));
  assert.throws(()=>buildFleetOwnerOperatingOverview({...i,financial:{...i.financial!,vehicleIds:[id(9)]}}));
  assert.throws(()=>buildFleetOwnerOperatingOverview({...i,financial:{...i.financial!,period:{fromMs:0,toMs:90}}}));
  assert.throws(()=>buildFleetOwnerOperatingOverview({...i,repairs:{complete:true,items:[repair,repair]}}));
});
test('missing data remains null and empty partial finances are not zero',()=>{
  const r=buildFleetOwnerOperatingOverview({...i,financial:{...i.financial!,movementCount:0,observedKopecks:'0'}});
  assert.equal(r.financial?.observedKopecks,null);
  assert.ok(decodeOwnerOverview(r,req,100,1));
  assert.equal(buildFleetOwnerOperatingOverview({...i,repairs:null,downtime:null,financial:null}).repairs,null);
});
