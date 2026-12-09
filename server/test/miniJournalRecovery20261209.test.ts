import test from 'node:test';
import assert from 'node:assert/strict';
import {miniFilterState,mergeMiniPage,miniHistoryStatus} from '../../web/src/screens/miniJournalRecovery20261209.ts';
test('unverified vehicle filter never falls through to all reports',()=>{
 const v=[{id:'truck'}],t=[{id:'trailer'}];
 assert.equal(miniFilterState('missing',v,t,false),'checking');
 assert.equal(miniFilterState('missing',v,t,true),'unavailable');
 assert.equal(miniFilterState('truck',v,t,true),'confirmed');
 assert.equal(miniFilterState('trailer-trailer',v,t,true),'confirmed');
 assert.equal(miniFilterState('',[],[],false),'all');
});
test('pagination appends without duplicate rows and first page replaces',()=>{
 const a=[{id:'a'}],b=[{id:'a'},{id:'b'},{id:'b'}];
 assert.deepEqual(mergeMiniPage(a,b,true),[{id:'a'},{id:'b'}]);
 assert.deepEqual(mergeMiniPage(a,[{id:'b'}],false),[{id:'b'}]);
});
test('history error and loading never masquerade as empty',()=>{
 assert.equal(miniHistoryStatus(false,'503',false,0),'error');
 assert.equal(miniHistoryStatus(true,'',false,0),'loading');
 assert.equal(miniHistoryStatus(false,'',false,0),'idle');
 assert.equal(miniHistoryStatus(false,'',true,0),'empty');
 assert.equal(miniHistoryStatus(false,'',true,1),'ready');
});
