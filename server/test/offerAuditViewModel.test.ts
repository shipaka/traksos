import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AUDIT_AUDIENCES,decodeOfferAudit} from '../../web/src/screens/offerAuditModel.ts';
const asOf='2026-12-01T10:00:00Z';
const edition={version:'1.0',effectiveAt:'2026-11-01T00:00:00Z',status:'matching',changedSections:[],coverage:'generated_economics_annex_only',upToDate:true,requiresReview:false};
const report=()=>AUDIT_AUDIENCES.map(audience=>({...edition,audience,asOf,published:true,consistency:'advisory_non_atomic',upcoming:null as null|typeof edition}));
test('offer admin report supports current and upcoming editions',()=>{
  const data=report();
  data[0].upcoming={...edition,version:'2.0',effectiveAt:'2026-12-02T00:00:00Z'};
  const r=decodeOfferAudit(data);
  assert.equal(r?.length,4);
  assert.equal(r?.[0].upcoming?.version,'2.0');
});
test('offer admin report rejects old, incomplete and inconsistent data',()=>{
  assert.equal(decodeOfferAudit([]),null);
  assert.equal(decodeOfferAudit(report().slice(1)),null);
  const duplicate=report();
  duplicate[1].audience=duplicate[0].audience;
  assert.equal(decodeOfferAudit(duplicate),null);
  const inconsistent=report();
  inconsistent[0].requiresReview=true;
  assert.equal(decodeOfferAudit(inconsistent),null);
  const invalidDate=report();
  invalidDate[0].upcoming={...edition};
  assert.equal(decodeOfferAudit(invalidDate),null);
});

test('offer admin report accepts a consistent database snapshot but not mixed provenance',()=>{
  const data=report().map(row=>({...row,consistency:'repeatable_read'}));
  assert.equal(decodeOfferAudit(data)?.[0].consistency,'repeatable_read');
  data[0].consistency='advisory_non_atomic';
  assert.equal(decodeOfferAudit(data),null);
});
