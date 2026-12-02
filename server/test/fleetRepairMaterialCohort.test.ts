import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcileMaterialCohort} from '../src/domain/fleetRepairMaterialCohort.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const organizationId=id(1),vehicleId=id(2);
function fixture(){
  const context={organizationId,workScopeId:'brakes',vehicleClassId:'truck',period:{fromMs:1,toMs:20},
    asOfMs:30,allowedVehicleIds:[vehicleId],sourceRevision:'source',policyRevision:'policy'};
  const repairs=[3,4].map(n=>({organizationId,vehicleId,repairId:id(n),mode:'internal',
    workScopeId:'brakes',vehicleClassId:'truck',finishedAtMs:10,confirmationAtMs:12,
    costs:{labor:{coverage:'complete',lineIds:['labor-'+n]},materials:{coverage:'unavailable',lineIds:[] as string[]},
      downtime:{coverage:'complete',lineIds:[] as string[]},other:{coverage:'complete',lineIds:[] as string[]}}}));
  const lines=repairs.map((r,i)=>({canonicalLineId:'labor-'+(i+3),organizationId,vehicleId,repairId:r.repairId,
    mode:'internal',kind:'labor',currency:'RUB',netKopecks:'100',reconciledAtMs:20}));
  const base={coverage:{internal:'complete',external:'unavailable'},repairs,lines};
  const batch=repairs.map((r,i)=>{
    const scope={organizationId,vehicleId,repairId:r.repairId};
    const lines=[{lineId:id(10+i),skuId:id(20),issueId:id(30+i),quantity:1}];
    return {repairVersion:4,physical:{scope,repairVersion:4,confirmedAtMs:12,lines,
      valuation:'not_calculated',financialCoverage:'unavailable',roadworthinessAssessed:false},
      financial:{scope,repairVersion:4,confirmedAtMs:12,sourceRevision:'source',policyRevision:'policy',
        asOfMs:30,coverage:'complete',lines:lines.map(l=>({...l,canonicalLineId:'material-'+i,netKopecks:'200',currency:'RUB',reconciledAtMs:20}))}};
  });
  return {context,base,batch,read:()=>reconcileMaterialCohort(context,base,batch)};
}
test('cohort uses exact material allocations without replacing other categories',()=>{
  const f=fixture(),r=f.read();
  assert.equal(r.lines.length,4);assert.deepEqual(r.repairs[0].costs.labor,f.base.repairs[0].costs.labor);
  assert.deepEqual(r.repairs[1].costs.materials,{coverage:'complete',lineIds:['material-1']});
  assert.equal(f.base.repairs[1].costs.materials.coverage,'unavailable');
});
test('same canonical financial ID across repairs or another category is rejected',()=>{
  const f=fixture();
  f.batch[1].financial.lines[0].canonicalLineId='material-0';assert.throws(f.read);
  f.batch[1].financial.lines[0].canonicalLineId='labor-3';assert.throws(f.read);
  f.batch[1].financial.coverage='partial';assert.throws(f.read);
});
test('same physical issue across repairs and duplicate repair entries fail closed',()=>{
  const f=fixture();f.batch.push(f.batch[0]);assert.throws(f.read);f.batch.pop();
  f.batch[1].physical.lines[0].issueId=id(30);f.batch[1].financial.lines[0].issueId=id(30);
  assert.throws(f.read);
});
test('missing and partial material coverage never become a complete zero',()=>{
  const f=fixture();f.batch.pop();f.batch[0].financial.coverage='partial';
  const r=f.read();assert.equal(r.lines.length,2);
  assert.deepEqual(r.repairs.map(x=>x.costs.materials.coverage),['partial','unavailable']);
  assert.equal(r.coverage.internal,'complete');
});
test('foreign scope, unapproved material replacement, out-of-period repair and orphan lines reject',()=>{
  const f=fixture();f.context.allowedVehicleIds=[];assert.throws(f.read);
  f.context.allowedVehicleIds=[vehicleId];f.base.repairs[0].costs.materials.coverage='complete';assert.throws(f.read);
  f.base.repairs[0].costs.materials.coverage='unavailable';f.base.repairs[0].finishedAtMs=20;assert.throws(f.read);
  f.base.repairs[0].finishedAtMs=10;f.base.repairs[0].costs.labor.lineIds=[];assert.throws(f.read);
});
test('mismatched confirmation and source revisions cannot be mixed into one cohort',()=>{
  const f=fixture();f.batch[1].physical.confirmedAtMs=13;f.batch[1].financial.confirmedAtMs=13;assert.throws(f.read);
  f.batch[1].physical.confirmedAtMs=12;f.batch[1].financial.confirmedAtMs=12;
  f.batch[1].financial.sourceRevision='old';assert.throws(f.read);
});
