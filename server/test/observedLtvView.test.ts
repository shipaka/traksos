import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeObservedLtv,formatLtvRub,formatObservedAverage,ltvCapabilityValid,ltvResultApplicable,
  type ObservedLtvCapability} from '../../web/src/screens/observedLtvView.ts';

const now=Date.parse('2026-12-01T10:00:00Z');
const cap:ObservedLtvCapability={scopeKey:'scope',generation:'epoch',sessionToken:'token',releaseId:'release',
  cohortStart:'2026-10-01',cohortEnd:'2026-11-01',observedThrough:'2026-11-30',validUntilMs:now+60_000};
const dto={status:'observed',methodology:'observed-ltv-v1',releaseId:cap.releaseId,currency:'RUB',scopeKey:cap.scopeKey,generation:cap.generation,
  cohortStart:cap.cohortStart,cohortEnd:cap.cohortEnd,observedThrough:cap.observedThrough,customers:10,
  confirmedFeesMinor:'1201',confirmedRefundsMinor:'200',netRevenueMinor:'1001',
  observedLtv:{numeratorMinor:'1001',denominator:10},attributableCostsMinor:'2000',contributionMinor:'-999'};
const decode=(v:unknown=dto)=>decodeObservedLtv(v,cap,now);

test('valid fixed report preserves exact amounts and labels rounded average',()=>{
  const r=decode();assert.equal(r.status,'observed');
  if(r.status!=='observed')throw new Error('not observed');
  assert.equal(formatObservedAverage(r),'≈ 1,00 ₽');
  assert.equal(formatLtvRub(r.contributionMinor!), '−9,99 ₽');
  assert.equal(formatLtvRub('123456789012345678901'), '1\u00a0234\u00a0567\u00a0890\u00a0123\u00a0456\u00a0789,01 ₽');
});
test('half-up presentation never modifies exact rational amount',()=>{
  const r=decode({...dto,confirmedFeesMinor:'1205',netRevenueMinor:'1005',
    observedLtv:{numeratorMinor:'1005',denominator:10},contributionMinor:'-995'});
  if(r.status!=='observed')throw new Error('not observed');
  assert.equal(formatObservedAverage(r),'≈ 1,01 ₽');
  assert.equal(r.observedLtv.numeratorMinor,'1005');
});
test('unknown costs and contribution remain null',()=>{
  const r=decode({...dto,attributableCostsMinor:null,contributionMinor:null});
  if(r.status!=='observed')throw new Error('not observed');
  assert.equal(r.attributableCostsMinor,null);assert.equal(r.contributionMinor,null);
});
test('reject inconsistent financial fields and exact denominator',()=>{
  for(const patch of [{netRevenueMinor:'1002'},{confirmedRefundsMinor:'9999'},
    {observedLtv:{numeratorMinor:'1001',denominator:11}},
    {observedLtv:{numeratorMinor:'1000',denominator:10}},
    {contributionMinor:'0'},{attributableCostsMinor:null},{confirmedFeesMinor:1201},
    {confirmedFeesMinor:'01201'},{confirmedFeesMinor:'1e3'}]){
    assert.throws(()=>decode({...dto,...patch}));
  }
});
test('reject wrong release, currency, dates, small cohorts and extra identifiers',()=>{
  for(const patch of [{releaseId:'other'},{currency:'USD'},{observedThrough:'2026-11-29'},
    {cohortStart:'2026-10-02'},{customers:4},{customerId:'secret'},
    {observedLtv:{...dto.observedLtv,customerId:'secret'}}]){
    assert.throws(()=>decode({...dto,...patch}));
  }
  assert.deepEqual(decode({status:'unavailable'}),{status:'unavailable'});
  assert.throws(()=>decode({status:'unavailable',reason:'small cohort'}));
});
test('capability requires exact session, valid dates and unexpired closed MSK day',()=>{
  assert.equal(ltvCapabilityValid(cap,'token',now),true);
  assert.equal(ltvCapabilityValid(cap,'other',now),false);
  assert.equal(ltvCapabilityValid(cap,'token',cap.validUntilMs),false);
  assert.equal(ltvCapabilityValid({...cap,observedThrough:'2026-12-01'},'token',now),false);
  assert.equal(ltvCapabilityValid({...cap,cohortStart:'2026-09-31'},'token',now),false);
  assert.throws(()=>decodeObservedLtv(dto,cap,cap.validUntilMs));
});
test('late response blocked by session, generation, connection, expiry or rollback',()=>{
  const input={requestGeneration:1,currentGeneration:1,requestToken:'token',currentToken:'token',
    foreground:true,online:true,startedMs:now-1,nowMs:now,deadlineMs:now+1};
  assert.equal(ltvResultApplicable(input),true);
  for(const patch of [{currentGeneration:2},{currentToken:'other'},{requestToken:null},
    {foreground:false},{online:false},{nowMs:now+1},{nowMs:now-2}]){
    assert.equal(ltvResultApplicable({...input,...patch}),false);
  }
});

test('reject a response from another authority generation even for the same report period',()=>{
  assert.throws(()=>decode({...dto,generation:'other'}),/wrong LTV release/);
  assert.throws(()=>decode({...dto,scopeKey:'other'}),/wrong LTV release/);
  const {generation:_removed,...unbound}=dto;
  assert.throws(()=>decode(unbound),/unexpected LTV fields/);
  const result=decode();
  if(result.status!=='observed')throw new Error('not observed');
  assert.equal(Object.prototype.hasOwnProperty.call(result,'scopeKey'),false);
  assert.equal(Object.prototype.hasOwnProperty.call(result,'generation'),false);
});
