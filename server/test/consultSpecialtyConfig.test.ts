import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTariffEdit,parseRemotePreferenceEdit,readRemotePreference,
  readConsultTariffSnapshot,ConsultSpecialtyConfig } from '../src/services/consultSpecialtyConfig.ts';
import { registerConsultSpecialtyConfigRoutes } from '../src/http/consultSpecialtyConfigRoutes.ts';
import { Router } from '../src/http/router.ts';
import type { Db,Queryable } from '../src/db/index.ts';

test('strict tariff editing requires expected revision and valid price map',()=>{
  assert.deepEqual(parseTariffEdit({expectedRevision:null,prices:{diag:90000}}),
    {expectedRevision:null,prices:{diag:90000}});
  for(const body of [{prices:{}},{expectedRevision:null,prices:{diag:0}},
    {expectedRevision:'v1',prices:{tow:10000}},{expectedRevision:'v1',prices:{},revision:'v2'}])
    assert.throws(()=>parseTariffEdit(body));
});
test('remote preference is explicit, canonical and independent of roadside fields',()=>{
  assert.deepEqual(readRemotePreference({specialties:['diag']}),{revision:null,enabled:false,specialties:[]});
  assert.deepEqual(parseRemotePreferenceEdit({expectedRevision:null,enabled:true,specialties:['diag','electric']}).preference,
    {revision:null,enabled:true,specialties:['electric','diag']});
  for(const specialties of [[],['diag','diag'],['tow']])
    assert.throws(()=>parseRemotePreferenceEdit({expectedRevision:null,enabled:true,specialties}));
  assert.throws(()=>readRemotePreference({remoteConsultation:{enabled:true,specialties:['diag']}}));
});
test('fresh canonical pricing snapshot does not invent a specialized rate',async()=>{
  const q={one:async()=>({value:{consultSpecialtyTariff:{revision:'v1',prices:{diag:90000}}}})} as unknown as Queryable;
  const s=await readConsultTariffSnapshot(q);
  assert.equal(s.policy?.prices.diag,90000);
  assert.equal(s.pricing.consult.price,70000);
  assert.equal((await readConsultTariffSnapshot({one:async()=>null} as unknown as Queryable)).policy,null);
  await assert.rejects(readConsultTariffSnapshot({one:async()=>({value:{consultSpecialtyTariff:{}}})} as unknown as Queryable));
});
test('default-off registrar and unsupported DB cannot expose settings',async()=>{
  const db={driver:'mini'} as Db;const r=new Router();
  registerConsultSpecialtyConfigRoutes(r,db);
  assert.equal(r.match('PUT','/api/admin/consult-specialty-tariff'),null);
  registerConsultSpecialtyConfigRoutes(r,db,true);
  assert.ok(r.match('PUT','/api/admin/consult-specialty-tariff'));
  await assert.rejects(new ConsultSpecialtyConfig(db).adminRead('actor'),/consult_config_unavailable/);
});
