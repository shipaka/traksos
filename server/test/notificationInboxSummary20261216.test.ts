import test from 'node:test';
import assert from 'node:assert/strict';
import {applyInboxSnapshot,initialInbox} from '../../web/src/notificationInboxSummary20261216.ts';
const notice=(id:number,read_at:string|null=null)=>({id,read_at,title:'Not consumed'});
test('the first inbox load and count-only replies never announce arriving mail',()=>{
  let state=applyInboxSnapshot(initialInbox,{unread:4},false);
  assert.equal(state.count,4);
  assert.equal(state.initialized,false);
  state=applyInboxSnapshot(state,{unread:4,items:[notice(70)]},false);
  assert.deepEqual(state,{count:4,latest:70,initialized:true,delivered:false});
  assert.equal(applyInboxSnapshot(state,{unread:5,items:[notice(70)]},false).delivered,false);
  assert.equal(applyInboxSnapshot(state,{unread:5,items:[notice(69)]},false).latest,70);
});
test('new unread identity announces only outside the inbox; stale snapshots cannot retrigger it',()=>{
  let state=applyInboxSnapshot(initialInbox,{unread:0,items:[]},false);
  state=applyInboxSnapshot(state,{unread:1,items:[notice(71)]},false);
  assert.deepEqual(state,{count:1,latest:71,initialized:true,delivered:true});
  state=applyInboxSnapshot(state,{unread:1,items:[notice(71)]},true);
  assert.equal(state.delivered,false);
  assert.equal(applyInboxSnapshot(state,{unread:1,items:[notice(71)]},false).delivered,false);
  assert.equal(applyInboxSnapshot(state,{unread:1,items:[notice(72,'now')]},false).delivered,false);
  assert.equal(applyInboxSnapshot(state,{unread:0,items:[notice(72)]},false).latest,71);
  assert.equal(applyInboxSnapshot(state,{unread:1,items:[notice(72)]},false).delivered,true);
  assert.equal(applyInboxSnapshot(state,{unread:-1,items:[notice(73)]},false),state);
  assert.equal(applyInboxSnapshot(state,{unread:1,items:[notice(73)]},true).delivered,false);
});
