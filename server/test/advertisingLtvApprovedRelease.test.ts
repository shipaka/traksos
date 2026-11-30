import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {Router,HttpError,type AuthUser,type AuthedCtx} from '../src/http/router.ts';
import {calculateAdvertisingObservedLtv} from '../src/domain/advertisingObservedLtv.ts';
import {createApprovedLtvReleaseReader} from '../src/services/advertisingLtvApprovedRelease.ts';
import {registerAdvertisingLtvReleaseRoutes} from '../src/http/advertisingLtvReleaseRoutes.ts';

const now=()=>new Date('2026-12-01T10:00:00.000Z');
function fixture(){
  const result=calculateAdvertisingObservedLtv({
    scope:{cohortFrom:'2026-09-01',cohortToExclusive:'2026-10-01',observedToExclusive:'2026-11-30',
      policyId:'fixture-v1',currency:'RUB'},
    campaignIds:[],rows:[{bucket:'direct',acquiredCustomers:10,payingCustomers:4,
      netCommissionKopecks:'15000',variableCostKopecks:null,acquisitionCoverage:'complete',
      financeCoverage:'complete',costCoverage:'unavailable'}],
  });
  return {releaseId:'3b241101-e2bb-4255-8caf-4136c566a962',approvedAt:'2026-12-01T09:00:00.000Z',
    expiresAt:'2026-12-02T09:00:00.000Z',report:{...result,coverage:'restricted'}};
}

test('approved artifact is immutable across reads, expires and never auto-updates',()=>{
  let t=now();
  const raw=fixture(),reader=createApprovedLtvReleaseReader(raw,()=>t);
  const original=reader()!;
  assert.equal(original.report.rows[0].observedNetCommissionPerAcquiredCustomerKopecks,'1500.0000');
  raw.report.rows[0].netCommissionKopecks='1';
  original.report.rows[0].netCommissionKopecks='2';
  assert.equal(reader()!.report.rows[0].netCommissionKopecks,'15000');
  t=new Date('2026-12-02T09:00:00.000Z');
  assert.equal(reader(),null);
  t=new Date('2026-12-01T08:00:00.000Z');
  assert.equal(reader(),null);
  assert.equal(createApprovedLtvReleaseReader(undefined,now)(),null);
});

test('reject exact shape, invented metrics, small visible groups and unexpected fields',()=>{
  const f=fixture();
  const {coverage,...exact}=f.report;
  assert.throws(()=>createApprovedLtvReleaseReader({...f,report:exact},now),/Invalid approved/);
  const row=f.report.rows[0];
  for(const rows of [
    [{...row,observedNetCommissionPerAcquiredCustomerKopecks:'999.0000'}],
    [{...row,customerId:f.releaseId}],
    [{...row,payingCustomers:1}],
    [row,row],
  ])assert.throws(()=>createApprovedLtvReleaseReader({...f,report:{...f.report,rows}},now));
  assert.throws(()=>createApprovedLtvReleaseReader({...f,approvedAt:'2026-11-29T09:00:00.000Z'},now),
    /Invalid LTV release dates/);
});

test('registrar is default off, rejects query overrides and revalidates session and live admin',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const actor:AuthUser={id:admin.id,phone:'synthetic',name:null,roles:['admin'],status:'active',owner_id:null};
    const path='/api/admin/advertising/observed-ltv';
    const ctx={user:actor,query:new URLSearchParams(),req:{headers:{authorization:'Bearer fixture'}}} as AuthedCtx;
    let calls=0, revokeOn=Infinity;
    const auth={authenticate:async(token:string|null|undefined)=>{
      calls++;return token==='fixture'&&calls<revokeOn?actor:null;
    }};
    const invoke=async(r:Router,p:string,c:AuthedCtx=ctx)=>r.match('GET',p)!.route.handler(c);
    const disabled=new Router();
    registerAdvertisingLtvReleaseRoutes(disabled,t.db,auth,undefined,now);
    assert.deepEqual(await invoke(disabled,path+'/capability'),{enabled:false});
    await assert.rejects(invoke(disabled,path),e=>e instanceof HttpError&&e.status===403);
    const enabled=new Router();
    registerAdvertisingLtvReleaseRoutes(enabled,t.db,auth,{enabled:true,approvedRelease:fixture()},now);
    assert.deepEqual(await invoke(enabled,path+'/capability'),{enabled:true});
    assert.equal((await invoke(enabled,path) as ReturnType<typeof fixture>).releaseId,fixture().releaseId);
    await assert.rejects(invoke(enabled,path,{...ctx,query:new URLSearchParams('cohortFrom=2026-01-01')}),
      e=>e instanceof HttpError&&e.status===400);
    revokeOn=calls+2;
    await assert.rejects(invoke(enabled,path),e=>e instanceof HttpError&&e.status===401);
    revokeOn=Infinity;
    await t.db.query('update users set delete_requested_at=now() where id=$1',[admin.id]);
    await assert.rejects(invoke(enabled,path),e=>e instanceof HttpError&&e.status===403);
  }finally{await t.close();}
});
