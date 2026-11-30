import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canLeaveInsuranceDraft,canLeaveInsuranceGroup,freezeDraft} from '../../web/src/screens/insuranceGroupDraftActions.ts';
const id='00000000-0000-4000-8000-000000000001',key='00000000-0000-4000-8000-000000000002';
test('back is blocked while draft creation is pending or confirmed',()=>{
  const pending=freezeDraft([{id,label:'Тягач'}],[id],1,key)!;
  assert.equal(canLeaveInsuranceDraft(false,null,false),true);
  assert.equal(canLeaveInsuranceDraft(true,null,false),false);
  assert.equal(canLeaveInsuranceDraft(false,pending,false),false);
  assert.equal(canLeaveInsuranceDraft(false,null,true),false);
});
test('leave a saved group only after closing the selected item and settling requests',()=>{
  assert.equal(canLeaveInsuranceGroup(null,false,false,false),true);
  assert.equal(canLeaveInsuranceGroup(id,false,false,false),false);
  assert.equal(canLeaveInsuranceGroup(null,true,false,false),false);
  assert.equal(canLeaveInsuranceGroup(null,false,true,false),false);
  assert.equal(canLeaveInsuranceGroup(null,false,false,true),false);
});
