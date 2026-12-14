import test from 'node:test';
import assert from 'node:assert/strict';
import { TECHBASE_CATALOG, techBaseDirectoryForRoles, techBaseIllustratedVersionForRoles, techBaseDtcLinkCandidates, techBaseModelReferencesForOrder } from '../src/domain/techbase.ts';

const id='isuzu-n-4hk1-gpcm-u0106';
test('Isuzu U0106 reuses the original material with exact engine and model-year scope',()=>{
  const records=TECHBASE_CATALOG.filter(d=>d.id===id);
  assert.equal(records.length,1);
  const d=records[0];
  assert.equal(d.vehicleMake,'Isuzu');
  assert.deepEqual(d.models,['N series']);
  assert.equal(d.modelYearFrom,2011);
  assert.equal(d.modelYearTo,2018);
  assert.equal(d.language,'RU');
  assert.match(d.warning,/4HK1 5,2 л/);
  const m=d.illustratedMaterial!;
  assert.equal(m.version,'r1');
  assert.equal(m.status,'approved');
  assert.equal(m.path.length,3);
  assert.ok(m.path.every(x=>x.length<=38));
  assert.ok(m.caption.length<=250);
  assert.ok(Object.values(m.notes!).every(x=>x.length<=350));
  assert.match(m.notes!.placement,/E-64 и E-65/);
  assert.match(m.notes!.checks,/Если влага подтверждена/);
  assert.equal(m.part?.article,'8-98386-783-0');
  assert.equal(m.part?.fit,'unverified');
  assert.equal(m.relatedDtc,undefined);
  assert.equal(m.orderReferenceServices,undefined);
});

test('Isuzu U0106 detail is an internal exact revision, master-only, without source URL or false fitment',()=>{
  for(const role of ['master','service','admin','moderator']){
    const entry=techBaseDirectoryForRoles([role],'master').find(d=>d.id===id);
    assert.ok(entry);
    assert.deepEqual((entry as {illustratedRef?:unknown}).illustratedRef,{id,version:'r1'});
    assert.equal(Object.hasOwn(entry,'illustratedMaterial'),false);
    const detail=techBaseIllustratedVersionForRoles([role],'master',id,'r1');
    assert.ok(detail);
    assert.equal(Object.hasOwn(detail,'url'),false);
    assert.equal(Object.hasOwn(detail,'source'),false);
    assert.doesNotMatch(JSON.stringify(detail),/https?:\/\//);
    assert.equal(techBaseIllustratedVersionForRoles([role],'master',id,'r2'),null);
    assert.equal(techBaseIllustratedVersionForRoles([role],'driver',id,'r1'),null);
  }
  for(const role of ['client','driver','tow','insurer']){
    assert.ok(!techBaseDirectoryForRoles([role]).some(d=>d.id===id));
    assert.equal(techBaseIllustratedVersionForRoles([role],'master',id,'r1'),null);
  }
  assert.ok(!techBaseDtcLinkCandidates(['master'],'master').some(x=>x.doc.id===id));
  for(const year of [2010,2011,2018,2019])
    assert.ok(!techBaseModelReferencesForOrder('Isuzu','N series',year,'diagnostics').some(d=>d.id===id));
});
