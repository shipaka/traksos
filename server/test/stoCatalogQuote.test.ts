import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildStoCatalogQuote,matchesStoCatalogConsent,type CatalogQuoteSnapshot,type QuoteRequest} from '../src/domain/stoCatalogQuote.ts';
const catalog:CatalogQuoteSnapshot={centerId:'sto-a',revision:'r1',items:[
  {id:'labor',revision:'v1',name:'Работа',unit:'час',category:'work',grossUnitKopecks:12000,tax:{kind:'included',unitTaxKopecks:2000},active:true},
  {id:'part',revision:'v2',name:'Деталь',unit:'шт',category:'parts',grossUnitKopecks:3000,tax:{kind:'unknown'},active:true},
]};
const request:QuoteRequest={centerId:'sto-a',bookingId:'b1',version:1,catalogRevision:'r1',lines:[
  {itemId:'labor',itemRevision:'v1',quantityMilli:1500},
  {itemId:'part',itemRevision:'v2',quantityMilli:2000},
]};
test('itemized gross quote uses existing revision totals and preserves unknown tax',()=>{
  const q=buildStoCatalogQuote(catalog,request);
  assert.deepEqual(q.totals,{work:18000,parts:6000,total:24000});
  assert.deepEqual(q.tax,{knownIncludedKopecks:3000,complete:false});
  assert.equal(q.lines[1].taxKopecks,null);
  assert.equal(q.kind,'preliminary');
});
test('stale or foreign catalog and unavailable entries are rejected',()=>{
  assert.throws(()=>buildStoCatalogQuote(catalog,{...request,centerId:'sto-b'}),/scope/);
  assert.throws(()=>buildStoCatalogQuote(catalog,{...request,catalogRevision:'r0'}),/scope/);
  assert.throws(()=>buildStoCatalogQuote(catalog,{...request,lines:[{...request.lines[0],itemRevision:'v0'}]}),/stale/);
  assert.throws(()=>buildStoCatalogQuote({...catalog,items:[{...catalog.items[0],active:false}]},{...request,lines:[request.lines[0]]}),/Unavailable/);
});
test('duplicates, fractional kopecks, and overflow fail closed',()=>{
  assert.throws(()=>buildStoCatalogQuote(catalog,{...request,lines:[request.lines[0],request.lines[0]]}),/duplicate/);
  assert.throws(()=>buildStoCatalogQuote({...catalog,items:[{...catalog.items[0],grossUnitKopecks:12001}]},{...request,lines:[request.lines[0]]}),/Fractional/);
  assert.throws(()=>buildStoCatalogQuote({...catalog,items:[{...catalog.items[0],grossUnitKopecks:Number.MAX_SAFE_INTEGER}]},{...request,lines:[{...request.lines[0],quantityMilli:2000}]}),/out of range/);
});
test('consent binds exact version, station, booking and item details even when totals match',()=>{
  const q=buildStoCatalogQuote(catalog,request);
  const c={centerId:q.centerId,bookingId:q.bookingId,version:q.version,fingerprint:q.fingerprint};
  assert.equal(matchesStoCatalogConsent(q,c),true);
  assert.equal(matchesStoCatalogConsent(q,{...c,bookingId:'b2'}),false);
  assert.equal(matchesStoCatalogConsent(buildStoCatalogQuote(catalog,{...request,version:2}),c),false);
  const altered=buildStoCatalogQuote({...catalog,items:[{...catalog.items[0],name:'Другая работа'},catalog.items[1]]},request);
  assert.equal(altered.totals.total,q.totals.total);
  assert.equal(matchesStoCatalogConsent(altered,c),false);
  assert.equal(matchesStoCatalogConsent({...q,lines:altered.lines},c),false);
});
test('explicit included tax cannot exceed gross; evidenced nonapplicability differs from unknown',()=>{
  assert.throws(()=>buildStoCatalogQuote({...catalog,items:[{...catalog.items[0],tax:{kind:'included',unitTaxKopecks:12001}}]},{...request,lines:[request.lines[0]]}),/Invalid included tax/);
  const q=buildStoCatalogQuote({...catalog,items:[catalog.items[0],{...catalog.items[1],tax:{kind:'not_applicable'}}]},request);
  assert.deepEqual(q.tax,{knownIncludedKopecks:3000,complete:true});
  assert.equal(q.lines[1].taxKopecks,0);
});
