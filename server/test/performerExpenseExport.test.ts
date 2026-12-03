import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeExpenseExport} from '../../web/src/screens/performerExpenseView.ts';

const period={fromDate:'2026-11-01',untilDate:'2026-12-01'};
const row={spentOn:'2026-11-20',category:'fuel',amountMinor:1250,status:'active',linkedToOrder:false};
const snapshot={...period,version:1,timeZone:'Europe/Moscow',currency:'RUB',complete:false,
  historyTruncated:false,coverage:'self_reported_partial',totalMinor:'1250',items:[row]};

test('expense export validates exact amount and removes unrecognized fields',()=>{
  assert.deepEqual(decodeExpenseExport({...snapshot,items:[{...row,extra:'ignored'}]},period),snapshot);
  assert.equal(decodeExpenseExport({...snapshot,totalMinor:'1251'},period),null);
  assert.equal(decodeExpenseExport({...snapshot,historyTruncated:true},period),null);
  assert.equal(decodeExpenseExport({...snapshot,complete:true},period),null);
});
test('expense export rejects out-of-range and oversized data',()=>{
  assert.equal(decodeExpenseExport({...snapshot,items:[{...row,spentOn:period.untilDate}]},period),null);
  assert.equal(decodeExpenseExport({...snapshot,items:Array.from({length:1001},()=>row)},period),null);
});
test('expense export excludes replaced and voided records from active total',()=>{
  const items=[{...row,status:'replaced'},{...row,status:'voided'}];
  assert.equal(decodeExpenseExport({...snapshot,items,totalMinor:null,coverage:'unknown'},period)?.totalMinor,null);
  assert.equal(decodeExpenseExport({...snapshot,items},period),null);
});
