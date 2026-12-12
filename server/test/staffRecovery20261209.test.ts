import test from 'node:test';
import assert from 'node:assert/strict';
import {staffCount,staffDate,staffPeriod,partialStaffAccounting,uncertainStaffWrite,staffAnalystBreakdownConsistent} from '../../web/src/screens/staffRecovery20261209.ts';
test('staff count rejects negative, fractional and nonnumeric input',()=>{
  for(const x of ['-8','−8','1.5','',null,8])assert.equal(staffCount(x),false);
  for(const x of ['0','123','999999999999999999999'])assert.equal(staffCount(x),true);
});
test('invalid invoice date has explicit unavailable label',()=>{
  assert.equal(staffDate('invalid-date'),'Дата не подтверждена');
  assert.notEqual(staffDate('2026-12-01T12:00:00Z'),'Дата не подтверждена');
});
test('monthly period must have valid increasing dates',()=>{
  assert.equal(staffPeriod({from:'invalid-date',to:'2026-12-01'}),false);
  assert.equal(staffPeriod({from:'2026-12-01',to:'2026-12-01'}),false);
  assert.equal(staffPeriod({from:'2026-12-01',to:'2026-11-01'}),false);
  assert.equal(staffPeriod({from:'2026-11-01',to:'2026-12-01'}),true);
});
test('absent accounting aggregate is partial, zero is real data',()=>{
  const all={platformCredits:'0',platformDebits:'0',platformEntries:'0',clientPaymentEntries:'0',clientRefundEntries:'0'};
  assert.equal(partialStaffAccounting(all),false);
  assert.equal(partialStaffAccounting({...all,platformCredits:null}),true);
  assert.equal(partialStaffAccounting({}),true);
  assert.match(uncertainStaffWrite,/не подтверждён/);
});

test('QA24H-03-19: complete analyst breakdown must exactly equal the total',()=>{
  const valid={orders:'10',completedOrders:'6',unfulfilledOrders:'3',otherOrders:'1'};
  assert.equal(staffAnalystBreakdownConsistent(valid),true);
  assert.equal(staffAnalystBreakdownConsistent({...valid,completedOrders:'15'}),false);
  assert.equal(staffAnalystBreakdownConsistent({...valid,otherOrders:'0'}),false);
  assert.equal(staffAnalystBreakdownConsistent({orders:'0',completedOrders:'0',unfulfilledOrders:'0',otherOrders:'0'}),true);
  assert.equal(staffAnalystBreakdownConsistent({orders:'9007199254740993',completedOrders:'9007199254740992',unfulfilledOrders:'1',otherOrders:'0'}),true);
  assert.equal(staffAnalystBreakdownConsistent({orders:'9007199254740993',completedOrders:'9007199254740992',unfulfilledOrders:'0',otherOrders:'0'}),false);
  assert.equal(staffAnalystBreakdownConsistent({...valid,completedOrders:null}),true);
  assert.equal(staffAnalystBreakdownConsistent({...valid,orders:null}),true);
  assert.equal(staffAnalystBreakdownConsistent({...valid,completedOrders:'-1'}),false);
});
