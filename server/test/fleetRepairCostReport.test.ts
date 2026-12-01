import assert from 'node:assert/strict';
import test from 'node:test';
import {Router,type AuthUser} from '../src/http/router.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {FleetRepairCostReport,type RepairCostAuthority} from '../src/services/fleetRepairCostReport.ts';
import {projectReconciledRepairCosts,type RepairCostContext} from '../src/domain/fleetRepairCostEvidence.ts';
import {registerFleetRepairCostRoutes,FLEET_REPAIR_COST_PATH} from '../src/http/fleetRepairCostRoutes.ts';

const org='11111111-1111-4111-8111-111111111111',vehicle='22222222-2222-4222-8222-222222222222';
const foreign='33333333-3333-4333-8333-333333333333';
const actor:AuthUser={id:org,phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const request={cohortKey:'approved-cohort',fromMs:100,toMs:200};
const context:RepairCostContext={organizationId:org,allowedVehicleIds:[vehicle],workScopeId:'brakes',
  vehicleClassId:'truck',minimumSample:1,period:{fromMs:100,toMs:200},asOfMs:300};
const fixture=()=>({
  coverage:{internal:'complete',external:'complete'},
  repairs:['internal','external'].map(mode=>({
    organizationId:org,vehicleId:vehicle,repairId:mode,mode,workScopeId:'brakes',vehicleClassId:'truck',
    finishedAtMs:150,confirmationAtMs:200,
    costs:{labor:{coverage:'complete',lineIds:[mode+'-labor']},
      materials:{coverage:'complete',lineIds:[]},downtime:{coverage:'complete',lineIds:[]},other:{coverage:'complete',lineIds:[]}}
  })),
  lines:['internal','external'].map(mode=>({canonicalLineId:mode+'-labor',organizationId:org,vehicleId:vehicle,
    repairId:mode,mode,kind:'labor',currency:'RUB',netKopecks:mode==='internal'?'100':'200',reconciledAtMs:250}))
});
const grant=()=>({organizationId:org,vehicleIds:[vehicle],workScopeId:'brakes',vehicleClassId:'truck',
  minimumSample:1,revision:'r1'});
function database(owner=true){
  let reads=0;const commands:string[]=[];
  const q:Queryable={
    async query<T>(sql:string){commands.push(sql);return (sql.includes('from vehicles')?[{id:vehicle}]:[]) as T[];},
    async one<T>(){return (owner?{id:org}:null) as T|null;}
  };
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){reads++;return fn(q);},
    async exec(){throw Error('unexpected write');},async close(){}};
  return {db,commands,reads:()=>reads};
}
test('reconciled whole lines produce exact aggregate without financial identifiers',()=>{
  const report=projectReconciledRepairCosts(context,fixture());
  assert.equal(report.comparisonStatus,'comparable');
  assert.deepEqual(report.difference,{numerator:'100',denominator:'1'});
  assert.ok(!JSON.stringify(report).includes('internal-labor'));
});
test('unassigned, wrong category, duplicate and foreign lines fail closed',()=>{
  for(const mutate of [
    (f:ReturnType<typeof fixture>)=>{f.lines.push({...f.lines[0],canonicalLineId:'orphan'});},
    (f:ReturnType<typeof fixture>)=>{f.lines[0].kind='materials';},
    (f:ReturnType<typeof fixture>)=>{f.lines.push({...f.lines[0]});},
    (f:ReturnType<typeof fixture>)=>{f.lines[0].vehicleId=foreign;},
    (f:ReturnType<typeof fixture>)=>{f.lines[0].reconciledAtMs=301;}
  ]){const f=fixture();mutate(f);assert.throws(()=>projectReconciledRepairCosts(context,f),/invalid_reconciled/);}
});
test('missing internal labor cannot be substituted with zero',()=>{
  const f=fixture();f.repairs[0].costs.labor={coverage:'unavailable',lineIds:[]};f.lines.shift();
  const report=projectReconciledRepairCosts(context,f);
  assert.equal(report.comparisonStatus,'incomplete_evidence');
  assert.equal(report.difference,null);
  assert.equal(report.summaries[0].components[0].observedKopecks,null);
});
test('server grants define cohort and scope, and authorization is repeated after reading',async()=>{
  const d=database();let calls=0;
  const authority:RepairCostAuthority=async()=>{calls++;return grant();};
  const svc=new FleetRepairCostReport(d.db,authority,async(q,c)=>{
    assert.equal(c.minimumSample,1);assert.deepEqual(c.allowedVehicleIds,[vehicle]);
    assert.ok(Object.isFrozen(c.allowedVehicleIds));return fixture();
  },()=>300);
  const response=await svc.read(actor,request);
  assert.equal(response.cohortKey,request.cohortKey);
  assert.equal(calls,2);assert.equal(d.reads(),2);
  assert.equal(d.commands.filter(s=>s.includes('read only')).length,2);
});
test('revocation and invalid scope never return report',async()=>{
  const d=database();let calls=0;
  const svc=new FleetRepairCostReport(d.db,async()=>({...grant(),revision:++calls===1?'r1':'r2'}),async()=>fixture(),()=>300);
  await assert.rejects(svc.read(actor,request),/Область доступа изменилась/);
  const foreignSvc=new FleetRepairCostReport(d.db,async()=>({...grant(),vehicleIds:[foreign]}),async()=>{throw Error('source must not run');},()=>300);
  await assert.rejects(foreignSvc.read(actor,request),/Нет доступа/);
  await assert.rejects(svc.read({...actor,roles:['client','driver']},request),/Нет доступа/);
  await assert.rejects(svc.read(actor,{...request,minimumSample:1}),/Проверьте период/);
});
test('route is inactive by default and requires both trusted dependencies',()=>{
  const r=new Router(),{db}=database();
  assert.equal(registerFleetRepairCostRoutes(r,db,{enabled:true,authority:async()=>grant()}),false);
  assert.equal(r.match('POST',FLEET_REPAIR_COST_PATH),null);
  assert.equal(registerFleetRepairCostRoutes(r,db,{enabled:true,authority:async()=>grant(),source:async()=>fixture()}),true);
  assert.ok(r.match('POST',FLEET_REPAIR_COST_PATH));
});
