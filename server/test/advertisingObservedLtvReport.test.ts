import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';
import {AdvertisingObservedLtvReport} from '../src/services/advertisingObservedLtvReport.ts';
import {composeObservedLtvSource,type ObservedLtvReaders} from '../src/services/advertisingObservedLtvSource.ts';

const id='3b241101-e2bb-4255-8caf-4136c566a962';
const unused='8a241101-e2bb-4255-8caf-4136c566a962';
const input={cohortFrom:'2026-09-01',cohortToExclusive:'2026-10-01',observedToExclusive:'2026-11-30'};
const limits={policyId:'fixture-v1',earliestCohortDate:'2026-07-01',maxCohortDays:31,maxLookbackDays:180};
const now=()=>new Date('2026-12-01T09:00:00Z');
const actor=(id:string):AuthUser=>({id,phone:'synthetic',name:null,roles:['admin'],status:'active',owner_id:null});
const forbidden=(e:unknown)=>e instanceof HttpError&&e.status===403;
const invalid=(e:unknown)=>e instanceof HttpError&&e.status===400;
const readers:ObservedLtvReaders={
  registry:async(_q,s)=>({scope:s,campaignIds:[id,unused]}),
  acquisition:async(_q,s)=>({scope:s,rows:[
    {bucket:id,acquiredCustomers:4,acquisitionCoverage:'complete'},
    {bucket:'direct',acquiredCustomers:0,acquisitionCoverage:'complete'},
    {bucket:'unknown',acquiredCustomers:null,acquisitionCoverage:'partial'}]}),
  finance:async(_q,s)=>({scope:s,rows:[
    {bucket:id,payingCustomers:2,netCommissionKopecks:'15000',financeCoverage:'complete'},
    {bucket:'direct',payingCustomers:0,netCommissionKopecks:'0',financeCoverage:'complete'}]}),
  costs:async(_q,s)=>({scope:s,rows:[{bucket:id,variableCostKopecks:'3000',costCoverage:'complete'}]}),
};

test('live admin, exact source scope and one read-only snapshot for every reader',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const client=await t.login('+79996543001','client');
    const connections=new Set<unknown>(), scopes=new Set<unknown>();
    const calls:string[]=[];
    const wrap=(key:'registry'|'acquisition'|'finance'|'costs'):NonNullable<ObservedLtvReaders['costs']>=>async(q,s)=>{
      connections.add(q); scopes.add(s); calls.push(key);
      assert.equal(Object.isFrozen(s),true);
      assert.equal((await q.one<{transaction_read_only:string}>('show transaction_read_only'))?.transaction_read_only,'on');
      assert.equal((await q.one<{transaction_isolation:string}>('show transaction_isolation'))?.transaction_isolation,'repeatable read');
      return readers[key]!(q,s);
    };
    const source=composeObservedLtvSource({registry:wrap('registry'),acquisition:wrap('acquisition'),
      finance:wrap('finance'),costs:wrap('costs')});
    const report=new AdvertisingObservedLtvReport(t.db,source,limits,now);
    const result=await report.read(actor(admin.id),input);
    assert.deepEqual(result.scope,{...input,policyId:'fixture-v1',currency:'RUB'});
    assert.deepEqual(calls,['registry','acquisition','finance','costs']);
    assert.equal(connections.size,1); assert.equal(scopes.size,1);
    assert.deepEqual(result.rows.map(r=>r.bucket),[id,'direct','unknown']);
    assert.equal(result.rows[0].observedContributionPerAcquiredCustomerKopecks,'3000.0000');
    assert.equal(result.rows[1].observedNetCommissionPerAcquiredCustomerKopecks,null);
    assert.equal(result.rows[2].netCommissionKopecks,null);
    assert.equal(result.rows[2].financeCoverage,'unavailable');
    await assert.rejects(report.read(actor(client.id),input),forbidden);
    await assert.rejects(report.read({...actor(admin.id),roles:['moderator']},input),forbidden);
    await t.db.query('update users set delete_requested_at=now() where id=$1',[admin.id]);
    await assert.rejects(report.read(actor(admin.id),input),forbidden);
    await t.db.query("update users set delete_requested_at=null, roles=array['client'] where id=$1",[admin.id]);
    await assert.rejects(report.read(actor(admin.id),input),forbidden);
    assert.equal(calls.length,4);
  }finally{await t.close();}
});

test('reject future and out-of-policy dates and source overrides before reporting',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    let calls=0;
    const report=new AdvertisingObservedLtvReport(t.db,async(_q,s)=>{
      calls++;return {scope:{...s,policyId:'other'},campaignIds:[],rows:[]};
    },limits,now);
    for(const bad of [{...input,observedToExclusive:'2026-12-02'},
      {...input,cohortFrom:'2026-06-01'},{...input,cohortToExclusive:'2026-10-02'},
      {...input,cohortToExclusive:'2026-09-01'},{...input,observedToExclusive:'2026-09-30'},
      {...input,cohortFrom:'2026-09-31'},{...input,policyId:'override'},null])
      await assert.rejects(report.read(actor(admin.id),bad),invalid);
    assert.equal(calls,0);
    await assert.rejects(report.read(actor(admin.id),input),/Invalid observed LTV source scope/);
    const mutation=new AdvertisingObservedLtvReport(t.db,async(q,s)=>{
      await q.query('update users set name=$2 where id=$1',[admin.id,'unsafe fixture']);
      return {scope:s,campaignIds:[],rows:[]};
    },limits,now);
    await assert.rejects(mutation.read(actor(admin.id),input),e=>(e as {code?:string}).code==='25006');
    assert.throws(()=>new AdvertisingObservedLtvReport(t.db,composeObservedLtvSource(readers),
      {...limits,maxCohortDays:0},now),/Invalid observed LTV configuration/);
  }finally{await t.close();}
});

test('missing cost provider stays unknown; malformed or orphan source rows fail closed',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const report=(overrides:Partial<ObservedLtvReaders>)=>new AdvertisingObservedLtvReport(t.db,
      composeObservedLtvSource({...readers,...overrides}),limits,now);
    const result=await report({costs:undefined}).read(actor(admin.id),input);
    assert.equal(result.rows[0].observedNetCommissionPerAcquiredCustomerKopecks,'3750.0000');
    assert.equal(result.rows[0].observedContributionKopecks,null);
    for(const overrides of [
      {registry:async(_q,s)=>({scope:s,campaignIds:[id,id]})},
      {acquisition:async(_q,s)=>({scope:{...s,policyId:'other'},rows:[]})},
      {finance:async(_q,s)=>({scope:s,rows:[{bucket:unused,payingCustomers:1,
        netCommissionKopecks:'100',financeCoverage:'complete'}]})},
      {finance:async(_q,s)=>({scope:s,rows:[{bucket:id,payingCustomers:1,
        netCommissionKopecks:'100',financeCoverage:'partial'}]})},
      {finance:async(_q,s)=>({scope:s,rows:[{bucket:'unknown',payingCustomers:1,
        netCommissionKopecks:'100',financeCoverage:'complete'}]})},
      {costs:async(_q,s)=>({scope:s,rows:[{bucket:id,variableCostKopecks:'0',
        costCoverage:'complete',customerId:id}]})},
    ] satisfies Partial<ObservedLtvReaders>[])
      await assert.rejects(report(overrides).read(actor(admin.id),input),/Invalid LTV|Duplicate LTV|Inconsistent LTV/);
  }finally{await t.close();}
});
