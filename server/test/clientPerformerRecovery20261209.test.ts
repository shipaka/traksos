import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeCollaborators,previousCallService,confirmedCollaborator} from '../../web/src/screens/clientPerformerRecovery20261209.ts';
test('consultation does not silently become electrical call',()=>{
  assert.equal(previousCallService({id:'m',last_service:'consult'}),null);
  assert.equal(previousCallService({id:'m',last_service:'unknown'}),null);
  assert.equal(previousCallService({id:'m',last_service:'air'}),'air');
  assert.equal(previousCallService({id:'t',kind:'tow'}),'tow');
});
test('malformed response fails locally rather than exposing partial list',()=>{
  for(const value of [{items:[]},[null],[{id:'m',rating:'bad'}],[{id:'m',pref:'unknown'}]])assert.throws(()=>decodeCollaborators(value));
  assert.deepEqual(decodeCollaborators([]),[]);
});
test('preference is only confirmed by fresh visible collaborator',()=>{
  assert.equal(confirmedCollaborator(null,'m'),undefined);
  assert.equal(confirmedCollaborator([{id:'m',pref:'hide'}],'m'),undefined);
  assert.equal(confirmedCollaborator([{id:'m',pref:'fav'}],'m')?.id,'m');
});
