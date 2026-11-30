import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindingPath,decodeBinding,type DetailScope } from '../../web/src/screens/towServiceHandoffBindingView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const s:DetailScope={accountId:id(1),source:'order',role:'client',id:id(2)};
const b={towOrderId:id(2),bookingId:id(3),centerId:id(4),centerName:'СТО',centerAddress:'Адрес'};
test('only exact detail and explicitly authorized role can produce a binding path',()=>{
  assert.equal(bindingPath(s),'/api/orders/'+id(2)+'/tow-handoff-binding/client');
  assert.equal(bindingPath({...s,source:'booking',role:'service',id:id(3)}),'/api/bookings/'+id(3)+'/tow-handoff-binding/service');
  assert.throws(()=>bindingPath({...s,role:'service'}));
  assert.throws(()=>bindingPath({...s,source:'booking',role:'tow'}));
  assert.throws(()=>bindingPath({...s,id:'../admin'}));
  assert.throws(()=>bindingPath({...s,accountId:'guest'}));
});
test('positive minimal response only enables corresponding detail',()=>{
  assert.deepEqual(decodeBinding(b,s),b);
  assert.deepEqual(decodeBinding(b,{...s,source:'booking',id:id(3)}),b);
  assert.equal(decodeBinding(null,s),null);
  for(const v of [undefined,{},[],{...b,phone:'private'},{...b,towOrderId:id(9)},
    {...b,bookingId:b.towOrderId},{...b,centerName:''},{...b,centerAddress:' '.repeat(4)}])
    assert.throws(()=>decodeBinding(v,s));
  assert.throws(()=>decodeBinding(b,{...s,source:'booking',id:id(7)}));
});
