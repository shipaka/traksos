import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok,type T} from './helpers.ts';
import {privatePartnerDispatchReport} from '../src/services/partnerDispatchReport.ts';
import type {AuthUser} from '../src/http/router.ts';

let t:T,orderId:string,masterId:string,otherId:string;
before(async()=>{
  t=await setup();
  const client=await t.login('+79995771901','client');
  for(const audience of ['client','privacy']){
    const current=ok(await t.api('GET','/api/offers/current/'+audience));
    if(current?.id)ok(await t.api('POST','/api/offers/'+current.id+'/accept',{},client.token));
  }
  // Create the request before registering performers so dispatch cannot race this fixture.
  const order=ok(await t.api('POST','/api/orders',{
    service:'electric',zoneId:'spb',regionId:'spb',paymentMethod:'cash',
    description:'Учебная заявка для проверки истории предложений'
  },client.token));
  orderId=order.order.id;
  const master=await t.login('+79995771902','master');
  const other=await t.login('+79995771903','master');
  masterId=master.id;otherId=other.id;
  for(const [worker,inn] of [[master,'780000007712'],[other,'780000007713']] as const){
    ok(await t.api('PUT','/api/performer/profile',{
      kind:'master',name:'Тестовый исполнитель',specialties:['electric'],
      taxStatus:'self_employed',inn
    },worker.token));
  }
});
after(()=>t.close());

test('prospective dispatch evidence survives retries, excludes queued rows, and isolates performers',async()=>{
  // The migration and evidence recording use PostgreSQL's real clock, while setup()
  // deliberately freezes the app clock. Anchor this prospective test to the DB.
  const coverage=await t.db.one<{capture_started_at:Date;db_now:Date}>(
    'select capture_started_at,clock_timestamp() as db_now from partner_dispatch_evidence_coverage where singleton');
  assert.ok(coverage);
  const captureMs=new Date(coverage.capture_started_at).getTime();
  const first=new Date(Math.max(captureMs,new Date(coverage.db_now).getTime())+1000);
  const later=new Date(first.getTime()+8*86400000);
  const evidence=()=>t.db.query<{performer_id:string;first_observed_sent_at:Date}>(
    'select performer_id,first_observed_sent_at from partner_dispatch_evidence where order_id=$1 order by performer_id',[orderId]);
  assert.equal((await evidence()).length,0);
  assert.ok(await t.db.one('select capture_started_at from partner_dispatch_evidence_coverage where singleton'));
  await t.db.query(
    "insert into order_dispatch(order_id,performer_id,rank,status) values($1,$2,1,'queued')",[orderId,masterId]);
  assert.equal((await evidence()).length,0);
  await t.db.query(
    "update order_dispatch set status='ringing',sent_at=$3 where order_id=$1 and performer_id=$2",[orderId,masterId,first]);
  assert.equal((await evidence()).length,1);
  await t.db.query(
    "update order_dispatch set status='bidding',sent_at=$3 where order_id=$1 and performer_id=$2",[orderId,masterId,later]);
  await t.db.query('delete from order_dispatch where order_id=$1 and performer_id=$2',[orderId,masterId]);
  await t.db.query(
    "insert into order_dispatch(order_id,performer_id,rank,status,sent_at) values($1,$2,1,'bidding',$3)",[orderId,masterId,later]);
  await t.db.query(
    "insert into order_dispatch(order_id,performer_id,rank,status,sent_at) values($1,$2,2,'bidding',$3)",[orderId,otherId,later]);
  const rows=await evidence();
  assert.equal(rows.length,2);
  assert.equal(new Date(rows.find(r=>r.performer_id===masterId)!.first_observed_sent_at).getTime(),first.getTime());
  assert.equal(new Date(rows.find(r=>r.performer_id===otherId)!.first_observed_sent_at).getTime(),later.getTime());
  const actor=(id:string,roles:string[]):AuthUser=>({id,roles,status:'active',phone:'',name:null,owner_id:null});
  const clock=new Date(later.getTime()+1);
  const mine=await privatePartnerDispatchReport(t.db,actor(masterId,['master']),clock);
  const other=await privatePartnerDispatchReport(t.db,actor(otherId,['master']),clock);
  assert.equal(mine.total.personallyOffered,1);
  assert.equal(other.total.personallyOffered,1);
  // A pre-capture invitation cannot be counted, even when a later retry is observed.
  await t.db.query('update partner_dispatch_evidence set first_observed_sent_at=$3 where order_id=$1 and performer_id=$2',
    [orderId,masterId,new Date(captureMs-1000)]);
  try {
    const preCapture=await privatePartnerDispatchReport(t.db,actor(masterId,['master']),clock);
    assert.equal(preCapture.total.personallyOffered,0);
  } finally {
    await t.db.query('update partner_dispatch_evidence set first_observed_sent_at=$3 where order_id=$1 and performer_id=$2',
      [orderId,masterId,first]);
  }
  assert.notEqual(mine.weeks.find(w=>w.personallyOffered)?.weekStart,
    other.weeks.find(w=>w.personallyOffered)?.weekStart);
  assert.equal(mine.availability.observedAvailableHours,null);
  assert.equal(mine.dispatchCoverage.deviceDeliveryConfirmed,false);
  assert.equal(mine.changesCommission,false);
  assert.ok(!JSON.stringify(mine).includes(orderId));
  assert.ok(!JSON.stringify(mine).includes(otherId));
  await assert.rejects(privatePartnerDispatchReport(t.db,actor(masterId,['client']),clock),{status:403});
  await t.db.query("update users set status='blocked' where id=$1",[masterId]);
  try {
    await assert.rejects(privatePartnerDispatchReport(t.db,actor(masterId,['master']),clock),{status:403});
  } finally {
    await t.db.query("update users set status='active' where id=$1",[masterId]);
  }
});
