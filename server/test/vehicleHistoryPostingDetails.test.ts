import test from 'node:test';
import assert from 'node:assert/strict';
import {projectHistoryPostingDetails,type CanonicalPosting} from '../src/domain/vehicleHistoryPostingDetails.ts';
import {readVehicleHistoryPostingDetails} from '../src/services/vehicleHistoryPostingDetails.ts';
import type {buildVehicleTechnicalHistory} from '../src/domain/vehicleTechnicalHistory.ts';
import type {Queryable} from '../src/db/index.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const payment={source:'ledger_entries' as const,operationId:id(4)},refund={source:'service_payment_events' as const,operationId:id(5)};
const h:ReturnType<typeof buildVehicleTechnicalHistory>={organizationId:id(1),vehicleId:id(2),asOfMs:100,fromMs:10,toMs:50,
  coverage:{internal:'complete',external:'unavailable',components:'unavailable',cycles:'unavailable',postings:'partial'},
  works:[{workKey:JSON.stringify(['internal_repair',id(6)]),kind:'internal_repair',repairId:id(6),
    finishedAtMs:20,confirmedAtMs:30,summary:'ТО',materials:[],postingRefs:[payment,refund]}],
  componentChanges:[],serviceCycles:[],costTotalsCalculated:false,materialsProveInstallation:false,roadworthinessAssessed:false};
const row:CanonicalPosting={...payment,payerId:id(3),vehicleId:id(2),postedAtMs:25,movement:'payment',amountKopecks:'150000'};
const back:CanonicalPosting={...refund,payerId:id(3),vehicleId:id(2),postedAtMs:60,movement:'refund',amountKopecks:'-10000'};
test('signed actual postings remain separate, outside-work-period refund is explicit',()=>{
  const r=projectHistoryPostingDetails(h,id(3),[row,back]),ops=r.works[0].operations;
  assert.equal(ops[0].status,'available');assert.equal(ops[1].status,'available');
  if(ops[1].status==='available'){assert.equal(ops[1].amountKopecks,'-10000');assert.equal(ops[1].outsideWorkPeriod,true);}
  assert.equal(r.totalsCalculated,false);assert.equal(r.fullPaymentAssessed,false);
});
test('missing posting stays unavailable; no complete claim for partial source',()=>{
  const r=projectHistoryPostingDetails({...h,coverage:{...h.coverage,postings:'complete'}},id(3),[row]);
  assert.equal(r.coverage,'partial');assert.equal(r.works[0].operations[1].status,'unavailable');
  assert.equal(projectHistoryPostingDetails(h,id(3),[row,back]).coverage,'partial');
});
test('foreign payer, wrong vehicle, duplicate/unlinked posting and invalid sign reject',()=>{
  for(const rows of [[{...row,payerId:id(9)}],[{...row,vehicleId:id(9)}],[row,row],
    [{...row,operationId:id(9)}],[{...row,amountKopecks:'-1'}],[{...back,postedAtMs:101}]]){
    assert.throws(()=>projectHistoryPostingDetails(h,id(3),rows),/invalid_history_posting_evidence/);
  }
});
test('query binds exact authorized posting IDs, payer, vehicle and snapshot time',async()=>{
  const calls:{sql:string;args:unknown[]}[]=[];
  const q={query:async(sql:string,args:unknown[])=>{calls.push({sql,args});return sql.includes('from ledger_entries')?[row]:[back];}} as unknown as Queryable;
  const r=await readVehicleHistoryPostingDetails(q,h,id(3));
  assert.equal(r.works[0].operations.length,2);
  assert.deepEqual(calls.map(c=>c.args),[[id(3),id(2),[id(4)],100],[id(3),id(2),[id(5)],100]]);
  assert.ok(calls[0].sql.includes("l.account='client'"));assert.ok(calls[1].sql.includes("e.kind in ('receipt','refund')"));
});
