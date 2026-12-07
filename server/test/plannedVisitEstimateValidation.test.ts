import test from 'node:test';
import assert from 'node:assert/strict';
import {checkQuote,type Site} from '../../web/src/screens/plannedVisitEstimateValidation.ts';
const id='00000000-0000-4000-8000-000000000001',quoteId='00000000-0000-4000-8000-000000000002';
const row={id,version:2,service:'diag',startsAt:'2099-12-07T08:00:00.000Z'};
const site:Site={regionId:'spb',zoneId:'spb',address:'Санкт-Петербург, тест',tier:'eco'};
const snapshot={site,service:'diag',startsAt:row.startsAt,currency:'RUB',unit:'kopecks',tariff:{zoneId:'spb',zoneName:'СПб',km:0,roadKm:0,base:100000,road:0,callOut:100000,hour:200000,night:false,group:false},feePct:5,clientFee:5000,callOutWithFee:105000,preliminary:true,includesWork:false,includesParts:false,financialConsent:false};
const receipt={kind:'planned_estimate',reservationId:id,quoteId,version:2,snapshot,financialConsent:false,bookingConfirmed:false,orderCreated:false};
test('quote is bound to the exact selected interval, site and revision',()=>{
  assert.equal(checkQuote(receipt,row,site).snapshot.callOutWithFee,105000);
  assert.throws(()=>checkQuote({...receipt,version:3},row,site));
  assert.throws(()=>checkQuote(receipt,row,{...site,address:'Другой адрес'}));
  assert.throws(()=>checkQuote({...receipt,snapshot:{...snapshot,startsAt:'2099-12-07T09:00:00.000Z'}},row,site));
});
test('reject invalid amounts and any implied financial or booking consent',()=>{
  assert.throws(()=>checkQuote({...receipt,bookingConfirmed:true},row,site));
  assert.throws(()=>checkQuote({...receipt,snapshot:{...snapshot,callOutWithFee:105001}},row,site));
  assert.throws(()=>checkQuote({...receipt,snapshot:{...snapshot,clientFee:500001,callOutWithFee:600001}},row,site));
  assert.throws(()=>checkQuote({...receipt,snapshot:{...snapshot,includesWork:true}},row,site));
});
test('acknowledgment confirms exactly the viewed snapshot and quote ID',()=>{
  const prior=checkQuote(receipt,row,site);
  const ack={...receipt,kind:'planned_estimate_ack',acknowledged:true};
  assert.equal(checkQuote(ack,row,site,prior).acknowledged,true);
  assert.throws(()=>checkQuote({...ack,quoteId:id},row,site,prior));
  assert.throws(()=>checkQuote({...ack,snapshot:{...snapshot,tariff:{...snapshot.tariff,hour:300000}}},row,site,prior));
  assert.throws(()=>checkQuote({...ack,financialConsent:true},row,site,prior));
});
