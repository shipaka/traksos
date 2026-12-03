import {test} from 'node:test';
import assert from 'node:assert/strict';
import {staffLedgerDailyBars} from '../../web/src/screens/platformStaffLedgerChart.ts';
import type {DailyLedgerRow} from '../../web/src/screens/platformStaffLedgerDailyView.ts';
const rows=(values:string[]):DailyLedgerRow[]=>values.map((platformNet,i)=>({day:'2026-12-'+String(i+1).padStart(2,'0'),entries:'1',positive:'0',negative:'0',net:'0',platformNet}));
test('signed daily chart uses one symmetric scale and an exact zero baseline',()=>{
  const chart=staffLedgerDailyBars(rows(['100','-50','0','50']),100);
  assert.equal(chart.max,'100');
  assert.deepEqual(chart.bars.map(b=>[b.direction,b.height]),[['positive',100],['negative',50],['zero',0],['positive',50]]);
});
test('huge minor-unit amounts retain exact labels and tiny values stay visible',()=>{
  const chart=staffLedgerDailyBars(rows(['100000000000000000000000000001','-1','1']),70);
  assert.equal(chart.max,'100000000000000000000000000001');
  assert.deepEqual(chart.bars.map(b=>b.height),[70,1,1]);
  assert.equal(chart.bars[1].value,'-1');
});
test('negative maximum defines the same scale for positive and negative values',()=>{
  const chart=staffLedgerDailyBars(rows(['-1000','500']),80);
  assert.deepEqual(chart.bars.map(b=>b.height),[80,40]);
});
test('zero or empty data does not divide by zero or fabricate bars',()=>{
  const chart=staffLedgerDailyBars(rows(['0','0']));
  assert.equal(chart.max,'0');assert.deepEqual(chart.bars.map(b=>b.height),[0,0]);
  assert.deepEqual(staffLedgerDailyBars([]).bars,[]);
  for(const n of [0,-1,201,1.5,NaN])assert.throws(()=>staffLedgerDailyBars([],n));
});
