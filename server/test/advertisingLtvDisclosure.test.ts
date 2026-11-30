import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {calculateAdvertisingObservedLtv as calculate} from '../src/domain/advertisingObservedLtv.ts';
import {projectAdvertisingLtvDisclosure as project} from '../src/domain/advertisingLtvDisclosure.ts';
import {AdvertisingObservedLtvReport,type ObservedLtvSource} from '../src/services/advertisingObservedLtvReport.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';
import type {Queryable} from '../src/db/index.ts';

const id='3b241101-e2bb-4255-8caf-4136c566a962';
const hidden='8a241101-e2bb-4255-8caf-4136c566a962';
const period={cohortFrom:'2026-09-01',cohortToExclusive:'2026-10-01',observedToExclusive:'2026-11-30'};
const scope={...period,policyId:'fixture-v1',currency:'RUB'};
const limits={policyId:'fixture-v1',earliestCohortDate:'2026-07-01',maxCohortDays:31,maxLookbackDays:180};
const now=()=>new Date('2026-12-01T09:00:00Z');
const actor=(id:string):AuthUser=>({id,phone:'synthetic',name:null,roles:['admin'],status:'active',owner_id:null});
const row={bucket:id,acquiredCustomers:20,payingCustomers:8,netCommissionKopecks:'15000',
  variableCostKopecks:'3000',acquisitionCoverage:'complete',financeCoverage:'complete',costCoverage:'complete'};
const proof={bucket:id,acquiredSubjects:20,payingSubjects:8,feeSubjects:8,costSubjects:6};
const exact=calculate({scope,campaignIds:[id,hidden],rows:[row,{...row,bucket:hidden}]});
const evidence={scope,rows:[proof,{...proof,bucket:hidden,feeSubjects:1}]};

test('suppress entire insufficient bucket without totals or contributor counts',()=>{
  const result=project(exact,evidence,5);
  assert.deepEqual(result.rows,exact.rows.filter(r=>r.bucket===id));
  assert.equal(result.coverage,'restricted');
  assert.equal(JSON.stringify(result).includes(hidden),false);
  assert.equal(JSON.stringify(result).includes('feeSubjects'),false);
  assert.equal(project(exact,{scope,rows:[]},5).rows.length,0);
  assert.equal(project(exact,{scope,rows:[proof,{...proof,bucket:hidden}]},5).coverage,'eligible');
});

test('complementary small cells and unknown evidence cannot expose an exact amount',()=>{
  const sample=(overrides:Partial<typeof row>,p:Partial<typeof proof>)=>{
    const report=calculate({scope,campaignIds:[id],rows:[{...row,...overrides}]});
    return project(report,{scope,rows:[{...proof,...p}]},5);
  };
  assert.equal(sample({payingCustomers:18},{payingSubjects:18}).rows.length,0);
  assert.equal(sample({payingCustomers:0},{payingSubjects:0}).rows.length,0);
  assert.equal(sample({},{feeSubjects:19}).rows.length,0);
  assert.equal(sample({},{costSubjects:2}).rows.length,0);
  const partial=calculate({scope,campaignIds:[id],rows:[{...row,payingCustomers:null,
    netCommissionKopecks:null,variableCostKopecks:null,financeCoverage:'partial',costCoverage:'unavailable'}]});
  const result=project(partial,{scope,rows:[{...proof,payingSubjects:null,feeSubjects:null,costSubjects:null}]},5);
  assert.equal(result.rows[0].acquiredCustomers,20);
  assert.equal(result.rows[0].observedNetCommissionPerAcquiredCustomerKopecks,null);
});

test('invalid scope, identity, counts and policy fail closed',()=>{
  for(const bad of [{...evidence,scope:{...scope,observedToExclusive:'2026-11-29'}},
    {...evidence,rows:[proof,proof]}, {...evidence,rows:[{...proof,bucket:'direct'}]},
    {...evidence,rows:[{...proof,acquiredSubjects:19}]},
    {...evidence,rows:[{...proof,payingSubjects:7}]},
    {...evidence,rows:[{...proof,costSubjects:21}]},
    {...evidence,rows:[{...proof,payerId:id}]}])
    assert.throws(()=>project(exact,bad,5),/Invalid LTV disclosure/);
  assert.throws(()=>project(exact,evidence,1),/Invalid LTV disclosure/);
});

test('restricted report uses fixed copied configuration and one read-only snapshot',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    let connection:Queryable|undefined,sourceScope:unknown,calls=0;
    const source:ObservedLtvSource=async(q,s)=>{
      calls++;connection=q;sourceScope=s;
      assert.deepEqual(s,scope);
      return {scope:s,campaignIds:[id,hidden],rows:[row,{...row,bucket:hidden}]};
    };
    const config={period:{...period},minDistinctSubjects:5,evidence:async(q:Queryable,s:unknown)=>{
      assert.equal(q,connection);assert.equal(s,sourceScope);
      assert.equal((await q.one<{transaction_read_only:string}>('show transaction_read_only'))?.transaction_read_only,'on');
      assert.equal((await q.one<{transaction_isolation:string}>('show transaction_isolation'))?.transaction_isolation,'repeatable read');
      return evidence;
    }};
    const disabled=new AdvertisingObservedLtvReport(t.db,source,limits,now);
    await assert.rejects(disabled.readRestricted(actor(admin.id)),/not configured/);
    assert.equal(calls,0);
    const report=new AdvertisingObservedLtvReport(t.db,source,limits,now,config);
    config.period.cohortFrom='2026-08-01';config.minDistinctSubjects=100;
    const result=await report.readRestricted(actor(admin.id));
    assert.deepEqual(result.rows,exact.rows.filter(r=>r.bucket===id));
    const broken=new AdvertisingObservedLtvReport(t.db,source,limits,now,
      {...config,period,evidence:async()=>null});
    await assert.rejects(broken.readRestricted(actor(admin.id)),/Invalid LTV disclosure/);
    await assert.rejects(report.readRestricted({...actor(admin.id),roles:['moderator']}),
      e=>e instanceof HttpError&&e.status===403);
    const revoked=new AdvertisingObservedLtvReport(t.db,source,limits,now,{
      period,minDistinctSubjects:5,evidence:async()=>{
        await t.db.query("update users set roles=array['client'] where id=$1",[admin.id]);
        return evidence;
      }});
    await assert.rejects(revoked.readRestricted(actor(admin.id)),e=>e instanceof HttpError&&e.status===403);
  }finally{await t.close();}
});
