import test from 'node:test';
import assert from 'node:assert/strict';
import { TECHBASE_CATALOG, techBaseDirectoryForRoles, techBaseIllustratedVersionForRoles, techBaseDtcLinkCandidates, techBaseModelReferencesForOrder } from '../src/domain/techbase.ts';

const id='maz-dch8167-1-can-reference';
test('MAZ DCH8167 functional map remains one component reference without vehicle fitment',()=>{
  const records=TECHBASE_CATALOG.filter(d=>d.id===id);
  assert.equal(records.length,1);
  const d=records[0];
  assert.equal(d.audience,'master');
  assert.equal(d.kind,'component');
  assert.equal(d.vehicleMake,null);
  assert.equal(d.applicability,'component');
  assert.equal(d.modelYearFrom,undefined);
  assert.equal(d.modelYearTo,undefined);
  assert.ok(d.warning.includes('не подтверждены'));
  const m=d.illustratedMaterial!;
  assert.equal(m.version,'r1');
  assert.ok(m.caption.includes('Не заводская схема'));
  assert.equal(m.path.length,3);
  assert.ok(m.path.every(x=>x.length<=38));
  assert.ok(m.caption.length<=250);
  assert.ok(Object.values(m.notes!).every(x=>x.length<=350));
  assert.equal(m.relatedDtc,undefined);
  assert.equal(m.part,undefined);
  assert.equal(m.orderReferenceServices,undefined);
});

test('MAZ functional map is discoverable only with master permission and exact revision',()=>{
  for(const role of ['master','service','admin','moderator']){
    const d=techBaseDirectoryForRoles([role],'master').find(d=>d.id===id);
    assert.ok(d);
    assert.deepEqual((d as {illustratedRef?:unknown}).illustratedRef,{id,version:'r1'});
    assert.equal(Object.hasOwn(d,'illustratedMaterial'),false);
    const m=techBaseIllustratedVersionForRoles([role],'master',id,'r1');
    assert.ok(m);
    assert.equal(m.illustratedMaterial.status,'approved');
    assert.ok(m.illustratedMaterial.notes?.signal.includes('CAN-ID'));
    assert.equal(techBaseIllustratedVersionForRoles([role],'master',id,'r2'),null);
    assert.equal(techBaseIllustratedVersionForRoles([role],'driver',id,'r1'),null);
  }
  for(const role of ['client','driver','tow','insurer']){
    assert.ok(!techBaseDirectoryForRoles([role]).some(d=>d.id===id));
    assert.equal(techBaseIllustratedVersionForRoles([role],'master',id,'r1'),null);
  }
  assert.ok(!techBaseDtcLinkCandidates(['master'],'master').some(x=>x.doc.id===id));
  assert.ok(!techBaseModelReferencesForOrder('МАЗ','5440А9',2014,'diagnostics').some(d=>d.id===id));
});
