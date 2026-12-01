import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareFleetReplacement} from '../src/domain/fleetReplacementScenario.ts';
import {decodeReplacement,replacementPurchaseThreshold,type ScenarioRequest} from '../../web/src/screens/fleetReplacementView.ts';

const r=(low:number,high=low)=>({low,high});
const zero=r(0);
const running={maintenance:zero,operation:zero,downtime:zero,other:zero,residualSale:zero};
const scenario:ScenarioRequest['scenario']={
  currency:'RUB',horizonMonths:12,
  keep:{...running,maintenance:r(1000,1200),residualSale:r(100,200)},
  replace:{...running,maintenance:r(300,400),immediateSale:r(200,300),purchase:null},
};

test('purchase threshold excludes unknown quote and respects both sale credits',()=>{
  assert.deepEqual(replacementPurchaseThreshold(scenario),r(600,1100));
  assert.deepEqual(replacementPurchaseThreshold({...scenario,replace:{...scenario.replace,purchase:r(999)}}),r(600,1100));
});
test('unknown non-purchase inputs are not zero',()=>{
  assert.equal(replacementPurchaseThreshold({...scenario,keep:{...scenario.keep,downtime:null}}),null);
  assert.equal(replacementPurchaseThreshold({...scenario,replace:{...scenario.replace,immediateSale:null}}),null);
});
test('negative and zero thresholds remain signed',()=>{
  const s={...scenario,keep:running,replace:{...running,purchase:null,immediateSale:zero,maintenance:r(100,200)}};
  assert.deepEqual(replacementPurchaseThreshold(s),r(-200,-100));
  assert.deepEqual(replacementPurchaseThreshold({...s,replace:{...s.replace,maintenance:zero}}),zero);
});
test('coherent but false forecast totals are rejected',()=>{
  const s={...scenario,replace:{...scenario.replace,purchase:r(900)}};
  const q:ScenarioRequest={vehicleId:'vehicle',periods:[
    {from:'2026-10-01',toExclusive:'2026-10-08'},
    {from:'2026-11-01',toExclusive:'2026-11-08'}],scenario:s};
  const forecast=compareFleetReplacement({...s,historical:null});
  const raw={vehicleId:q.vehicleId,forecast,history:{source:'order_ledger',bankVerified:false,fullCostVerified:false,
    periods:q.periods.map(p=>({...p,coverage:'unavailable',observedKopecks:null}))}};
  assert.deepEqual(decodeReplacement(raw,q)?.purchaseThreshold,r(600,1100));
  const k=forecast.keep.netCost!,v=forecast.replace.netCost!;
  assert.equal(decodeReplacement({...raw,forecast:{...forecast,
    keep:{...forecast.keep,netCost:r(k.low+1,k.high+1)},
    replace:{...forecast.replace,netCost:r(v.low+1,v.high+1)}}},q),null);
  const noQuote={...q,scenario};
  assert.deepEqual(decodeReplacement({...raw,forecast:compareFleetReplacement({...scenario,historical:null})},noQuote)?.purchaseThreshold,r(600,1100));
});
