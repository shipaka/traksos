import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {fleetRepairMileagePostedSource} from '../src/services/fleetRepairMileagePostedSource.ts';
import {projectFleetRepairMileage,type RepairMileageScope,type RepairMileageSnapshot} from '../src/services/fleetRepairMileageEvidence.ts';
import {decodeMileageReport,formatPostedMoney,type MileageRequest} from '../../web/src/screens/fleetRepairMileageView.ts';
const payerId='00000000-0000-4000-8000-000000000001',vehicleId='00000000-0000-4000-8000-000000000002',foreign='00000000-0000-4000-8000-000000000003';
const req:MileageRequest={vehicleIds:[vehicleId],periods:[{from:'2026-10-01',toExclusive:'2026-10-08'},{from:'2026-11-01',toExclusive:'2026-11-08'}]};
const utc=(d:string)=>new Date(d+'T00:00:00+03:00').toISOString();
const scope=(i=0):RepairMileageScope=>({payerId,asOf:'2026-12-01T10:00:00.000Z',
  period:{from:utc(req.periods[i].from),to:utc(req.periods[i].toExclusive)},vehicles:[{vehicleId,ownershipEpoch:'epoch'}]});
const post=(id:string,kind:string,amountKopecks:string)=>({id,kind,amountKopecks,payerId,vehicleId});
function fixture(){
  const state={owned:true,orders:[post('order-1','payment','100000'),post('order-2','refund','20000')],
    sto:[post('order-1','receipt','100000')],sql:[] as string[],overrideAt:undefined as string|undefined};
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]){
      state.sql.push(sql);
      if(sql.includes('select id from vehicles'))return (state.owned?[{id:vehicleId}]:[]) as T[];
      if(sql.includes('from ledger_entries l')){assert.equal(params?.[0],payerId);assert.ok(sql.includes("o.service in ('electric','diag','air','autonomy','tyre')"));assert.ok(sql.includes('as "postedAt"'));return state.orders.map(row=>({...row,postedAt:state.overrideAt??params![2]})) as T[];}
      if(sql.includes('from service_payment_events e')){assert.equal(params?.[0],payerId);assert.ok(sql.includes('as "postedAt"'));return state.sto.map(row=>({...row,postedAt:state.overrideAt??params![2]})) as T[];}
      if(sql.includes('from fleet_odometer_evidence')){
        const from=params![2] as string,to=params![3] as string;
        return [{id:'a',observed_at:from,status:'confirmed',reviewed_at:from,confirmed_km:1000,continuity:'baseline',previous_id:null,segment_id:'a'},
          {id:'b',observed_at:to,status:'confirmed',reviewed_at:to,confirmed_km:2000,continuity:'continuous',previous_id:'a',segment_id:'a'}] as T[];
      }
      throw Error('unexpected query');
    },
    async one<T>(sql:string){assert.ok(sql.includes('fleet_odometer_scope_since'));return {ok:true} as T;}
  };return {state,q};
}
test('real adapter query contract separates registers, never promotes observed flows to repair rate',async()=>{
  const f=fixture(),s=scope(),raw=await fleetRepairMileagePostedSource(f.q,s) as RepairMileageSnapshot;
  assert.equal(raw.allocations.length,0);
  assert.equal(raw.vehicles[0].distanceCoverage,'complete');
  const report=projectFleetRepairMileage(s,raw);
  assert.equal(report.rows[0].distanceKm,1000);assert.equal(report.rows[0].repairCostKopecks,null);
  assert.equal(report.fleet.kopecksPer1000Km,null);
  assert.deepEqual(report.postedObservations?.vehicles[0].technicalOrders,{count:2,grossKopecks:'100000',refundKopecks:'20000'});
  assert.deepEqual(report.postedObservations?.vehicles[0].workshop,{count:1,grossKopecks:'100000',refundKopecks:'0'});
  assert.equal(report.postedObservations?.combinedTotalKopecks,null);
  assert.ok(!JSON.stringify(report).includes('order-1'));assert.ok(!JSON.stringify(report).includes('epoch'));
});
test('empty posting registers are unknown rather than zero repair expense',async()=>{
  const f=fixture();f.state.orders=[];f.state.sto=[];
  const raw=await fleetRepairMileagePostedSource(f.q,scope());
  const report=projectFleetRepairMileage(scope(),raw);
  assert.equal(report.postedObservations?.vehicles[0].technicalOrders.grossKopecks,null);
  assert.equal(report.rows[0].repairCostKopecks,null);
});
test('foreign payer, repeated posting, malformed amount and revoked vehicle fail closed',async()=>{
  const f=fixture();
  f.state.orders=[{...post('x','payment','100'),payerId:foreign}];
  await assert.rejects(fleetRepairMileagePostedSource(f.q,scope()));
  f.state.orders=[post('x','payment','100'),post('x','refund','100')];
  await assert.rejects(fleetRepairMileagePostedSource(f.q,scope()));
  f.state.orders=[post('x','payment','-1')];
  await assert.rejects(fleetRepairMileagePostedSource(f.q,scope()));
  f.state.owned=false;f.state.sql=[];
  await assert.rejects(fleetRepairMileagePostedSource(f.q,scope()));
  assert.equal(f.state.sql.length,1);
});
test('actual projector output reaches web decoder, preserving null rate and separate observations',async()=>{
  const f=fixture(),periods=[];
  for(let i=0;i<2;i++){
    const s=scope(i),report=projectFleetRepairMileage(s,await fleetRepairMileagePostedSource(f.q,s));
    periods.push({calendar:req.periods[i],report});
  }
  const envelope={ownerId:payerId,asOf:scope().asOf,currency:'RUB',periods};
  const view=decodeMileageReport(envelope,req,payerId);assert.ok(view);
  assert.equal(view.periods[0].rows[0].posted?.technicalOrders.count,2);
  assert.equal(view.periods[0].rows[0].kopecksPer1000Km,null);
  const tampered=structuredClone(envelope);tampered.periods[0].report.postedObservations!.combinedTotalKopecks='180000' as never;
  assert.equal(decodeMileageReport(tampered,req,payerId),null);
});
test('observed registers cannot assert reconciled completeness or carry canonical allocations',async()=>{
  const f=fixture(),s=scope(),raw=await fleetRepairMileagePostedSource(f.q,s) as RepairMileageSnapshot;
  raw.vehicles[0].expenseCoverage='complete';
  assert.throws(()=>projectFleetRepairMileage(s,raw));
  raw.vehicles[0].expenseCoverage='partial';
  raw.allocations.push({canonicalLineId:'x',payerId,vehicleId,ownershipEpoch:'epoch',currency:'RUB',purpose:'repair',
    attributedAt:s.period.from,reconciledAt:s.period.to,netKopecks:'100'});
  assert.throws(()=>projectFleetRepairMileage(s,raw));
});

test('posted attribution must belong to exact half-open UTC window',async()=>{
  const f=fixture(),s=scope();
  for(const at of [new Date(Date.parse(s.period.from)-1).toISOString(),s.period.to,'2026-10-01','2026-10-01T00:00:00+03:00','not-a-date']){
    f.state.overrideAt=at;
    await assert.rejects(fleetRepairMileagePostedSource(f.q,s),/invalid_posted_repair_evidence/);
  }
  f.state.overrideAt=new Date(Date.parse(s.period.to)-1).toISOString();
  const report=projectFleetRepairMileage(s,await fleetRepairMileagePostedSource(f.q,s));
  assert.equal(report.postedObservations?.vehicles[0].technicalOrders.grossKopecks,'100000');
  assert.equal(report.fleet.kopecksPer1000Km,null);
});
test('multi-digit posting totals decode; malformed numeric text rejected',async()=>{
  const f=fixture(),s=scope(),raw=await fleetRepairMileagePostedSource(f.q,s) as RepairMileageSnapshot;
  assert.equal(projectFleetRepairMileage(s,raw).postedObservations?.vehicles[0].workshop.grossKopecks,'100000');
  for(const value of ['01','1e3','1.0','-1','1\\d','9'.repeat(31)]){
    const changed=structuredClone(raw);changed.vehicles[0].posted!.workshop.grossKopecks=value;
    assert.throws(()=>projectFleetRepairMileage(s,changed));
  }
});

test('posted money uses exact decimal arithmetic and ruble grouping',()=>{
  assert.equal(formatPostedMoney('123456789'),'1\u00a0234\u00a0567,89 ₽');
  assert.equal(formatPostedMoney('0'),'0,00 ₽');
  assert.throws(()=>formatPostedMoney('01'));
});
