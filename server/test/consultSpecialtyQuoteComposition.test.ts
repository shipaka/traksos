import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db} from '../src/db/index.ts';
import {Router} from '../src/http/router.ts';
import {registerConsultSpecialtyQuoteRoutes,CONSULT_QUOTE_PATH,CONSULT_CONSENT_PATH,CONSULT_PENDING_RESERVE_PATH,CONSULT_PENDING_READ_PATH,CONSULT_RECEIPT_PATH} from '../src/http/consultSpecialtyQuoteRoutes.ts';
import {composeConsultSpecialtyQuoteOnly} from '../src/services/consultSpecialtyQuoteComposition.ts';
const actor='00000000-0000-4000-8000-000000000001',h='a'.repeat(64);
const rule={windowSeconds:60,session:1,actor:2,global:3};
const c={enabled:true,production:true,sandbox:false,ttlMs:10000,auditPrivilegesReady:true,admissionSchemaReady:true,offerAuthorityReady:true,
  tariff:{enabled:true,specialties:['electric'],approvers:[actor]},admission:{issue:rule,pending_reserve:rule,pending_read:rule,consent:rule,receipt:rule}};
const db={driver:'pg',async tx(){throw Error('unexpected DB access');}} as unknown as Db;
const auth={async authenticate(){return null;}};
test('explicit policy and release gates required even for quote-only',()=>{
  for(const config of [{...c,enabled:false},{...c,sandbox:true},{...c,offerAuthorityReady:false},{...c,auditPrivilegesReady:false},{...c,admissionSchemaReady:false},{...c,ttlMs:300001},{...c,tariff:{...c.tariff,approvers:[]}}])
    assert.equal(composeConsultSpecialtyQuoteOnly(db,auth,config),null);
});
test('quote-only cannot register pending, consent or receipt even if switches requested',async()=>{
  const d=composeConsultSpecialtyQuoteOnly(db,auth,c);assert.ok(d);
  assert.equal(d.consume,undefined);assert.equal(d.reservePending,undefined);assert.equal(d.receipt,undefined);
  const r=new Router();registerConsultSpecialtyQuoteRoutes(r,d,{enabled:true,production:true,sandbox:false,pg:true,pendingEnabled:true,consentEnabled:true,receiptEnabled:true});
  assert.ok(r.match('POST',CONSULT_QUOTE_PATH));
  for(const path of [CONSULT_CONSENT_PATH,CONSULT_PENDING_RESERVE_PATH,CONSULT_PENDING_READ_PATH,CONSULT_RECEIPT_PATH])assert.equal(r.match('POST',path),null);
  const b={scope:{actorId:actor,clientId:actor,vehicleId:null},sessionHash:h};
  for(const lane of ['consent','pending_reserve','receipt'] as const)assert.equal(await d.reserve(b,lane),false);
});
