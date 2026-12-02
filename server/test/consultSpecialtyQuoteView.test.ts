import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeQuoteView,leaseQuote,visibleQuote,validSpecialties,formatConsultQuote,sameQuoteContext,type QuoteContext} from '../../web/src/screens/consultSpecialtyQuoteView.ts';

const c:QuoteContext={actorId:'00000000-0000-4000-8000-000000000001',sessionMarker:'session-a',generation:'form-a',vehicleId:'00000000-0000-4000-8000-000000000002',specialty:'electric'};
const raw={kind:'quote',quoteId:'00000000-0000-4000-8000-000000000003',vehicleId:c.vehicleId,specialty:c.specialty,tariffRevision:'r1',total:95001,issuedAt:1000,expiresAt:11000};
const lease=()=>leaseQuote(raw,c,900,1200,100,400,200);
test('approved specialty options are bounded and unique',()=>{
  assert.equal(validSpecialties([{id:'electric',name:'Электрика'}]),true);
  assert.equal(validSpecialties([{id:'electric',name:'Электрика'},{id:'electric',name:'Другое'}]),false);
  assert.equal(validSpecialties([{id:'electric',name:'Электрика',price:1}]),false);
  assert.equal(validSpecialties([]),false);
});
test('strict price DTO matches selected vehicle and specialty',()=>{
  assert.equal(decodeQuoteView(raw,c)?.total,95001);
  for(const patch of [{vehicleId:null},{specialty:'air'},{total:0},{total:1.5},{total:2147483648},{tariffRevision:''},{expiresAt:301001},{kind:'unavailable'},{actorId:c.actorId}]){
    assert.equal(decodeQuoteView({...raw,...patch},c),null);
  }
  assert.equal(decodeQuoteView({...raw,issuedAt:11000},c),null);
});
test('conservative lease subtracts elapsed time and skew',()=>{
  const l=lease();assert.ok(l);
  assert.equal(l.monoDeadline,10000);
  assert.equal(visibleQuote(l,c,1200,400,200)?.quoteId,raw.quoteId);
  assert.equal(visibleQuote(l,c,10800,9000,200),null);
  assert.equal(visibleQuote(l,c,1500,10000,200),null);
});
test('wrong actor, session, generation, vehicle or specialty cannot reuse price',()=>{
  const l=lease();
  for(const patch of [{actorId:raw.quoteId},{sessionMarker:'session-b'},{generation:'form-b'},{vehicleId:null},{specialty:'air'}]){
    assert.equal(sameQuoteContext({...c,...patch},c),false);
    assert.equal(visibleQuote(l,{...c,...patch},1200,400,200),null);
  }
  assert.equal(visibleQuote(l,null,1200,400,200),null);
});
test('wall or monotonic clock rollback invalidates price',()=>{
  const l=lease();
  assert.equal(visibleQuote(l,c,1199,401,200),null);
  assert.equal(visibleQuote(l,c,1201,399,200),null);
  assert.equal(leaseQuote(raw,c,900,899,100,400,200),null);
  assert.equal(leaseQuote(raw,c,900,1200,401,400,200),null);
});
test('stale or future response and unreasonable clock uncertainty fail closed',()=>{
  assert.equal(leaseQuote(raw,c,2000,2200,100,400,200),null);
  assert.equal(leaseQuote(raw,c,100,200,100,200,200),null);
  assert.equal(leaseQuote(raw,c,900,1200,100,400,30001),null);
  assert.equal(leaseQuote(raw,c,900,1200,100,10400,200),null);
});
test('price formatting preserves kopecks, not rounded whole rubles',()=>{
  assert.equal(formatConsultQuote(95001),'950,01 ₽');
  assert.equal(formatConsultQuote(1),'0,01 ₽');
});
