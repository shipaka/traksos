import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeHistoryPostingDetails,visibleHistoryPostings} from '../../web/src/screens/vehicleHistoryPostingView.ts';
import type {TechnicalReport} from '../../web/src/screens/vehicleTechnicalHistoryView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const workKey=JSON.stringify(['internal_repair',id(1)]);
const p={source:'ledger_entries' as const,operationId:id(2)},r={source:'service_payment_events' as const,operationId:id(3)};
const history:TechnicalReport={asOfMs:100,coverage:{internal:'complete',external:'unavailable',components:'complete',cycles:'complete',postings:'partial'},
  works:[{workKey,kind:'internal_repair',repairId:id(1),finishedAtMs:20,confirmedAtMs:30,summary:'ТО',materials:[],postingRefs:[p,r]}],
  componentChanges:[],serviceCycles:[]};
const pay={...p,status:'available',postedAtMs:25,movement:'payment',amountKopecks:'150000',currency:'RUB',outsideWorkPeriod:false};
const refund={...r,status:'available',postedAtMs:60,movement:'refund',amountKopecks:'-10000',currency:'RUB',outsideWorkPeriod:true};
const raw={coverage:'partial',works:[{workKey,operations:[pay,refund]}],amountBasis:'posted_client_movements',
  totalsCalculated:false,materialAllocationCalculated:false,fullPaymentAssessed:false};
const decode=(v:unknown)=>decodeHistoryPostingDetails(v,history,10,50);
test('server detail contract and independent posting filters',()=>{
  const d=decode(raw);assert.ok(d);
  assert.equal(visibleHistoryPostings(d!,'refunds').length,1);
  assert.equal(visibleHistoryPostings(d!,'outside').length,1);
  assert.equal(visibleHistoryPostings(d!,'payments').length,1);
});
test('reject duplicate, foreign ref, invalid sign and fake period status',()=>{
  for(const operations of [[pay,pay],[pay,{...refund,operationId:id(9)}],[pay,{...refund,amountKopecks:'10000'}],
    [pay,{...refund,outsideWorkPeriod:false}],[pay,{...refund,postedAtMs:101}]]){
    assert.equal(decode({...raw,works:[{workKey,operations}]}),null);
  }
  assert.equal(decode({...raw,coverage:'complete'}),null);
});
test('missing amount remains unavailable; no amount permitted in unavailable row',()=>{
  const d=decode({...raw,works:[{workKey,operations:[pay,{...r,status:'unavailable'}]}]});
  assert.ok(d);assert.equal(visibleHistoryPostings(d!,'unavailable').length,1);
  assert.equal(decode({...raw,works:[{workKey,operations:[pay,{...r,status:'unavailable',amountKopecks:'0'}]}]}),null);
});
