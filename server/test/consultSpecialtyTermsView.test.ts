import {test} from 'node:test';
import assert from 'node:assert/strict';
import {leaseQuote,type QuoteContext} from '../../web/src/screens/consultSpecialtyQuoteView.ts';
import {buildConsultTermsRequest,decodeConsultTermsView} from '../../web/src/screens/consultSpecialtyTermsView.ts';
const actor='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002',vehicle='00000000-0000-4000-8000-000000000003',id='00000000-0000-4000-8000-000000000004';
const c:QuoteContext={actorId:actor,sessionMarker:'s1',generation:'g1',vehicleId:vehicle,specialty:'electric'};
const g={scope:{actorId:actor,clientId:owner},sessionMarker:'s1',generation:'g1'};
const q={kind:'quote',quoteId:id,vehicleId:vehicle,specialty:'electric',tariffRevision:'r1',total:95000,issuedAt:1000,expiresAt:2000};
const l=leaseQuote(q,c,1000,1010,10,20,0)!;
const d={description:'Synthetic',problem:null,paymentMethod:'invoice' as const};
const raw={...q,kind:'terms',...d,termsRevision:'consult-terms:'+'a'.repeat(64),vehicle:{id:vehicle,brand:'Truck',model:null,year:2020},clientOfferId:actor,privacyOfferId:owner};
test('request binds active quote and exact draft without extra price or authority fields',()=>{
  assert.deepEqual(buildConsultTermsRequest(l,c,g,d,1100,100,0),{vehicleId:vehicle,quoteId:id,draft:d});
  assert.equal(buildConsultTermsRequest(l,{...c,generation:'g2'},g,d,1100,100,0),null);
  assert.equal(buildConsultTermsRequest(l,c,{...g,sessionMarker:'s2'},d,1100,100,0),null);
});
test('valid review returns immutable presentation data, not purchase approval',()=>{
  const v=decodeConsultTermsView(raw,l,c,g,d,1100,100,0);assert.ok(v);
  assert.equal(v.total,95000);assert.equal(v.vehicle?.brand,'Truck');assert.equal(Object.hasOwn(v,'approved'),false);
  assert.ok(Object.isFrozen(v));assert.ok(Object.isFrozen(v.vehicle));
});
test('price, revision, draft, vehicle, legal references and extra fields cannot be substituted',()=>{
  for(const changed of [{...raw,total:1},{...raw,tariffRevision:'r2'},{...raw,description:'other'},{...raw,paymentMethod:'online'},
    {...raw,vehicle:{...raw.vehicle,id:owner}},{...raw,privacyOfferId:actor},{...raw,approved:true},{...raw,expiresAt:3000}])
    assert.equal(decodeConsultTermsView(changed,l,c,g,d,1100,100,0),null);
});
test('expired lease, changed draft or session cannot display a prior review',()=>{
  assert.equal(decodeConsultTermsView(raw,l,c,g,d,2000,1000,0),null);
  assert.equal(decodeConsultTermsView(raw,l,c,g,{...d,description:'new'},1100,100,0),null);
  assert.equal(decodeConsultTermsView(raw,l,{...c,sessionMarker:'s2'},g,d,1100,100,0),null);
});
