import assert from 'node:assert/strict';
import test from 'node:test';
import {replaceCustomerParts,reviewCustomerPart,currentCustomerPartReviews,normalizeCustomerParts,type PartBinding} from '../src/domain/customerSuppliedParts.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const b:PartBinding={orderId:id(1),clientId:id(2),vehicleId:id(3)};
const part={id:id(4),name:'  Фильтр ',article:'  A-123 ',quantity:2,condition:'unknown',photoIds:[id(5)]};
const a={performerId:id(6),epoch:id(7)};
const d={partId:part.id,decision:'compatible',note:null};
const initial=()=>replaceCustomerParts(b,null,0,[part],100);
test('customer list normalizes without creating a price or approval',()=>{
  const s=initial();
  assert.equal(s.items[0].name,'Фильтр');
  assert.equal(s.items[0].article,'A-123');
  assert.equal(s.items[0].quantity,2);
  assert.deepEqual(s.reviews,[]);
  assert.equal(s.assignment,null);
  assert.equal('price' in s.items[0],false);
});
test('reject money, invalid quantities, duplicate IDs and malformed photos',()=>{
  for(const quantity of [0,-1,1.5,NaN,10001,'2'])assert.throws(()=>normalizeCustomerParts([{...part,quantity}]),/invalid_quantity/);
  assert.throws(()=>normalizeCustomerParts([{...part,price:100}]),/invalid_fields/);
  assert.throws(()=>normalizeCustomerParts([part,part]),/duplicate_part/);
  assert.throws(()=>normalizeCustomerParts([{...part,photoIds:['other']}]),/invalid_id/);
  assert.throws(()=>normalizeCustomerParts([{...part,photoIds:[id(5),id(5)]}]),/duplicate_photo/);
  assert.throws(()=>normalizeCustomerParts([{...part,condition:'guaranteed'}]),/invalid_condition/);
});
test('only assigned performer can issue an advisory decision for an existing row',()=>{
  const s=initial();
  assert.throws(()=>reviewCustomerPart(b,s,1,a,id(8),d,110),/performer_mismatch/);
  assert.throws(()=>reviewCustomerPart(b,s,1,a,a.performerId,{...d,partId:id(9)},110),/unknown_part/);
  assert.throws(()=>reviewCustomerPart(b,s,1,a,a.performerId,{...d,price:100},110),/invalid_fields/);
  const r=reviewCustomerPart(b,s,1,a,a.performerId,d,110);
  assert.equal(r.revision,2);
  assert.equal(r.listRevision,1);
  assert.equal(currentCustomerPartReviews(b,r,a)[0].decision,'compatible');
  assert.deepEqual(s.reviews,[]);
});
test('new list revision clears prior decisions including reused part IDs',()=>{
  const r=reviewCustomerPart(b,initial(),1,a,a.performerId,d,110);
  const updated=replaceCustomerParts(b,r,2,[{...part,quantity:3}],120);
  assert.equal(updated.listRevision,3);
  assert.deepEqual(currentCustomerPartReviews(b,updated,a),[]);
  assert.throws(()=>reviewCustomerPart(b,updated,2,a,a.performerId,d,130),/revision_conflict/);
  assert.deepEqual(replaceCustomerParts(b,updated,3,[],140).items,[]);
});
test('reassignment or return with a new epoch cannot reuse earlier decisions',()=>{
  const second={...part,id:id(10)};
  const s=replaceCustomerParts(b,null,0,[part,second],100);
  const r=reviewCustomerPart(b,s,1,a,a.performerId,d,110);
  const next={performerId:a.performerId,epoch:id(11)};
  assert.deepEqual(currentCustomerPartReviews(b,r,next),[]);
  assert.deepEqual(currentCustomerPartReviews(b,r,null),[]);
  assert.deepEqual(currentCustomerPartReviews(b,r,{performerId:id(12),epoch:id(13)}),[]);
  const fresh=reviewCustomerPart(b,r,2,next,next.performerId,{...d,partId:second.id,decision:'inspection_required'},120);
  assert.deepEqual(fresh.reviews.map(x=>x.partId),[second.id]);
});
test('reject stale revisions, scope substitution and backward time',()=>{
  const s=initial();
  assert.throws(()=>replaceCustomerParts(b,s,0,[part],110),/revision_conflict/);
  assert.throws(()=>reviewCustomerPart(b,s,1,a,a.performerId,d,99),/invalid_clock/);
  for(const field of ['orderId','clientId','vehicleId'] as const){
    const changed={...b,[field]:id(20)};
    assert.throws(()=>replaceCustomerParts(changed,s,1,[part],110),/binding_conflict/);
    assert.throws(()=>currentCustomerPartReviews(changed,s,a),/binding_conflict/);
  }
});
test('partial review preserves only same-epoch decisions and replacement does not duplicate rows',()=>{
  const second={...part,id:id(10)};
  const s=replaceCustomerParts(b,null,0,[part,second],100);
  const r=reviewCustomerPart(b,s,1,a,a.performerId,d,110);
  const q=reviewCustomerPart(b,r,2,a,a.performerId,{...d,partId:second.id,decision:'incompatible'},120);
  const z=reviewCustomerPart(b,q,3,a,a.performerId,{...d,decision:'inspection_required'},130);
  assert.equal(z.reviews.length,2);
  assert.equal(z.reviews.find(x=>x.partId===part.id)?.decision,'inspection_required');
  assert.equal(q.reviews.find(x=>x.partId===part.id)?.decision,'compatible');
});
