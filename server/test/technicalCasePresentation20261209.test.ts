import test from 'node:test';
import assert from 'node:assert/strict';
import {caseSearchTerm,caseIdentityLabel,caseFormErrors,caseSubmissionReceipt,caseReviewReceipt} from '../../web/src/screens/technicalCasePresentation20261209.ts';
test('technical case metadata includes independent code, ECU and year',()=>{
  assert.equal(caseIdentityLabel({code:'SPN 100',ecu:'MID 136',production_year:2014}),'Код SPN 100 · Блок MID 136 · 2014 г.');
  assert.equal(caseSearchTerm('  Volvo  '),'Volvo');
  assert.equal(caseSearchTerm('x'.repeat(100)).length,80);
});
test('case form rejects blank make and invalid production years',()=>{
  assert.ok(caseFormErrors(' \u200b ','1979').make);
  assert.ok(caseFormErrors('Volvo','1979').year);
  assert.deepEqual(caseFormErrors('Volvo','1980'),{make:'',year:''});
  assert.deepEqual(caseFormErrors('Volvo',''),{make:'',year:''});
});
test('submission success requires exact pending receipt',()=>{
  assert.equal(caseSubmissionReceipt({}),false);
  assert.equal(caseSubmissionReceipt({id:'42',reviewState:'pending',published:false}),true);
  assert.equal(caseSubmissionReceipt({id:'42',reviewState:'pending',published:true}),false);
  assert.equal(caseSubmissionReceipt({id:42,reviewState:'pending',published:false}),false);
});
test('decision receipt must match case and intended outcome',()=>{
  assert.equal(caseReviewReceipt({id:'42',review_state:'approved'},'42',true),true);
  assert.equal(caseReviewReceipt({id:'42',review_state:'rejected'},'42',true),false);
  assert.equal(caseReviewReceipt({id:'43',review_state:'approved'},'42',true),false);
});
