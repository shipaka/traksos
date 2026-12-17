import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readPendingCheckout,writePendingCheckout,clearPendingCheckout,checkoutFingerprint,newCheckoutKey,matchingReceipt,sameReceiptCart,pendingStorageKey,mayCorrectNewCheckout} from '../src/shopCheckoutRecovery.ts';

const id='00000000-0000-4000-8000-000000000001',item='00000000-0000-4000-8000-000000000002';
const pending={key:'shop-'+'a'.repeat(32),fingerprint:'b'.repeat(64)};
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
test('opaque pending identity is account-scoped, survives reread and only matching key clears it',()=>{
 const s=memory();writePendingCheckout(s,'alice',pending);
 assert.deepEqual(readPendingCheckout(s,'alice'),pending);
 assert.equal(readPendingCheckout(s,'bob'),null);
 clearPendingCheckout(s,'alice','shop-'+'c'.repeat(32));
 assert.deepEqual(readPendingCheckout(s,'alice'),pending);
 clearPendingCheckout(s,'alice',pending.key);
 assert.equal(readPendingCheckout(s,'alice'),null);
 s.setItem(pendingStorageKey('alice'),JSON.stringify({key:'bad'}));
 assert.throws(()=>readPendingCheckout(s,'alice'));
});
test('receipt verifies key and order status, cart matching is exact',()=>{
 const order={id,status:'cancelled',items:[{productId:item,qty:2}]};
 assert.equal(matchingReceipt({requestKey:'other',order},pending.key),null);
 assert.equal(matchingReceipt({requestKey:pending.key,order:{...order,status:'unknown'}},pending.key),null);
 const receipt=matchingReceipt({requestKey:pending.key,order},pending.key);
 assert.equal(receipt.id,id);assert.equal(receipt.status,'cancelled');
 assert.ok(sameReceiptCart(receipt.items,{[item]:2}));
 assert.ok(!sameReceiptCart(receipt.items,{[item]:3}));
 assert.ok(!sameReceiptCart(receipt.items,{[item]:2,[id]:1}));
});
test('fingerprint ignores order of items but protects changes to destination and quantities',async()=>{
 const p={items:[{productId:item,qty:2},{productId:id,qty:1}],delivery:'pickup',address:null,orderId:null,payment:'on_receipt',comment:null,vehicleId:null,garageTrailerId:null};
 assert.equal(await checkoutFingerprint(p),await checkoutFingerprint({...p,items:[...p.items].reverse()}));
 assert.notEqual(await checkoutFingerprint(p),await checkoutFingerprint({...p,vehicleId:id}));
 assert.notEqual(await checkoutFingerprint(p),await checkoutFingerprint({...p,items:[{productId:item,qty:3}]}));
 assert.match(newCheckoutKey(),/^shop-[0-9a-f]{32}$/);
});

test('only the known pre-write response on a first send unlocks the form',()=>{
 const badDelivery=Object.assign(new Error('Delivery unavailable'),{status:400,code:'bad_delivery'});
 assert.equal(mayCorrectNewCheckout(false,badDelivery),true);
 assert.equal(mayCorrectNewCheckout(true,badDelivery),false,'a previous ambiguous send retains ownership of its key');
 for(const [status,code] of [[404,'not_found'],[503,'bad_delivery'],[400,'unknown'],[409,'idempotency_conflict'],[0,'network']]){
  assert.equal(mayCorrectNewCheckout(false,Object.assign(new Error('HTTP'),{status,code})),false);
 }
 assert.equal(mayCorrectNewCheckout(false,{status:400,code:'bad_delivery'}),false);
});
