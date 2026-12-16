import {test} from 'node:test';
import assert from 'node:assert/strict';
import {beginSupportMessage,confirmsSupportMessage} from '../../web/src/screens/supportMessageReceipt20261216.ts';
const key='1a111111-1111-4111-8111-111111111111';
test('pending support message preserves the original body and key',()=>{
 const pending=beginSupportMessage('  Сообщение  ',()=>key.toUpperCase());
 assert.deepEqual(pending,{body:'  Сообщение  ',requestKey:key});
 for(const body of ['   ','x'.repeat(2001)])assert.throws(()=>beginSupportMessage(body,()=>key));
 assert.throws(()=>beginSupportMessage('Сообщение',()=> 'invalid'));
});
test('only exact keyed receipt confirms an open or closed thread',()=>{
 const pending=beginSupportMessage('Сообщение',()=>key);
 const receipt={id:'ticket-A',status:'open',messageRequestKeys:true,messageReceipt:{ticketId:'ticket-A',requestKey:key}};
 assert.equal(confirmsSupportMessage(receipt,'ticket-A',pending),true);
 assert.equal(confirmsSupportMessage({...receipt,status:'closed'},'ticket-A',pending),true);
 for(const raw of [null,{}, {...receipt,messageReceipt:undefined},{...receipt,messageRequestKeys:false},
  {...receipt,id:'ticket-B'},{...receipt,status:'unknown'},{...receipt,messageReceipt:{ticketId:'ticket-B',requestKey:key}},
  {...receipt,messageReceipt:{ticketId:'ticket-A',requestKey:'other'}}])
  assert.equal(confirmsSupportMessage(raw,'ticket-A',pending),false);
});
