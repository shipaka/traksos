import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {CatalogQuoteSnapshot,QuoteRequest} from '../src/domain/stoCatalogQuote.ts';
import type {RepairRevision} from '../src/domain/stoRepairRevision.ts';
import {prepareCatalogQuoteBinding,decodeCatalogQuoteBinding,readCatalogQuoteBinding} from '../src/services/stoCatalogQuoteBinding.ts';

const snapshot:CatalogQuoteSnapshot={centerId:'s1',revision:'r1',items:[
  {id:'w',revision:'1',name:'Работа',unit:'час',category:'work',grossUnitKopecks:10000,tax:{kind:'not_applicable'},active:true},
]};
const request:QuoteRequest={centerId:'s1',bookingId:'b1',version:2,catalogRevision:'r1',
  lines:[{itemId:'w',itemRevision:'1',quantityMilli:1000}]};
const revision:RepairRevision={orderId:'b1',version:2,status:'sent',amounts:{work:10000,parts:0,workDiscount:0,partsDiscount:0}};
const binding=prepareCatalogQuoteBinding(snapshot,request,revision);
test('canonical submitted revision and stored quote roundtrip, historical status permitted',()=>{
  const read=decodeCatalogQuoteBinding(binding.payload,binding.fingerprint,'s1',{...revision,status:'accepted'});
  assert.equal(read.kind,'catalog');
  if(read.kind==='catalog')assert.equal(read.quote.lines[0].name,'Работа');
});
test('only paired explicit nulls identify legacy; partial and missing bindings denied',()=>{
  assert.deepEqual(decodeCatalogQuoteBinding(null,null,'s1',revision),{kind:'legacy'});
  for(const [p,f] of [[null,binding.fingerprint],[binding.payload,null],[undefined,undefined]])
    assert.throws(()=>decodeCatalogQuoteBinding(p,f,'s1',revision));
});
test('stored exact scope and independent fingerprint required',()=>{
  assert.throws(()=>decodeCatalogQuoteBinding(binding.payload,binding.fingerprint,'s2',revision));
  assert.throws(()=>decodeCatalogQuoteBinding(binding.payload,binding.fingerprint,'s1',{...revision,version:3}));
  assert.throws(()=>decodeCatalogQuoteBinding(binding.payload,'0'.repeat(64),'s1',revision));
});
test('tampering or normalizing payload is not allowed',()=>{
  assert.throws(()=>decodeCatalogQuoteBinding(binding.payload.replace('Работа','Подмена'),binding.fingerprint,'s1',revision));
  assert.throws(()=>decodeCatalogQuoteBinding(' '+binding.payload,binding.fingerprint,'s1',revision));
  assert.throws(()=>decodeCatalogQuoteBinding('x'.repeat(262145),binding.fingerprint,'s1',revision));
});
test('preparation rejects amount mismatches, stale versions and non-sent revision',()=>{
  assert.throws(()=>prepareCatalogQuoteBinding(snapshot,request,{...revision,version:3}));
  assert.throws(()=>prepareCatalogQuoteBinding(snapshot,request,{...revision,status:'draft'}));
  assert.throws(()=>prepareCatalogQuoteBinding(snapshot,request,{...revision,amounts:{...revision.amounts,work:0,parts:10000}}));
});
function fake(row:unknown):Queryable{
  return {async query<T>():Promise<T[]>{throw new Error('unexpected write');},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      assert.match(sql,/sto_repair_revisions/);
      assert.deepEqual(params,['b1',2,'s1']);
      return row as T|null;
    }};
}
test('missing or foreign canonical row is not legacy; exact read succeeds',async()=>{
  await assert.rejects(readCatalogQuoteBinding(fake(null),'s1',revision));
  const row={center_id:'s1',booking_id:'b1',version:'2',catalog_quote_payload:binding.payload,catalog_quote_fingerprint:binding.fingerprint};
  await assert.rejects(readCatalogQuoteBinding(fake({...row,center_id:'s2'}),'s1',revision));
  assert.equal((await readCatalogQuoteBinding(fake(row),'s1',revision)).kind,'catalog');
});
