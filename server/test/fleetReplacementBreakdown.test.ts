import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareFleetReplacement} from '../src/domain/fleetReplacementScenario.ts';
import {nominalMonthlyAverage,replacementCostBreakdown} from '../../web/src/screens/fleetReplacementBreakdown.ts';
import type {ScenarioRequest} from '../../web/src/screens/fleetReplacementView.ts';

const r=(low:number,high=low)=>({low,high});
const zero=r(0);
const s:ScenarioRequest['scenario']={currency:'RUB',horizonMonths:12,
  keep:{maintenance:r(1000,1200),operation:r(200),downtime:r(300,500),other:zero,residualSale:r(100,200)},
  replace:{maintenance:r(300,400),operation:r(100,150),downtime:r(100),other:zero,
    residualSale:r(200,300),purchase:r(900,1000),immediateSale:r(200,300)}};
test('category decomposition preserves signs and exact scenario delta',()=>{
  const b=replacementCostBreakdown(s);
  assert.deepEqual(b.rows.find(x=>x.key==='maintenance')?.difference,r(-900,-600));
  assert.deepEqual(b.rows.find(x=>x.key==='residualSale')?.difference,r(-200,0));
  assert.deepEqual(b.rows.find(x=>x.key==='immediateSale')?.difference,r(-300,-200));
  assert.deepEqual(b.delta,compareFleetReplacement({...s,historical:null}).replacementMinusKeep);
  assert.deepEqual(b.missing,[]);
});
test('unknown category is not zero but other rows remain available',()=>{
  const b=replacementCostBreakdown({...s,keep:{...s.keep,downtime:null}});
  assert.equal(b.delta,null);
  assert.deepEqual(b.missing,['downtime']);
  assert.deepEqual(b.acquisitionNet,r(600,800));
  assert.deepEqual(b.rows.find(x=>x.key==='maintenance')?.difference,r(-900,-600));
});
test('acquisition difference is signed and requires both purchase and sale',()=>{
  const b=replacementCostBreakdown({...s,replace:{...s.replace,purchase:r(100),immediateSale:r(200,300)}});
  assert.deepEqual(b.acquisitionNet,r(-200,-100));
  assert.equal(replacementCostBreakdown({...s,replace:{...s.replace,immediateSale:null}}).acquisitionNet,null);
});
test('monthly bounds round outward on either side of zero',()=>{
  assert.deepEqual(nominalMonthlyAverage(r(10,11),3),r(3,4));
  assert.deepEqual(nominalMonthlyAverage(r(-11,-10),3),r(-4,-3));
  assert.deepEqual(nominalMonthlyAverage(r(-1,1),12),r(-1,1));
  assert.deepEqual(nominalMonthlyAverage(r(120),12),r(10));
});
test('monthly averages reject invalid or absent evidence',()=>{
  for(const months of [0,121,1.5,NaN])assert.equal(nominalMonthlyAverage(r(1),months),null);
  assert.equal(nominalMonthlyAverage(null,12),null);
  assert.equal(nominalMonthlyAverage(r(2,1),12),null);
  assert.equal(nominalMonthlyAverage(r(0,Number.MAX_SAFE_INTEGER+1),12),null);
});
