import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingQueueSnapshot} from '../../web/src/screens/partnerQueueRefresh20261211.ts';

const data={items:[{id:'one'}]};
const settled={key:'a:1',scope:'a',data};
test('partner queue refresh retains same-scope rows only while a new read is pending',()=>{
  assert.equal(pendingQueueSnapshot(settled,'a','a:2'),data);
  assert.equal(pendingQueueSnapshot(settled,'a','a:1'),null);
  assert.equal(pendingQueueSnapshot(settled,'b','b:2'),null);
  assert.equal(pendingQueueSnapshot(null,'a','a:2'),null);
});
test('partner queue refresh never recovers a rejected snapshot',()=>{
  const rejected={key:'a:2',scope:'a',data:null};
  assert.equal(pendingQueueSnapshot(rejected,'a','a:2'),null);
  assert.equal(pendingQueueSnapshot(rejected,'a','a:3'),null);
});
