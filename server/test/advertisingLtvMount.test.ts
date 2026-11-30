import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {calculateAdvertisingObservedLtv} from '../src/domain/advertisingObservedLtv.ts';
import {decodeApprovedLtv,ltvRub,ltvEnabled} from '../../web/src/screens/adminObservedLtvView.ts';

const path='/api/admin/advertising/observed-ltv';
const now=Date.parse('2026-12-01T10:00:00.000Z');
function fixture(){
  const report=calculateAdvertisingObservedLtv({
    scope:{cohortFrom:'2026-09-01',cohortToExclusive:'2026-10-01',observedToExclusive:'2026-11-30',
      policyId:'fixture-v1',currency:'RUB'},campaignIds:[],rows:[
      {bucket:'direct',acquiredCustomers:10,payingCustomers:4,netCommissionKopecks:'15000',
        variableCostKopecks:null,acquisitionCoverage:'complete',financeCoverage:'complete',costCoverage:'unavailable'},
      {bucket:'unknown',acquiredCustomers:8,payingCustomers:null,netCommissionKopecks:null,
        variableCostKopecks:null,acquisitionCoverage:'complete',financeCoverage:'partial',costCoverage:'unavailable'}],
  });
  return {releaseId:'3b241101-e2bb-4255-8caf-4136c566a962',approvedAt:'2026-12-01T08:00:00.000Z',
    expiresAt:'2026-12-02T09:00:00.000Z',report:{...report,coverage:'restricted'}};
}

test('default-off mount advertises no report',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    assert.deepEqual(await t.api('GET',path+'/capability',undefined,admin.token),{status:200,body:{enabled:false}});
    assert.equal((await t.api('GET',path,undefined,admin.token)).status,403);
  }finally{await t.close();}
});

test('explicit artifact mount allows only current admin, returns fixed release, expires',{timeout:60000},async()=>{
  const release=fixture(),t=await setup({advertisingLtvRelease:{enabled:true,approvedRelease:release}});
  try{
    const admin=await t.login('+79990000001');
    const client=await t.login('+79996543001','client');
    assert.equal((await t.api('GET',path)).status,401);
    assert.equal((await t.api('GET',path,undefined,client.token)).status,403);
    assert.deepEqual(await t.api('GET',path+'/capability',undefined,admin.token),{status:200,body:{enabled:true}});
    const response=await t.api('GET',path,undefined,admin.token);
    assert.equal(response.status,200);
    assert.deepEqual(decodeApprovedLtv(response.body,now),release);
    assert.equal((await t.api('GET',path+'?week=2026-11-23',undefined,admin.token)).status,400);
    t.clock.set('2026-12-02T09:00:00.000Z');
    assert.equal((await t.api('GET',path,undefined,admin.token)).status,503);
    assert.deepEqual(await t.api('GET',path+'/capability',undefined,admin.token),{status:200,body:{enabled:false}});
  }finally{await t.close();}
});

test('decoder distinguishes unavailable from zero, rejects wrong shape, expires and formats exact amounts',()=>{
  const f=fixture(),result=decodeApprovedLtv(f,now);
  assert.equal(ltvRub(result.report.rows[0].observedNetCommissionPerAcquiredCustomerKopecks),'15,00 ₽');
  assert.equal(ltvRub(result.report.rows[1].netCommissionKopecks),'Нет данных');
  assert.equal(ltvRub('0'),'0,00 ₽');
  assert.equal(ltvRub('123456789012345678'),'1 234 567 890 123 456,78 ₽');
  assert.equal(ltvRub('-1.2345'),'−0,012345 ₽');
  assert.equal(ltvEnabled({enabled:true}),true);
  assert.equal(ltvEnabled({enabled:true,extra:true}),false);
  assert.throws(()=>decodeApprovedLtv(f,Date.parse(f.expiresAt)));
  const row=f.report.rows[0];
  for(const rows of [[row,row],[{...row,customerId:f.releaseId}],
    [{...row,netCommissionKopecks:null}],[{...row,payingCustomers:1}]]){
    assert.throws(()=>decodeApprovedLtv({...f,report:{...f.report,rows}},now));
  }
});
