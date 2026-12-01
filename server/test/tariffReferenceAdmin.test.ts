import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Router,type AuthUser} from '../src/http/router.ts';
import {readTariffReferenceAdmin,registerTariffReferenceAdmin,type TariffReferenceSource} from '../src/http/tariffReferenceAdmin.ts';
import type {TariffReferenceAuditService} from '../src/services/tariffReferenceAudit.ts';
import {decodeReferenceView} from '../../web/src/screens/tariffReferenceModel.ts';

const admin:AuthUser={id:'fixture',phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
const unavailable={report:async()=>({referenceStatus:'signature_invalid',comparison:null,consistency:'repeatable_read'})} as unknown as TariffReferenceAuditService;
test('admin endpoint defaults disabled and does not call reference source for other roles',async()=>{
  let calls=0;
  const source:TariffReferenceSource=async()=>{calls++;return null;};
  for(const user of [null,{...admin,roles:['moderator']},{...admin,status:'blocked'}])
    await assert.rejects(readTariffReferenceAdmin(user,unavailable,source),{status:403});
  assert.equal(calls,0);
  assert.deepEqual(await readTariffReferenceAdmin(admin,unavailable),{state:'disabled'});
  assert.deepEqual(await readTariffReferenceAdmin(admin,unavailable,source),{state:'unconfigured'});
  assert.equal(calls,1);
});
test('route is read-only and has admin authentication metadata',()=>{
  const router=new Router();
  registerTariffReferenceAdmin(router,unavailable);
  assert.deepEqual(router.match('GET','/api/admin/offers/reference-audit')?.route.auth,['admin']);
  assert.equal(router.match('POST','/api/admin/offers/reference-audit'),null);
});
test('invalid signature remains a failure and is not shown as a match',async()=>{
  const result=await readTariffReferenceAdmin(admin,unavailable,async()=>({envelope:'not real',trust:null}));
  assert.deepEqual(result,{state:'signature_invalid'});
  assert.deepEqual(decodeReferenceView(result),result);
});
const view=()=>({state:'verified',asOf:'2026-12-01T10:00:00.000Z',effectiveAt:'2026-12-01T00:00:00.000Z',
  expiresAt:'2026-12-02T00:00:00.000Z',consistency:'repeatable_read',coverage:'selected_rules_only',
  counts:{matching:48,different:1,current_unknown:0,reference_unknown:0},
  differences:[{id:'client.feePct',status:'different'}],offerBindings:['client','performer','insurer','inspection'].map(audience=>({audience,status:'matching_stored_record',externalContent:'not_referenced'})),
  taxCoverage:'not_assessed',legalValidity:'not_assessed'});
test('reference UI rejects incomplete, contradictory and expired report data',()=>{
  assert.equal(decodeReferenceView(view())?.state,'verified');
  assert.equal(decodeReferenceView({...view(),differences:[]}),null);
  assert.equal(decodeReferenceView({...view(),taxCoverage:'verified'}),null);
  assert.equal(decodeReferenceView({...view(),expiresAt:view().asOf}),null);
  const x=view();x.offerBindings[1].audience='client';
  assert.equal(decodeReferenceView(x),null);
});
