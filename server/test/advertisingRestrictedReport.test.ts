import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {AdvertisingChannelReport,type AdvertisingCoverageSource,type AdvertisingReportSource} from '../src/services/advertisingChannelReport.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';
import type {Queryable} from '../src/db/index.ts';

const actor=(id:string):AuthUser=>({id,phone:'synthetic',name:null,roles:['admin'],status:'active',owner_id:null});
const now=()=>new Date('2026-12-01T09:00:00Z');
const input={week:'2026-11-23'};
const campaign='3b241101-e2bb-4255-8caf-4136c566a962';
const row={bucket:campaign,visits:20,registrations:10,submittedOrders:8,paidOrders:6,
  netCommissionKopecks:'-100',adCostKopecks:'400'};
const coverage={bucket:campaign,visits:15,registrations:9,submittedOrders:7,paidOrders:5,
  netCommissionKopecks:5,adCostKopecks:5};
const forbidden=(e:unknown)=>e instanceof HttpError&&e.status===403;

test('restricted report uses one authorized read-only snapshot and no untrusted configuration',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    let metricConnection:Queryable|undefined,metricScope:unknown,metricCalls=0,evidenceCalls=0;
    const source:AdvertisingReportSource=async(q,s)=>{
      metricCalls++;metricConnection=q;metricScope=s;
      return {...s,campaignIds:[campaign],rows:[row,{...row,bucket:'unknown'}]};
    };
    const evidence:AdvertisingCoverageSource=async(q,s)=>{
      evidenceCalls++;
      assert.equal(q,metricConnection);assert.equal(s,metricScope);
      assert.equal((await q.one<{transaction_read_only:string}>('show transaction_read_only'))?.transaction_read_only,'on');
      assert.equal((await q.one<{transaction_isolation:string}>('show transaction_isolation'))?.transaction_isolation,'repeatable read');
      return {...s,timezone:'UTC',rows:[coverage,{...coverage,bucket:'unknown',paidOrders:1}]};
    };
    const config={evidence,minDistinctSubjects:5};
    const report=new AdvertisingChannelReport(t.db,source,'fixture-v1',now,config);
    config.minDistinctSubjects=100;
    const output=await report.readRestricted(actor(admin.id),input);
    assert.deepEqual(output.rows,[{...row,netCommissionToAdSpend:'-0.2500'}]);
    assert.equal(output.coverage,'restricted');
    await assert.rejects(report.readRestricted(actor(admin.id),{...input,minDistinctSubjects:2}),e=>e instanceof HttpError&&e.status===400);
    await assert.rejects(report.readRestricted({...actor(admin.id),roles:['client']},input),forbidden);
    await t.db.query('update users set delete_requested_at=now() where id=$1',[admin.id]);
    await assert.rejects(report.readRestricted(actor(admin.id),input),forbidden);
    assert.equal(metricCalls,1);assert.equal(evidenceCalls,1);
  }finally{await t.close();}
});

test('unconfigured, malformed and failing evidence never fall back to an exact report',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    let calls=0;
    const source:AdvertisingReportSource=async(_q,s)=>{
      calls++;return {...s,campaignIds:[campaign],rows:[row]};
    };
    const disabled=new AdvertisingChannelReport(t.db,source,'fixture-v1',now);
    await assert.rejects(disabled.readRestricted(actor(admin.id),input),/not configured/);
    assert.equal(calls,0);
    assert.equal((await disabled.read(actor(admin.id),input)).rows.length,1);
    for(const evidence of [
      async()=>null,
      async()=>{throw Error('fixture unavailable');},
      async(_q:Queryable,s:Parameters<AdvertisingCoverageSource>[1])=>({...s,policyId:'wrong',timezone:'UTC',rows:[coverage]}),
    ]){
      const report=new AdvertisingChannelReport(t.db,source,'fixture-v1',now,{evidence,minDistinctSubjects:5});
      await assert.rejects(report.readRestricted(actor(admin.id),input),/Invalid advertising disclosure|fixture unavailable/);
    }
    assert.throws(()=>new AdvertisingChannelReport(t.db,source,'fixture-v1',now,{evidence:async()=>null,minDistinctSubjects:1}),/Invalid advertising disclosure configuration/);
  }finally{await t.close();}
});
