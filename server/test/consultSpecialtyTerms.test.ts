import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createConsultTermsReview,decodeConsultTermsDraft,decodeConsultTermsSnapshot,matchesConsultTermsConsent} from '../src/domain/consultSpecialtyTerms.ts';
import type {ConsultQuote} from '../src/domain/consultSpecialtyQuote.ts';
const actor='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',vid='00000000-0000-4000-8000-000000000003';
const quote:ConsultQuote={id,scope:{actorId:actor,clientId:actor,vehicleId:vid},specialty:'electric',tariffRevision:'consult-audit:12',total:95000,issuedAt:100,expiresAt:1000};
const draft={description:'Проверить электрику',problem:null,paymentMethod:'invoice' as const};
const vehicle={id:vid,brand:'Synthetic',model:'T',year:2020};
const offers={revision:'consult-offers:'+'a'.repeat(64),clientOfferId:actor,privacyOfferId:id};
test('exact canonical digest survives JSON key reordering and detached input',()=>{
  const q=structuredClone(quote),v={...vehicle},d={...draft},r=createConsultTermsReview(q,d,v,offers,'approved-policy:1');
  assert.ok(r);assert.match(r.revision,/^consult-terms:[a-f0-9]{64}$/);
  const reordered=Object.fromEntries(Object.entries(r.terms).reverse());
  assert.equal(decodeConsultTermsSnapshot(reordered)?.revision,r.revision);
  v.brand='changed';d.description='changed';assert.equal(r.terms.vehicle?.brand,'Synthetic');
  assert.equal(r.terms.description,draft.description);
});
test('all price, description, payment, vehicle and legal changes invalidate revision',()=>{
  const r=createConsultTermsReview(quote,draft,vehicle,offers,'p1');assert.ok(r);
  for(const x of [createConsultTermsReview({...quote,total:95001},draft,vehicle,offers,'p1'),
    createConsultTermsReview(quote,{...draft,description:'other'},vehicle,offers,'p1'),
    createConsultTermsReview(quote,{...draft,paymentMethod:'online'},vehicle,offers,'p1'),
    createConsultTermsReview(quote,draft,vehicle,offers,'p2'),
    createConsultTermsReview(quote,draft,{...vehicle,year:2021},offers,'p1'),
    createConsultTermsReview(quote,draft,vehicle,{...offers,revision:'consult-offers:'+'b'.repeat(64)},'p1')]){
    assert.ok(x);assert.notEqual(x.revision,r.revision);
  }
});
test('invalid drafts and mismatched scope, vehicle or fixed terms rejected',()=>{
  for(const raw of [{...draft,paymentMethod:'cash'},{...draft,total:1},{...draft,description:''},{...draft,description:'a'.repeat(1001)}])
    assert.equal(decodeConsultTermsDraft(raw),null);
  assert.equal(createConsultTermsReview(quote,draft,{...vehicle,id:actor},offers,'p1'),null);
  assert.equal(createConsultTermsReview(quote,draft,vehicle,offers,''),null);
  const r=createConsultTermsReview(quote,draft,vehicle,offers,'p1');assert.ok(r);
  assert.equal(decodeConsultTermsSnapshot({...r.terms,clientFeePct:5}),null);
  assert.equal(decodeConsultTermsSnapshot({...r.terms,extra:true}),null);
});
test('consent must match exact quote, scope and accepted amount',()=>{
  const r=createConsultTermsReview(quote,draft,vehicle,offers,'p1');assert.ok(r);
  const c={quoteId:id,specialty:quote.specialty,tariffRevision:quote.tariffRevision,total:quote.total,accepted:true as const};
  assert.equal(matchesConsultTermsConsent(r.terms,quote.scope,c),true);
  assert.equal(matchesConsultTermsConsent(r.terms,{...quote.scope,vehicleId:null},c),false);
  assert.equal(matchesConsultTermsConsent(r.terms,quote.scope,{...c,total:1}),false);
});
