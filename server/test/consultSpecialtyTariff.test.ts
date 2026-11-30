import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSettings } from '../src/domain/defaults.ts';
import { estimate } from '../src/domain/pricing.ts';
import { eligibleForRemoteConsultation, parseConsultTariffPolicy, quoteSpecializedConsultation,
  validateConsultConsent, type RemoteCapability } from '../src/domain/consultSpecialtyTariff.ts';

const pricing=defaultSettings.pricing;
const policy={revision:'test-v1',prices:{electric:90_000,diag:110_000}};
test('specialty price uses fixed inclusive phone estimate without travel',()=>{
  const q=quoteSpecializedConsultation(pricing,policy,'diag');
  assert.equal(q.state,'priced');
  if(q.state!=='priced')throw Error('missing quote');
  assert.equal(q.total,110_000);
  assert.equal(q.additionalClientFee,0);
  assert.equal(q.estimate.km,0);
  assert.equal(q.estimate.hour,null);
  assert.equal(q.availability,'not_checked');
  assert.equal(estimate(pricing,{service:'consult',tier:'eco',zoneId:'phone',night:false,group:false}).callOut,
    pricing.consult.price);
});
test('unpriced specialties are unavailable, never fallback to generic price',()=>{
  assert.equal(quoteSpecializedConsultation(pricing,policy,'air').state,'tariff_unavailable');
  assert.throws(()=>quoteSpecializedConsultation(pricing,policy,'tow'),/invalid_consult_specialty/);
});
test('requires exact current specialty, revision and price',()=>{
  const c={specialty:'electric',revision:'test-v1',total:90_000};
  assert.equal(validateConsultConsent(pricing,policy,'electric',c).total,90_000);
  assert.throws(()=>validateConsultConsent(pricing,policy,'diag',c),/confirmation_required/);
  assert.throws(()=>validateConsultConsent(pricing,{...policy,revision:'test-v2'},'electric',c),/confirmation_required/);
  assert.throws(()=>validateConsultConsent(pricing,{...policy,prices:{electric:95_000}},'electric',c),/confirmation_required/);
  assert.throws(()=>validateConsultConsent(pricing,policy,'air',c),/tariff_unavailable/);
});
test('rejects invalid policy amounts and unknown specialties',()=>{
  for(const price of [0,-1,1.5,NaN,Infinity,'90000',100_000_001])
    assert.throws(()=>parseConsultTariffPolicy({revision:'test-v1',prices:{electric:price}}),/invalid_consult_tariff_policy/);
  assert.throws(()=>parseConsultTariffPolicy({revision:'',prices:{}}));
  assert.throws(()=>parseConsultTariffPolicy({revision:'v1',prices:{tow:100}}));
});
test('remote capability and availability must be explicit, not based on roadside skills',()=>{
  const candidate:RemoteCapability={active:true,consultationEnabled:true,remoteSpecialties:['electric'],availableForConsultation:true};
  assert.equal(eligibleForRemoteConsultation(candidate,'electric'),true);
  assert.equal(eligibleForRemoteConsultation(candidate,'diag'),false);
  assert.equal(eligibleForRemoteConsultation({...candidate,remoteSpecialties:[],roadSpecialties:['electric']} as RemoteCapability,'electric'),false);
  assert.equal(eligibleForRemoteConsultation({...candidate,availableForConsultation:false},'electric'),false);
  assert.equal(eligibleForRemoteConsultation({...candidate,active:false},'electric'),false);
  assert.equal(eligibleForRemoteConsultation({...candidate,consultationEnabled:false},'electric'),false);
});
