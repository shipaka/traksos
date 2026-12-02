import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hub } from '../src/realtime/hub.ts';
import { chatHintMode, projectChatHint } from '../src/realtime/chatHint.ts';

const orderId='d39d2600-f992-4d2d-99d8-04df29affc0a';
const chat={type:'chat',message:{order_id:orderId,id:'m1',body:'private text',sender_name:'private name',attachment:'private URL'}};

test('explicit capability only; duplicate or unknown capability fails closed',()=>{
  assert.equal(chatHintMode(new URLSearchParams()),false);
  assert.equal(chatHintMode(new URLSearchParams('hints=1')),true);
  for(const query of ['hints=','hints=0','hints=2','hints=1&hints=1','hints=1&hints=0'])
    assert.equal(chatHintMode(new URLSearchParams(query)),null);
});

test('chat projection copies only canonical order ID',()=>{
  assert.deepEqual(projectChatHint(chat),{type:'chat_hint',orderId});
  assert.equal(chat.message.body,'private text');
  for(const message of [null,[],{}, {order_id:'private text'}, {order_id:1}])
    assert.equal(projectChatHint({type:'chat',message}),null);
});

test('same account can have legacy and hint sockets without cross-capability leakage',()=>{
  const hub=new Hub();
  const old:unknown[]=[],modern:unknown[]=[],unrelated:unknown[]=[];
  hub.add('user',{readyState:1,send:s=>old.push(JSON.parse(s))});
  hub.add('user',{readyState:1,send:s=>modern.push(JSON.parse(s))},true);
  hub.add('other',{readyState:1,send:s=>unrelated.push(JSON.parse(s))},true);
  hub.send(['user','user'],chat);
  assert.deepEqual(old,[chat]);
  assert.deepEqual(modern,[{type:'chat_hint',orderId}]);
  assert.deepEqual(unrelated,[]);
});

test('invalid chat is not delivered to opted-in socket; other event contracts remain unchanged',()=>{
  const hub=new Hub(),old:unknown[]=[],modern:unknown[]=[];
  hub.add('user',{readyState:1,send:s=>old.push(JSON.parse(s))});
  hub.add('user',{readyState:1,send:s=>modern.push(JSON.parse(s))},true);
  const invalid={type:'chat',message:{body:'private'}};
  const location={type:'performer_location',orderId,lat:50,lng:20};
  hub.send(['user'],invalid);
  hub.send(['user'],location);
  assert.deepEqual(old,[invalid,location]);
  assert.deepEqual(modern,[location]);
});
