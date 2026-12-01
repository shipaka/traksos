import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type AuthUser,forbidden} from '../src/http/router.ts';
import {registerFleetCostRoutes,FLEET_COST_REPORT_PATH,FLEET_COST_CAPABILITY_PATH,type FleetCostMileageExtension} from '../src/http/fleetCostRoutes.ts';
import {fleetCostCapabilityEnabled,fleetCostMileageEnabled} from '../../web/src/screens/fleetCostCapabilityView.ts';
import {decodeMileageReport,type MileageRequest} from '../../web/src/screens/fleetRepairMileageView.ts';
const id='00000000-0000-4000-8000-000000000001',vehicle='00000000-0000-4000-8000-000000000002';
const actor:AuthUser={id,name:null,phone:'',roles:['client'],status:'active',owner_id:null};
const request:MileageRequest={vehicleIds:[vehicle],periods:[{from:'2026-10-01',toExclusive:'2026-10-08'},{from:'2026-11-01',toExclusive:'2026-11-08'}]};
function fixture(){
  const state={budget:0,source:0,allowed:true,denyBudget:false};
  const q:Queryable={
    async query<T>(sql:string){return (sql.includes('select id from vehicles')?[{id:vehicle}]:[]) as T[];},
    async one<T>(sql:string){return (sql.includes('select exists')?{eligible:state.allowed}:state.allowed?{id}:null) as T|null;}
  };
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);},
    async exec(){throw Error('unexpected write');},async close(){}};
  const extension:FleetCostMileageExtension={
    async budget(){state.budget++;if(state.denyBudget)throw forbidden();},
    async authority(_q,_actor,c){return {payerId:id,revision:'r1',vehicles:c.vehicleIds.map(vehicleId=>({vehicleId,ownershipEpoch:'e1'}))};},
    async source(_q,s){state.source++;const {from,to}=s.period;
      return {vehicles:[{payerId:id,vehicleId:vehicle,ownershipEpoch:'e1',from,to,expenseCoverage:'complete',distanceCoverage:'complete',
        start:{at:from,km:1000,continuityId:'odo',confirmedAt:from},end:{at:to,km:2000,continuityId:'odo',confirmedAt:to}}],
        allocations:[{canonicalLineId:from,payerId:id,vehicleId:vehicle,ownershipEpoch:'e1',currency:'RUB',purpose:'repair',
          attributedAt:from,reconciledAt:to,netKopecks:'100000'}]};}
  };
  function register(config:{enabled?:boolean;repairMileage?:FleetCostMileageExtension}){
    const router=new Router();registerFleetCostRoutes(router,db,config);
    const call=(method:string,path:string,body:unknown=request,user:AuthUser|null=actor)=>
      router.match(method,path)!.route.handler({user,body,query:new URLSearchParams()});
    return {router,call};
  }
  return {state,extension,register};
}
test('legacy capability and response are unchanged without dependencies',async()=>{
  const f=fixture(),{call}=f.register({enabled:true});
  assert.deepEqual(await call('GET',FLEET_COST_CAPABILITY_PATH),{enabled:true});
  const result=await call('POST',FLEET_COST_REPORT_PATH) as Record<string,unknown>;
  assert.equal(Object.hasOwn(result,'repairMileage'),false);
  assert.equal(f.state.source,0);
});
test('existing POST returns separate mileage projection with installed dependencies',async()=>{
  const f=fixture(),{call,router}=f.register({enabled:true,repairMileage:f.extension});
  const capability=await call('GET',FLEET_COST_CAPABILITY_PATH);
  assert.equal(fleetCostCapabilityEnabled(capability),true);
  assert.equal(fleetCostMileageEnabled(capability),true);
  const result=await call('POST',FLEET_COST_REPORT_PATH) as Record<string,unknown>;
  assert.equal(result.source,'order_ledger');assert.equal(result.bankVerified,false);
  const view=decodeMileageReport(result.repairMileage,request,id);assert.ok(view);
  assert.equal(view.periods[0].kopecksPer1000Km,100000);
  assert.equal(f.state.budget,1);assert.equal(f.state.source,2);
  assert.equal(router.match('POST','/api/fleet/repair-mileage'),null);
});
test('budget denial and live owner denial do not read mileage',async()=>{
  const f=fixture(),{call}=f.register({enabled:true,repairMileage:f.extension});
  f.state.denyBudget=true;await assert.rejects(async()=>call('POST',FLEET_COST_REPORT_PATH),{status:403});
  f.state.denyBudget=false;f.state.allowed=false;
  await assert.rejects(async()=>call('POST',FLEET_COST_REPORT_PATH),{status:403});
  assert.equal(f.state.source,0);
  assert.deepEqual(await call('GET',FLEET_COST_CAPABILITY_PATH),{enabled:false});
});
test('unsupported historical dates preserve base report without mileage',async()=>{
  const f=fixture(),{call}=f.register({enabled:true,repairMileage:f.extension});
  const result=await call('POST',FLEET_COST_REPORT_PATH,{...request,periods:[
    {from:'2010-01-01',toExclusive:'2010-01-08'},{from:'2010-02-01',toExclusive:'2010-02-08'}]}) as Record<string,unknown>;
  assert.equal(result.source,'order_ledger');assert.equal(result.repairMileage,null);
  assert.equal(f.state.source,0);
});
test('capability rejects unknown or false extension flags',()=>{
  assert.equal(fleetCostMileageEnabled({enabled:true}),false);
  for(const raw of [{enabled:true,repairMileage:false},{enabled:true,repairMileage:true,extra:1},
    {enabled:false,repairMileage:true},{enabled:true,repairMileage:'true'}]){
    assert.equal(fleetCostCapabilityEnabled(raw),false);
    assert.equal(fleetCostMileageEnabled(raw),false);
  }
});
