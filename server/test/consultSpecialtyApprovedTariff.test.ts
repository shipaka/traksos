import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {approvedConsultTariffFromSettings,consultPricingDigest,type ConsultTariffApprovalConfig} from '../src/services/consultSpecialtyApprovedTariff.ts';

const admin='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
const config:ConsultTariffApprovalConfig={enabled:true,specialties:['electric','diag'],approvers:[admin]};
const pricing={consult:{price:70000,backDiscount:20000,backHours:48,autoCloseHours:24,specialtyEnabled:true,specialtyPrices:{electric:95000,diag:120000}},roundTo:5000};
function fixture(){
  let stored:unknown=structuredClone(pricing),update:string|null='101',actor:string|null=admin;
  let approval:{id:string;action:string;actor_id:string|null;data:unknown}|null={id:'102',action:'consult.tariff.approved',actor_id:admin,data:{settingsAuditId:'101',pricingDigest:consultPricingDigest(pricing)}};
  const calls:string[]=[];
  const q={
    async query(sql:string,p:unknown[]){calls.push(sql);assert.deepEqual(p,['traksos-settings:pricing']);return [];},
    async one(sql:string,p:unknown[]=[]){calls.push(sql);
      if(sql.includes('from settings'))return {value:stored};
      if(sql.includes("action='settings.update'"))return update===null?null:{id:update};
      if(sql.includes('consult.tariff.approved'))return approval;
      if(sql.includes('from users'))return actor===p[0]?{id:actor}:null;
      throw new Error('unexpected SQL '+sql);
    }
  } as unknown as Queryable;
  const resolve=approvedConsultTariffFromSettings(config);
  return {q,calls,resolve,run:(s:Record<string,unknown>=pricing,k='electric')=>resolve(q,s,k),
    stored:(v:unknown)=>{stored=v;},update:(v:string|null)=>{update=v;},actor:(v:string|null)=>{actor=v;},
    patchApproval:(v:Partial<NonNullable<typeof approval>>)=>{approval={...approval!,...v};},removeApproval:()=>{approval=null;}};
}
test('digest is key-order independent and binds entire snapshot',()=>{
  assert.equal(consultPricingDigest({a:1,b:{c:2,d:3}}),consultPricingDigest({b:{d:3,c:2},a:1}));
  assert.notEqual(consultPricingDigest(pricing),consultPricingDigest({...pricing,roundTo:100}));
  assert.equal(consultPricingDigest({a:undefined}),null);
  const cyclic:Record<string,unknown>={};cyclic.self=cyclic;assert.equal(consultPricingDigest(cyclic),null);
});
test('default-off and invalid approval configuration never touch database',async()=>{
  const f=fixture();
  for(const c of [{...config,enabled:false},{...config,specialties:[]},{...config,specialties:['tow']},{...config,approvers:[admin,admin]}]){
    assert.equal(await approvedConsultTariffFromSettings(c)(f.q,pricing,'electric'),null);
  }
  assert.equal(f.calls.length,0);
});
test('approved current canonical amounts, not general default consultation price',async()=>{
  const f=fixture();
  assert.deepEqual(await f.run(),{enabled:true,revision:'consult-audit:102',specialties:{electric:95000,diag:120000}});
  assert.equal(f.calls.length,5);assert.ok(f.calls[0].includes('advisory'));
  assert.ok(f.calls.slice(1).every(sql=>sql.includes('for share')));
});
test('missing explicit specialization, disabled tariff or invalid registry entry rejects before DB',async()=>{
  const f=fixture();
  assert.equal(await f.run(pricing,'tow'),null);
  assert.equal(await f.run({consult:{price:70000}}),null);
  assert.equal(await f.run({...pricing,consult:{...pricing.consult,specialtyEnabled:false}}),null);
  assert.equal(await f.run({...pricing,consult:{...pricing.consult,specialtyPrices:{electric:0}}}),null);
  assert.equal(await f.run({...pricing,consult:{...pricing.consult,specialtyPrices:{electric:95000,unknown:1}}}),null);
  assert.equal(f.calls.length,0);
});
test('different settings row or subsequent edit even with identical values invalidates approval',async()=>{
  const f=fixture();f.stored({...pricing,roundTo:100});assert.equal(await f.run(),null);
  const g=fixture();g.update('103');assert.equal(await g.run(),null);
  const h=fixture();h.update(null);assert.equal(await h.run(),null);
});
test('absence, revocation, stale digest, malformed or wrong approver never authorizes',async()=>{
  const f=fixture();f.removeApproval();assert.equal(await f.run(),null);
  const g=fixture();g.patchApproval({action:'consult.tariff.revoked'});assert.equal(await g.run(),null);
  const h=fixture();h.patchApproval({data:{settingsAuditId:'101',pricingDigest:'bad'}});assert.equal(await h.run(),null);
  const i=fixture();i.patchApproval({actor_id:other});assert.equal(await i.run(),null);
  const j=fixture();j.actor(null);assert.equal(await j.run(),null);
  const k=fixture();k.patchApproval({id:'9223372036854775808'});assert.equal(await k.run(),null);
});
