import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildStoCatalogQuote} from '../src/domain/stoCatalogQuote.ts';
import {decodeStoQuoteView,type StoQuoteScope} from '../../web/src/screens/stoCatalogQuoteView.ts';
import {parseStoStationQuantity,previewStoStationQuote,makeStoStationSubmission,StoStationQuoteCoordinator,
  type StoStationCatalog,type StoStationQuoteBasis} from '../../web/src/screens/stoCatalogQuoteStationDraft.ts';

const scope:StoQuoteScope={actorId:'12345678-1234-4234-8234-123456789abc',
  bookingId:'22345678-1234-4234-8234-123456789abc',centerId:'32345678-1234-4234-8234-123456789abc',
  side:'station',sessionEpoch:'s1',authorityEpoch:'a1'};
const catalog:StoStationCatalog={scope,centerId:scope.centerId,revision:'r1',receivedAt:100,items:[
  {id:'w',revision:'i1',name:'Диагностика',unit:'час',category:'work',grossUnitKopecks:12000,tax:{kind:'included',unitTaxKopecks:2000},active:true},
  {id:'p',revision:'i2',name:'Деталь',unit:'шт',category:'parts',grossUnitKopecks:3000,tax:{kind:'unknown'},active:true},
  {id:'off',revision:'i3',name:'Архив',unit:'шт',category:'parts',grossUnitKopecks:1,tax:{kind:'not_applicable'},active:false},
]};
const basis:StoStationQuoteBasis={scope,receivedAt:100,value:{kind:'none',centerId:scope.centerId,bookingId:scope.bookingId,bookingStatus:'diagnostics'}};
const rows=[{itemId:'w',quantity:'1,5'},{itemId:'p',quantity:'2'}];
const make=()=>makeStoStationSubmission(scope,basis,catalog,101,rows,' уточнение ',true,'station-request-0001');
test('quantity exact decimal parsing without rounding',()=>{
  assert.equal(parseStoStationQuantity('1,5'),1500);assert.equal(parseStoStationQuantity('0.001'),1);
  assert.equal(parseStoStationQuantity('1000000'),1000000000);
  for(const v of ['0','-1','1e3','1.0001','01','1000000.001','1 '])assert.throws(()=>parseStoStationQuantity(v));
});
test('preview agrees with server domain and does not invent unknown tax',()=>{
  const {preview,body}=make();
  const server=buildStoCatalogQuote({centerId:catalog.centerId,revision:catalog.revision,items:catalog.items},
    {centerId:scope.centerId,bookingId:scope.bookingId,version:body.version,catalogRevision:body.catalogRevision,lines:body.lines});
  assert.deepEqual(preview.lines,server.lines);assert.equal(preview.total,server.totals.total);
  assert.equal(preview.knownTax,server.tax.knownIncludedKopecks);assert.equal(preview.taxComplete,false);
});
test('duplicate inactive unknown items and fractional kopecks fail closed',()=>{
  for(const r of [[rows[0],rows[0]],[{itemId:'off',quantity:'1'}],[{itemId:'x',quantity:'1'}]])
    assert.throws(()=>previewStoStationQuote(scope,catalog,101,r));
  assert.throws(()=>previewStoStationQuote(scope,{...catalog,items:[{...catalog.items[0],grossUnitKopecks:1,tax:{kind:'unknown'}}]},101,[{itemId:'w',quantity:'0.001'}]));
});
test('submit body has only versioned identifiers and quantities, never prices',()=>{
  const {body}=make();
  assert.deepEqual(body,{centerId:scope.centerId,version:1,catalogRevision:'r1',requestKey:'station-request-0001',reason:'уточнение',
    lines:[{itemId:'w',itemRevision:'i1',quantityMilli:1500},{itemId:'p',itemRevision:'i2',quantityMilli:2000}]});
  const prior:StoStationQuoteBasis={...basis,value:{...basis.value,kind:'legacy',version:7,status:'sent'}};
  assert.equal(makeStoStationSubmission(scope,prior,catalog,101,rows,'',true,'station-request-0002').body.version,8);
});
test('stale or foreign catalog, closed booking and unconfirmed draft denied',()=>{
  for(const c of [{...catalog,receivedAt:0},{...catalog,centerId:scope.bookingId},{...catalog,scope:{...scope,authorityEpoch:'a2'}}])
    assert.throws(()=>makeStoStationSubmission(scope,basis,c,30000,rows,'',true,'station-request-0001'));
  assert.throws(()=>makeStoStationSubmission(scope,{...basis,value:{...basis.value,bookingStatus:'closed'}},catalog,101,rows,'',true,'station-request-0001'));
  assert.throws(()=>makeStoStationSubmission(scope,basis,catalog,101,rows,'',false,'station-request-0001'));
});
test('one outstanding submit and exact immutable retry key and lines',()=>{
  const c=new StoStationQuoteCoordinator(),p=c.begin(scope,basis,catalog,101,rows,'',true,'station-request-0001');
  assert.throws(()=>c.begin(scope,basis,catalog,102,rows,'',true,'station-request-0002'));
  c.uncertain(p.attempt);assert.throws(()=>c.retry({...scope,sessionEpoch:'s2'},true));assert.throws(()=>c.retry(scope,false));
  const next=c.retry(scope,true);assert.equal(next.body,p.body);assert.ok(Object.isFrozen(next.body.lines[0]));
  assert.equal(c.settle(p.attempt,{},120),false);assert.equal(c.snapshot()?.phase,'sending');
});
test('wrong ACK or price change never clears pending; exact server snapshot reconciles',()=>{
  const c=new StoStationQuoteCoordinator(),p=c.begin(scope,basis,catalog,101,rows,'',true,'station-request-0001');
  assert.equal(c.settle(p.attempt,{centerId:scope.centerId,bookingId:scope.bookingId,version:2,status:'sent',fingerprint:'a'.repeat(64)},120),false);
  const retry=c.retry(scope,true);
  const quote=buildStoCatalogQuote({centerId:catalog.centerId,revision:catalog.revision,items:catalog.items},
    {centerId:scope.centerId,bookingId:scope.bookingId,version:p.body.version,catalogRevision:p.body.catalogRevision,lines:p.body.lines});
  assert.equal(c.settle(retry.attempt,{centerId:scope.centerId,bookingId:scope.bookingId,version:1,status:'sent',fingerprint:quote.fingerprint},150),true);
  const value=decodeStoQuoteView({centerId:scope.centerId,bookingId:scope.bookingId,bookingStatus:'diagnostics',kind:'catalog',
    status:'sent',decisionAvailable:false,quote},scope);
  assert.equal(c.reconcile(scope,{scope,value,receivedAt:149},200),false);
  if(value.kind!=='catalog')throw Error('wrong view');
  assert.equal(c.reconcile(scope,{scope,value:{...value,total:value.total+1},receivedAt:200},201),false);
  assert.equal(c.reconcile(scope,{scope,value,receivedAt:200},201),true);
  assert.equal(c.snapshot(),null);
});
