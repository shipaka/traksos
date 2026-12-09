import test from 'node:test';
import assert from 'node:assert/strict';
import {attention,type LiveOrder} from '../../web/src/screens/dispatcherAttention20261124.ts';
const now=Date.parse('2026-12-08T12:00:00Z');
const order:LiveOrder={id:'a',number:99101,service:'tow',status:'searching',is_sos:false,created_at:'2026-12-08T08:00:00Z',events:[]};
test('old creation does not impersonate search; known stage time survives latest event window',()=>{
  assert.equal(attention(order,now),null);
  assert.equal(attention({...order,dispatch_started_at:'2026-12-08T11:58:00Z'},now),null);
  assert.equal(attention({...order,dispatch_started_at:'2026-12-08T11:40:00Z'},now),'Долго ищем исполнителя');
  assert.equal(attention({...order,status:'accepted',accepted_at:'2026-12-08T11:30:00Z',events:Array.from({length:5},()=>({type:'message',at:'2026-12-08T11:59:00Z'}))},now),'Нет отметки выезда');
  assert.equal(attention({...order,status:'awaiting_owner',owner_approval_at:'2026-12-08T11:40:00Z'},now),'Ожидается решение владельца');
});
test('recent SOS search and unknown stage do not produce false overdue alerts',()=>{
  assert.equal(attention({...order,is_sos:true,dispatch_started_at:'2026-12-08T11:58:01Z'},now),null);
  assert.equal(attention({...order,is_sos:true,dispatch_started_at:'2026-12-08T11:57:00Z'},now),'Долго ищем исполнителя');
  assert.equal(attention({...order,status:'accepted'},now),null);
});
