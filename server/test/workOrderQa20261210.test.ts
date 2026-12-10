import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workDraftValidation,canUnlockMiniDeletion} from '../../web/src/screens/workOrderQa20261210.ts';

test('work result never silently drops incomplete expense rows',()=>{
  for(const row of [{name:'Я',amount:50000},{name:'  ',amount:50000},{name:'Расход',amount:null},{name:'Расход',amount:0},{name:'Расход',amount:1.5}]){
    assert.equal(workDraftValidation([row],'solved','').invalidExtras,true);
  }
  assert.equal(workDraftValidation([{name:'Расходники',amount:50000}],'solved','').invalidExtras,false);
  assert.equal(workDraftValidation([],'solved','').invalidExtras,false);
});
test('unfinished outcome requires a trimmed explanation before send',()=>{
  for(const code of ['cause_found','not_found']){
    assert.equal(workDraftValidation([],code,' Нет ').invalidNote,true);
    assert.equal(workDraftValidation([],code,'Проверка питания завершена').invalidNote,false);
  }
  assert.equal(workDraftValidation([],'solved','').invalidNote,false);
});
test('another vehicle cannot unlock uncertain report deletion',()=>{
  const attempt={filter:'vehicle-A',checked:true};
  assert.equal(canUnlockMiniDeletion(attempt,'vehicle-B',true,false,true,''),false);
  assert.equal(canUnlockMiniDeletion({...attempt,checked:false},'vehicle-A',true,false,true,''),false);
  assert.equal(canUnlockMiniDeletion(attempt,'vehicle-A',true,false,true,'503'),false);
  assert.equal(canUnlockMiniDeletion(attempt,'vehicle-A',true,false,true,''),true);
});
