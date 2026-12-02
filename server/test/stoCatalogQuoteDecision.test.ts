import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildStoCatalogQuote,type CatalogQuoteSnapshot} from '../src/domain/stoCatalogQuote.ts';
import {canDecideCatalogQuote,type LockedCatalogQuoteDecision,type CatalogQuoteDecisionRequest} from '../src/domain/stoCatalogQuoteDecision.ts';

const catalog:CatalogQuoteSnapshot={centerId:'s1',revision:'r1',items:[
  {id:'w',revision:'1',name:'Работа',unit:'час',category:'work',grossUnitKopecks:10000,tax:{kind:'not_applicable'},active:true},
  {id:'p',revision:'1',name:'Деталь',unit:'шт',category:'parts',grossUnitKopecks:20000,tax:{kind:'unknown'},active:true},
]};
const quote=buildStoCatalogQuote(catalog,{centerId:'s1',bookingId:'b1',version:2,catalogRevision:'r1',
  lines:[{itemId:'w',itemRevision:'1',quantityMilli:1000},{itemId:'p',itemRevision:'1',quantityMilli:1000}]});
const locked:LockedCatalogQuoteDecision={centerId:'s1',bookingId:'b1',
  revision:{orderId:'b1',version:2,status:'sent',amounts:{...quote.amounts}},quote,
  persistedFingerprint:quote.fingerprint,
  authority:{actorId:'payer1',centerId:'s1',bookingId:'b1',version:2,canDecide:true}};
const request:CatalogQuoteDecisionRequest={centerId:'s1',bookingId:'b1',version:2,
  fingerprint:quote.fingerprint,decision:'accepted'};

test('exact explicit accept and reject are eligible without any writes',()=>{
  assert.equal(canDecideCatalogQuote('payer1',locked,request),true);
  assert.equal(canDecideCatalogQuote('payer1',locked,{...request,decision:'rejected'}),true);
});
test('missing binding or revoked, different, or stale authority is denied',()=>{
  assert.equal(canDecideCatalogQuote('payer1',null,request),false);
  assert.equal(canDecideCatalogQuote('payer2',locked,request),false);
  for(const a of [{canDecide:false},{version:1},{bookingId:'b2'},{centerId:'s2'}])
    assert.equal(canDecideCatalogQuote('payer1',{...locked,authority:{...locked.authority,...a}},request),false);
});
test('only current sent booking revision may be decided',()=>{
  for(const status of ['draft','accepted','rejected','withdrawn','superseded'] as const)
    assert.equal(canDecideCatalogQuote('payer1',{...locked,revision:{...locked.revision,status}},request),false);
  assert.equal(canDecideCatalogQuote('payer1',locked,{...request,version:1}),false);
  assert.equal(canDecideCatalogQuote('payer1',locked,{...request,bookingId:'b2'}),false);
  assert.equal(canDecideCatalogQuote('payer1',locked,{...request,centerId:'s2'}),false);
});
test('equal total cannot substitute a different work/parts or discount split',()=>{
  for(const amounts of [{work:20000,parts:10000,workDiscount:0,partsDiscount:0},
    {work:11000,parts:20000,workDiscount:1000,partsDiscount:0}])
    assert.equal(canDecideCatalogQuote('payer1',{...locked,revision:{...locked.revision,amounts}},request),false);
});
test('substituted details at the same amount and corrupt stored fingerprint are denied',()=>{
  const changed=buildStoCatalogQuote({...catalog,items:[{...catalog.items[0],name:'Другая работа'},catalog.items[1]]},
    {centerId:'s1',bookingId:'b1',version:2,catalogRevision:'r1',lines:[
      {itemId:'w',itemRevision:'1',quantityMilli:1000},{itemId:'p',itemRevision:'1',quantityMilli:1000}]});
  assert.equal(changed.totals.total,quote.totals.total);
  assert.equal(canDecideCatalogQuote('payer1',{...locked,quote:changed},{...request,fingerprint:changed.fingerprint}),false);
  assert.equal(canDecideCatalogQuote('payer1',{...locked,quote:{...quote,lines:changed.lines}},request),false);
  assert.equal(canDecideCatalogQuote('payer1',{...locked,persistedFingerprint:'0'.repeat(64)},request),false);
});
