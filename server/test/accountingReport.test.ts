import test from 'node:test';
import assert from 'node:assert/strict';
import {bankEntry,net,reportCsv,type AccountingRow} from '../src/domain/accountingReport.ts';
const row: AccountingRow={source:'1',number:'REF-01',date:'2026-01-02T10:00:00Z',kind:'receipt',method:'invoice',amount:'9900',settled:'2026-01-03T10:00:00Z',document:null};
test('only statement entries, not other channels or invoices',()=>{
  const excluded:AccountingRow[]=[...['cash','online','other','transfer'].map(method=>({...row,method})),
    {...row,settled:null},{...row,kind:'invoice'}];
  assert.ok(excluded.every(r=>!bankEntry(r)));
  assert.equal(reportCsv(excluded,true).includes('REF-01'),false);
  assert.equal(reportCsv([row],true).includes('REF-01'),true);
});
test('refunds are signed once and unsatisfied invoices never increase receipts',()=>{
  assert.equal(net([row,{...row,kind:'refund',amount:'900'},{...row,kind:'invoice'}]),'9000');
  assert.equal(net([]),'0');
  assert.equal(net([{...row,amount:'9007199254740993'}]),'9007199254740993');
});
test('spreadsheet cells cannot introduce formulas or extra columns',()=>{
  const csv=reportCsv([{...row,number:' =1;"x"\n'}],false);
  assert.ok(csv.includes("\u0022' =1;\u0022\u0022x\u0022\u0022 "));
  assert.equal(csv.split('\r\n').length,3);
});
