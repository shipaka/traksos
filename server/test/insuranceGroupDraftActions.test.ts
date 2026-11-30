import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeDraftReply,freezeDraft,validDraftSelection,validGarageChoices} from '../../web/src/screens/insuranceGroupDraftActions.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const choices=[{id:id(1),label:'Тягач'},{id:id(2),label:'Полуприцеп'}];
test('selection requires current unique garage IDs and explicit valid limit',()=>{
  assert.equal(validGarageChoices(choices,0),false);
  assert.equal(validGarageChoices([...choices,choices[0]],2),false);
  for(const selection of [[],[id(9)],[id(1),id(1)],[id(1),id(2)]]){
    assert.equal(validDraftSelection(choices,selection,1),false);
  }
  assert.equal(validDraftSelection(choices,[id(2),id(1)],2),true);
  assert.equal(validDraftSelection(choices.slice(0,1),[id(2)],2),false);
});
test('payload freezes exact ordered membership and stable retry key',()=>{
  const selected=[id(2),id(1)];
  const payload=freezeDraft(choices,selected,2,id(3))!;
  selected.reverse();selected.pop();
  assert.deepEqual(payload,{retryKey:id(3),vehicleIds:[id(2),id(1)]});
  assert.ok(Object.isFrozen(payload)&&Object.isFrozen(payload.vehicleIds));
  assert.equal(freezeDraft(choices,[id(1)],2,'not-a-uuid'),null);
});
test('only matching draft acknowledgement unlocks next phase',()=>{
  const payload=freezeDraft(choices,[id(2),id(1)],2,id(3))!;
  const reply={id:id(4),state:'draft',vehicleIds:[id(2),id(1)],replayed:false,createdAt:'2026-11-30T05:00:00.000Z'};
  assert.deepEqual(decodeDraftReply(reply,payload),reply);
  assert.deepEqual(decodeDraftReply({...reply,replayed:true},payload),{...reply,replayed:true});
  for(const invalid of [null,{...reply,id:'javascript:alert(1)'},{...reply,state:'paid'},
    {...reply,vehicleIds:[id(1),id(2)]},{...reply,vehicleIds:[id(2)]},
    {...reply,createdAt:'invalid'},{...reply,replayed:undefined}]){
    assert.equal(decodeDraftReply(invalid,payload),null);
  }
});
