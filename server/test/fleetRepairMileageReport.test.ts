import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetRepairMileageReport,type MileageAuthority,type MileageSource} from '../src/services/fleetRepairMileageReport.ts';
const id='00000000-0000-4000-8000-000000000001';
const vehicle='00000000-0000-4000-8000-000000000002';
const other='00000000-0000-4000-8000-000000000003';
const actor:AuthUser={id,name:null,phone:'',roles:['client'],status:'active',owner_id:null};
const request={vehicleIds:[vehicle],periods:[{from:'2026-10-01',toExclusive:'2026-10-31'},
  {from:'2026-11-01',toExclusive:'2026-12-01'}]};
const clock=()=>Date.parse('2026-12-01T10:00:00Z');
function fixture(){
  const state={owner:true,vehicle:true,tx:0,sourceCalls:0,revision:'r1',sql:[] as string[]};
  const q:Queryable={
    async query<T>(sql:string){state.sql.push(sql);
      return (sql.includes('select id from vehicles')&&state.vehicle?[{id:vehicle}]:[]) as T[];},
    async one<T>(sql:string){state.sql.push(sql);return (state.owner?{id}:null) as T|null;}
  };
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){state.tx++;return fn(q);},
    async exec(){throw Error('unexpected write');},async close(){}};
  const authority:MileageAuthority=async(_q,_actor,c)=>({payerId:id,revision:state.revision,
    vehicles:c.vehicleIds.map(vehicleId=>({vehicleId,ownershipEpoch:'epoch'}))});
  const source:MileageSource=async(_q,s)=>{
    state.sourceCalls++;
    const {from,to}=s.period;
    return {vehicles:[{payerId:id,vehicleId:vehicle,ownershipEpoch:'epoch',from,to,
      expenseCoverage:'complete',distanceCoverage:'complete',
      start:{at:from,km:1000,continuityId:'odo',confirmedAt:from},
      end:{at:to,km:2000,continuityId:'odo',confirmedAt:to}}],
      allocations:[{canonicalLineId:from,payerId:id,vehicleId:vehicle,ownershipEpoch:'epoch',
        currency:'RUB',purpose:'repair',attributedAt:from,reconciledAt:to,netKopecks:'100000'}]};
  };
  return {state,db,authority,source,service:new FleetRepairMileageReport(db,authority,source,clock)};
}
test('exact Moscow dates, same read snapshot, fresh scope check',async()=>{
  const f=fixture(),r=await f.service.read(actor,request);
  assert.equal(f.state.tx,2);
  assert.equal(f.state.sourceCalls,2);
  assert.equal(f.state.sql.filter(s=>s.includes('repeatable read read only')).length,2);
  assert.equal(r.periods[0].report.period.from,'2026-09-30T21:00:00.000Z');
  assert.equal(r.periods[1].report.period.to,'2026-11-30T21:00:00.000Z');
  assert.equal(r.periods[1].report.fleet.kopecksPer1000Km,100000);
  assert.ok(!JSON.stringify(r).includes('epoch'));
});
test('driver or inactive owner rejected before data access',async()=>{
  const f=fixture();
  await assert.rejects(f.service.read({...actor,roles:['client','driver']},request),{status:403});
  await assert.rejects(f.service.read({...actor,status:'blocked'},request),{status:403});
  assert.equal(f.state.tx,0);
});
test('current DB ownership checks block stale session and foreign vehicle',async()=>{
  const f=fixture();f.state.owner=false;
  await assert.rejects(f.service.read(actor,request),{status:403});
  f.state.owner=true;f.state.vehicle=false;
  await assert.rejects(f.service.read(actor,request),{status:403});
  assert.equal(f.state.sourceCalls,0);
});
test('authority must grant every selected vehicle and exact payer',async()=>{
  const f=fixture();
  for(const g of [{payerId:other,revision:'r1',vehicles:[{vehicleId:vehicle,ownershipEpoch:'epoch'}]},
      {payerId:id,revision:'r1',vehicles:[]}]) {
    const s=new FleetRepairMileageReport(f.db,async()=>g,f.source,clock);
    await assert.rejects(s.read(actor,request),{status:403});
  }
  assert.equal(f.state.sourceCalls,0);
});
test('scope revocation or changed revision after source read prevents release',async()=>{
  const f=fixture();
  const s=new FleetRepairMileageReport(f.db,f.authority,async(q,c)=>{
    const data=await f.source(q,c);f.state.revision='r2';return data;
  },clock);
  await assert.rejects(s.read(actor,request),{status:409});
});
test('empty canonical snapshot stays unavailable, not zero',async()=>{
  const f=fixture(),s=new FleetRepairMileageReport(f.db,f.authority,async()=>({vehicles:[],allocations:[]}),clock);
  const r=await s.read(actor,request);
  assert.equal(r.periods[0].report.fleet.kopecksPer1000Km,null);
  assert.equal(r.periods[0].report.sourceCoverage[0].expenses,'unavailable');
});
test('future, overlapping, forged input and historical timezone unsupported',async()=>{
  const f=fixture();
  for(const r of [{...request,payerId:other},{...request,periods:[request.periods[0],request.periods[0]]},
    {...request,periods:[request.periods[0],{from:'2026-12-01',toExclusive:'2026-12-31'}]},
    {...request,periods:[{from:'2010-01-01',toExclusive:'2010-01-31'},{from:'2010-02-01',toExclusive:'2010-03-03'}]}])
    await assert.rejects(f.service.read(actor,r),{status:400});
  assert.equal(f.state.tx,0);
});
test('same canonical line attributed to both periods is rejected',async()=>{
  const f=fixture(),s=new FleetRepairMileageReport(f.db,f.authority,async(q,c)=>{
    const raw=await f.source(q,c) as {allocations:{canonicalLineId:string}[]};
    raw.allocations[0].canonicalLineId='same';return raw;
  },clock);
  await assert.rejects(s.read(actor,request),/duplicate_repair_mileage_period_allocation/);
});
