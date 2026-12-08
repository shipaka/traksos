import test from 'node:test';
import assert from 'node:assert/strict';
import {noticeDestination} from '../../web/src/noticeDestination.ts';
import {createListReturnStore} from '../../web/src/listReturn.ts';

test('notification opens exact booking and insurance policy, without routing other vehicle requests as insurance',()=>{
  assert.equal(noticeDestination({kind:'booking',data:{bookingId:'b-1'}},['client']),'booking/b-1');
  assert.equal(noticeDestination({kind:'vehicle_service',title:'Готовый страховой полис',data:{requestId:'r-1'}},['client']),'insurance/request/r-1');
  assert.equal(noticeDestination({kind:'vehicle_service',title:'Осмотр',data:{requestId:'r-1'}},['client']),null);
  assert.equal(noticeDestination({kind:'booking',data:{bookingId:'../wrong'}},['client']),'booking/..%2Fwrong');
  assert.equal(noticeDestination({kind:'booking',data:{bookingId:'..'}},['client']),null);
});
test('service verification reaches service, not performer; normal order and support routes preserved',()=>{
  assert.equal(noticeDestination({kind:'verification',title:'Сервис проверен'},['service']),'base');
  assert.equal(noticeDestination({kind:'verification',data:{centerId:'s'}},['service','master']),'base');
  assert.equal(noticeDestination({kind:'verification',title:'Проверка не пройдена'},['master']),'work/docs');
  assert.equal(noticeDestination({kind:'verification'},['client']),null);
  assert.equal(noticeDestination({kind:'order',data:{orderId:'o'}},['client']),'order/o');
  assert.equal(noticeDestination({kind:'support',data:{ticketId:'t'}},['client']),'support/t');
});
test('return snapshot only available to original account and role on originating route',()=>{
  const store=createListReturnStore();
  const value={scope:'a:moderator',key:'support-staff',source:'#/moderation',target:'#/support/t',back:'#/moderation/support',row:'support:t',state:{status:'closed',page:2,number:'15'}};
  store.remember(value);
  store.move(value.target);
  assert.equal(store.peek('b:moderator',value.key,value.back),null);
  assert.equal(store.peek('a:admin',value.key,value.back),null);
  assert.equal(store.peek(value.scope,value.key,value.target),null);
  assert.equal(store.back(value.scope,value.target,'#/support'),value.back);
  store.move(value.back);
  assert.deepEqual(store.peek(value.scope,value.key,value.back),value);
  store.consume(value);
  assert.equal(store.peek(value.scope,value.key,value.back),null);
});
test('unrelated route and auth change discard return memory',()=>{
  const store=createListReturnStore();
  const value={scope:'a:courier',key:'courier',source:'#/courier/jobs',target:'#/courier/jobs/1',back:'#/courier/jobs',row:'courier:1',state:{view:'history',page:2}};
  store.remember(value);store.move('#/profile');
  assert.equal(store.peek(value.scope,value.key,value.back),null);
  store.remember(value);store.clear();
  assert.equal(store.peek(value.scope,value.key,value.back),null);
});
