import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildStoCatalogQuote} from '../src/domain/stoCatalogQuote.ts';
import {decodeStoQuoteView,formatStoQuoteMoney,formatStoQuoteQuantity,isStoQuoteFresh,
  sameStoQuoteScope,type StoQuoteScope} from '../../web/src/screens/stoCatalogQuoteView.ts';

const scope:StoQuoteScope={actorId:'12345678-1234-4234-8234-123456789abc',
  bookingId:'22345678-1234-4234-8234-123456789abc',centerId:'32345678-1234-4234-8234-123456789abc',
  side:'customer',sessionEpoch:'s1',authorityEpoch:'a1'};
const base={centerId:scope.centerId,bookingId:scope.bookingId,bookingStatus:'diagnostics'};
const quote=buildStoCatalogQuote({centerId:scope.centerId,revision:'r1',items:[
  {id:'w',revision:'i1',name:'Работа',unit:'час',category:'work',grossUnitKopecks:12000,tax:{kind:'included',unitTaxKopecks:2000},active:true},
  {id:'p',revision:'i2',name:'Деталь',unit:'шт',category:'parts',grossUnitKopecks:3000,tax:{kind:'unknown'},active:true},
]},{centerId:scope.centerId,bookingId:scope.bookingId,version:1,catalogRevision:'r1',
  lines:[{itemId:'w',itemRevision:'i1',quantityMilli:1500},{itemId:'p',itemRevision:'i2',quantityMilli:2000}]});
const payload=()=>structuredClone({...base,kind:'catalog',status:'sent',decisionAvailable:true,quote});
test('canonical server quote projects exact totals and unknown tax',()=>{
  const v=decodeStoQuoteView(payload(),scope);
  assert.equal(v.kind,'catalog');
  if(v.kind!=='catalog')throw Error('wrong view');
  assert.equal(v.work,18000);assert.equal(v.parts,6000);assert.equal(v.total,24000);
  assert.equal(v.knownTax,3000);assert.equal(v.taxComplete,false);assert.equal(v.lines[1].taxKopecks,null);
});
test('none and legacy are distinct from zero or unavailable',()=>{
  assert.equal(decodeStoQuoteView({...base,kind:'none'},scope).kind,'none');
  assert.equal(decodeStoQuoteView({...base,kind:'legacy',version:2,status:'accepted'},scope).kind,'legacy');
  assert.throws(()=>decodeStoQuoteView(null,scope));
});
test('outer and inner scope mismatch denied',()=>{
  const p=payload();p.quote.bookingId=scope.centerId;
  assert.throws(()=>decodeStoQuoteView(p,scope));
  assert.throws(()=>decodeStoQuoteView({...payload(),centerId:scope.bookingId},scope));
});
test('line amount and totals cannot disagree',()=>{
  const a=payload();a.quote.lines[0].grossKopecks++;
  const original=payload();const b={...original,quote:{...original.quote,totals:{...original.quote.totals,total:original.quote.totals.total+1}}};
  const c=payload();c.quote.lines.push(c.quote.lines[0]);
  for(const p of [a,b,c])assert.throws(()=>decodeStoQuoteView(p,scope));
});
test('unknown tax cannot become zero or a complete breakdown',()=>{
  const a=payload();a.quote.lines[1].taxKopecks=0;
  const b=payload();b.quote.tax.complete=true;
  for(const p of [a,b])assert.throws(()=>decodeStoQuoteView(p,scope));
});
test('decision availability cannot be asserted for station, stale state or closed booking',()=>{
  assert.throws(()=>decodeStoQuoteView(payload(),{...scope,side:'station'}));
  assert.throws(()=>decodeStoQuoteView({...payload(),status:'accepted'},scope));
  assert.throws(()=>decodeStoQuoteView({...payload(),bookingStatus:'closed'},scope));
});
test('freshness and identity epochs reject stale or unrelated state',()=>{
  assert.equal(isStoQuoteFresh(1,30000),true);assert.equal(isStoQuoteFresh(1,30001),false);
  assert.equal(isStoQuoteFresh(2,1),false);
  assert.equal(sameStoQuoteScope(scope,{...scope,authorityEpoch:'a2'}),false);
  assert.equal(sameStoQuoteScope(scope,{...scope,sessionEpoch:'s2'}),false);
  assert.equal(sameStoQuoteScope(scope,{...scope}),true);
});
test('integer display preserves kopecks and fractional units',()=>{
  assert.equal(formatStoQuoteMoney(1),'0,01 ₽');
  assert.equal(formatStoQuoteMoney(Number.MAX_SAFE_INTEGER).replace(/\s/g,''),'90071992547409,91₽');
  assert.equal(formatStoQuoteQuantity(1500),'1,5');assert.equal(formatStoQuoteQuantity(1),'0,001');
});
