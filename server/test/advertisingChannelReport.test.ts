import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {AdvertisingChannelReport,type AdvertisingReportSource} from '../src/services/advertisingChannelReport.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';

const actor=(id:string):AuthUser=>({id,phone:'synthetic',name:null,roles:['admin'],status:'active',owner_id:null});
const now=()=>new Date('2026-12-01T09:00:00Z');
const input={week:'2026-11-23'};
const forbidden=(e:unknown)=>e instanceof HttpError&&e.status===403;
const invalid=(e:unknown)=>e instanceof HttpError&&e.status===400;

test('internal advertising report reads only for live authorized admin in one read-only snapshot',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const client=await t.login('+79996543001','client');
    let calls=0;
    const source:AdvertisingReportSource=async(q,scope)=>{
      calls++;
      assert.deepEqual(scope,{from:'2026-11-23',toExclusive:'2026-11-30',policyId:'fixture-v1',currency:'RUB'});
      assert.equal(Object.isFrozen(scope),true);
      const mode=await q.one<{transaction_read_only:string}>('show transaction_read_only');
      const isolation=await q.one<{transaction_isolation:string}>('show transaction_isolation');
      assert.equal(mode?.transaction_read_only,'on');
      assert.equal(isolation?.transaction_isolation,'repeatable read');
      return {...scope,campaignIds:[],rows:[{bucket:'unknown',visits:null,registrations:0,
        submittedOrders:0,paidOrders:0,netCommissionKopecks:null,adCostKopecks:null}]};
    };
    const report=new AdvertisingChannelReport(t.db,source,'fixture-v1',now);
    const result=await report.read(actor(admin.id),input);
    assert.equal(result.timezone,'UTC');
    assert.equal(result.rows[0].visits,null);
    assert.equal(result.rows[0].registrations,0);
    assert.equal(result.rows[0].netCommissionToAdSpend,null);
    await assert.rejects(report.read(actor(client.id),input),forbidden);
    await assert.rejects(report.read({...actor(admin.id),roles:['moderator']},input),forbidden);
    await assert.rejects(report.read({...actor(admin.id),owner_id:client.id},input),forbidden);
    await t.db.query('update users set delete_requested_at=now() where id=$1',[admin.id]);
    await assert.rejects(report.read(actor(admin.id),input),forbidden);
    await t.db.query("update users set delete_requested_at=null, roles=array['client'] where id=$1",[admin.id]);
    await assert.rejects(report.read(actor(admin.id),input),forbidden);
    assert.equal(calls,1);
  }finally{await t.close();}
});

test('period and adapter scope are strict; invalid source never becomes a zero report',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    let calls=0;
    const source:AdvertisingReportSource=async(_q,scope)=>{
      calls++;
      return {...scope,policyId:'other-policy',campaignIds:[],rows:[]};
    };
    const report=new AdvertisingChannelReport(t.db,source,'fixture-v1',now);
    for(const bad of [{week:'2026-11-24'},{week:'2026-11-30'},{week:'2026-02-30'},
      {week:'2026-01-05'},{...input,policyId:'override'},null])
      await assert.rejects(report.read(actor(admin.id),bad),invalid);
    assert.equal(calls,0);
    await assert.rejects(report.read(actor(admin.id),input),/Invalid advertising report source/);
    const wrongPeriod=new AdvertisingChannelReport(t.db,async(_q,s)=>({...s,from:'2026-11-16',campaignIds:[],rows:[]}),'fixture-v1',now);
    await assert.rejects(wrongPeriod.read(actor(admin.id),input),/Invalid advertising report source/);
    const invalidRows=new AdvertisingChannelReport(t.db,async(_q,s)=>({...s,campaignIds:[],rows:[{bucket:'direct'}]}),'fixture-v1',now);
    await assert.rejects(invalidRows.read(actor(admin.id),input),/Invalid advertising aggregate/);
    const mutator=new AdvertisingChannelReport(t.db,async(q,s)=>{
      await q.query('update users set name=$2 where id=$1',[admin.id,'unsafe fixture']);
      return {...s,campaignIds:[],rows:[]};
    },'fixture-v1',now);
    await assert.rejects(mutator.read(actor(admin.id),input),e=>(e as {code?:string}).code==='25006');
    assert.throws(()=>new AdvertisingChannelReport(t.db,source,'',now),/Invalid advertising report policy/);
  }finally{await t.close();}
});
