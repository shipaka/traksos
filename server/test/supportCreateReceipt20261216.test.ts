import {test} from 'node:test';
import assert from 'node:assert/strict';
import {beginSupportCreate,confirmedSupportCreate} from '../../web/src/screens/supportCreateReceipt20261216.ts';
const key='3a333333-3333-4333-8333-333333333333',id='5a555555-5555-4555-8555-555555555555';
test('standalone pending request preserves topic, trimmed body and original UUID',()=>{
 const pending=beginSupportCreate('Другое','  Проверка связи  ',()=>key.toUpperCase());
 assert.deepEqual(pending,{topic:'Другое',text:'Проверка связи',createKey:key});
 for(const [topic,body] of [['x','Описание'],['x'.repeat(81),'Описание'],['Другое','  '],['Другое','x'.repeat(2001)]])
  assert.throws(()=>beginSupportCreate(topic,body,()=>key));
 assert.throws(()=>beginSupportCreate('Другое','Описание',()=> 'bad'));
});
test('only exact create receipt confirms standalone ticket',()=>{
 const pending=beginSupportCreate('Другое','Описание',()=>key);
 const receipt={id,status:'open',replayed:false,createReceipt:{ticketId:id,createKey:key}};
 assert.equal(confirmedSupportCreate(receipt,pending),id);
 assert.equal(confirmedSupportCreate({...receipt,status:'closed',replayed:true},pending),id);
 for(const raw of [null,{}, {id},{...receipt,status:'unknown'},{...receipt,replayed:undefined},
  {...receipt,id:'bad'},{...receipt,createReceipt:undefined},{...receipt,createReceipt:{ticketId:key,createKey:key}},
  {...receipt,createReceipt:{ticketId:id,createKey:id}}])
  assert.equal(confirmedSupportCreate(raw,pending),null);
});
