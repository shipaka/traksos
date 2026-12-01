import assert from 'node:assert/strict';
import test from 'node:test';
import {publishRelease,acknowledgeRelease,normalizeReleaseItems,type ReleaseBinding,type ReleaseItem} from '../src/domain/stoReleaseRecommendations.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const b:ReleaseBinding={bookingId:id(1),centerId:id(2),vehicleId:id(3),clientId:id(4),stationOwnerId:id(5)};
const item:ReleaseItem={id:id(6),description:' Проверить состояние подвески ',urgency:'inspection_required',unitRef:null,defectRef:null};

test('publish advisory snapshot and acknowledge exact revision without changing advice',()=>{
  const a=publishRelease(b,null,0,[item],100);
  assert.equal(a.revision,1);
  assert.equal(a.items[0].description,item.description.trim());
  assert.equal(a.acknowledgedAtMs,null);
  const c=acknowledgeRelease(b,a,1,120);
  assert.equal(c.revision,2);
  assert.equal(c.acknowledgedAtMs,120);
  assert.deepEqual(c.items,a.items);
  assert.equal(a.acknowledgedAtMs,null);
});
test('new publication invalidates earlier acknowledgement',()=>{
  const a=acknowledgeRelease(b,publishRelease(b,null,0,[item],100),1,120);
  const next=publishRelease(b,a,2,[{...item,urgency:'planned'}],150);
  assert.equal(next.revision,3);
  assert.equal(next.acknowledgedAtMs,null);
  assert.throws(()=>acknowledgeRelease(b,next,2,160),/revision_conflict/);
});
test('different booking, owner or vehicle cannot reuse old snapshot',()=>{
  const a=publishRelease(b,null,0,[item],100);
  for(const field of ['vehicleId','clientId','stationOwnerId','bookingId','centerId'] as const){
    const changed={...b,[field]:id(20)};
    assert.throws(()=>publishRelease(changed,a,1,[item],120),/binding_conflict/);
    assert.throws(()=>acknowledgeRelease(changed,a,1,120),/binding_conflict/);
  }
});
test('reject duplicates, money fields and invalid references',()=>{
  assert.throws(()=>normalizeReleaseItems([item,item]),/invalid_item_id/);
  assert.throws(()=>normalizeReleaseItems([{...item,amount:10} as ReleaseItem]),/invalid_recommendation/);
  assert.throws(()=>normalizeReleaseItems([{...item,defectRef:'fake'}]),/invalid_defect/);
  assert.throws(()=>normalizeReleaseItems([{...item,description:'   '}]),/invalid_description/);
});
test('duplicate acknowledgement and backwards clock do not alter history',()=>{
  const a=publishRelease(b,null,0,[item],100);
  assert.throws(()=>acknowledgeRelease(b,a,1,99),/invalid_clock/);
  const c=acknowledgeRelease(b,a,1,101);
  assert.throws(()=>acknowledgeRelease(b,c,2,102),/already_acknowledged/);
});
