import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMiniFounderPhones,miniFounderEligibility} from '../src/domain/miniFounderEligibility.ts';
// Fictional test fixtures only; never use actual owner numbers in tests.
const fixtures=['+79000000011','+79000000012','+79000000013'];
test('exactly three preassigned slots, independent of activation order',()=>{
  const configured=parseMiniFounderPhones(fixtures.join(','));
  for(const [index,verifiedPhone] of fixtures.entries()){
    assert.deepEqual(miniFounderEligibility({configured,verifiedPhone,activeAccount:true,sandbox:false}),
      {kind:'RESERVED_FOUNDER',slot:index+1,plan:'PROFESSIONAL',term:'LIFETIME'});
  }
  assert.deepEqual(miniFounderEligibility({configured,verifiedPhone:'+79000000014',activeAccount:true,sandbox:false}),{kind:'SUBSCRIPTION_REQUIRED'});
});
test('invalid configuration and unauthorized accounts fail closed',()=>{
  assert.deepEqual(parseMiniFounderPhones(undefined),[]);
  for(const invalid of [fixtures[0],fixtures.concat(fixtures[0]).join(','),[fixtures[0],fixtures[0],fixtures[2]].join(','),[fixtures[0],fixtures[1],'123'].join(',')])
    assert.throws(()=>parseMiniFounderPhones(invalid),/exactly three/);
  const input={configured:fixtures,verifiedPhone:fixtures[0],activeAccount:true,sandbox:false};
  for(const patch of [{verifiedPhone:null},{activeAccount:false},{sandbox:true},{configured:[]},{configured:[fixtures[0],fixtures[0],fixtures[2]]}])
    assert.equal(miniFounderEligibility({...input,...patch}).kind,'SUBSCRIPTION_REQUIRED');
});
