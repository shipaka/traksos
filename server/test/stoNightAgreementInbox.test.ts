import assert from 'node:assert/strict';
import test from 'node:test';
import type { Queryable } from '../src/db/index.ts';
import { storeNightAgreementInbox } from '../src/services/stoNightAgreementInbox.ts';

const booking='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const center='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const owner='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const partner='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const driver='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const input={bookingId:booking,revision:2,policyVersion:'p1',maxDaily:5};

function fixture(){
  const b={id:booking,center_id:center,client_id:owner,status:'expected',revision:'7'};
  const c={id:center,owner_id:partner,paused:false,revision:'9'};
  const event={revision:'2',actor_id:owner,snapshot:{bookingId:booking,centerId:center,
    revision:2,bookingRevision:'7',scheduleRevision:'9:p1',startMs:12345}};
  const accounts=[
    {id:owner,roles:['client'],status:'active',owner_id:null,deleted_at:null,delete_requested_at:null,preview_valid:true},
    {id:partner,roles:['service'],status:'active',owner_id:null,deleted_at:null,delete_requested_at:null,preview_valid:true},
  ];
  let marked=false, fail=false, deliveredToday=0;
  const marks:unknown[][]=[];
  const inbox:unknown[][]=[];
  const one=async<T>(sql:string,_params?:unknown[]):Promise<T|null>=>{
    if(sql.includes('from service_bookings'))return b as T;
    if(sql.includes('from service_centers'))return c as T;
    if(sql.includes('from sto_night_agreement_revisions'))return event as T;
    if(sql.includes('select count(*)::int as n'))return {n:deliveredToday,at:'2026-12-01T10:00:00Z'} as T;
    if(sql.includes('insert into sto_night_inbox_marks')){
      if(marked)return null;
      marked=true;marks.push(_params??[]);return {revision:2} as T;
    }
    throw new Error('unexpected one');
  };
  const query=async<T>(sql:string,params?:unknown[]):Promise<T[]>=>{
    if(sql.includes('from users'))return accounts as T[];
    if(sql.includes('insert into notifications')){
      if(fail)throw new Error('inbox unavailable');
      inbox.push(params??[]);return [];
    }
    throw new Error('unexpected query');
  };
  const q:Queryable={one,query};
  return {q,b,c,event,accounts,inbox,marks,fail:()=>{fail=true;},setDelivered:(n:number)=>{deliveredToday=n;}};
}
test('notifies exact opposite account once, without private booking details',async()=>{
  const f=fixture();
  assert.equal(await storeNightAgreementInbox(f.q,input),'stored');
  assert.equal(f.inbox.length,1);
  assert.equal(f.inbox[0][0],partner);
  assert.equal(f.inbox[0][4],'{}');
  assert.ok(!JSON.stringify(f.inbox).includes(booking));
  assert.equal(await storeNightAgreementInbox(f.q,input),'duplicate');
  assert.equal(f.inbox.length,1);
});
test('station-originated revision goes only to direct customer',async()=>{
  const f=fixture();f.event.actor_id=partner;
  assert.equal(await storeNightAgreementInbox(f.q,input),'stored');
  assert.equal(f.inbox[0][0],owner);
});
test('stale revision, changed schedule, closed booking or paused center are ignored',async()=>{
  for(const change of [
    (f:ReturnType<typeof fixture>)=>{f.event.revision='3';},
    (f:ReturnType<typeof fixture>)=>{f.c.revision='10';},
    (f:ReturnType<typeof fixture>)=>{f.b.status='cancelled';},
    (f:ReturnType<typeof fixture>)=>{f.c.paused=true;},
  ]){
    const f=fixture();change(f);
    assert.equal(await storeNightAgreementInbox(f.q,input),'stale');
    assert.equal(f.inbox.length,0);
  }
});
test('driver actor and inactive or staff recipients cannot get notification',async()=>{
  for(const change of [
    (f:ReturnType<typeof fixture>)=>{f.event.actor_id=driver;},
    (f:ReturnType<typeof fixture>)=>{f.accounts[1].status='blocked';},
    (f:ReturnType<typeof fixture>)=>{f.accounts[1].roles.push('admin');},
    (f:ReturnType<typeof fixture>)=>{f.accounts[0].preview_valid=false;},
    (f:ReturnType<typeof fixture>)=>{(f.accounts[1] as {delete_requested_at:unknown}).delete_requested_at='pending';},
  ]){
    const f=fixture();change(f);
    assert.equal(await storeNightAgreementInbox(f.q,input),'ineligible');
    assert.equal(f.inbox.length,0);
  }
});
test('storage failure propagates to caller transaction; no success reported',async()=>{
  const f=fixture();f.fail();
  await assert.rejects(storeNightAgreementInbox(f.q,input),/inbox unavailable/);
  assert.equal(f.inbox.length,0);
  // Real PostgreSQL rollback and concurrent CAS are integration tests, not
  // simulated by this query fixture.
});

test('daily budget suppresses excess notification once; never queues a delayed delivery',async()=>{
  const f=fixture();f.setDelivered(5);
  assert.equal(await storeNightAgreementInbox(f.q,input),'limited');
  assert.equal(f.marks[0][2],'limited');
  assert.equal(f.inbox.length,0);
  f.setDelivered(0);
  assert.equal(await storeNightAgreementInbox(f.q,input),'duplicate');
  assert.equal(f.inbox.length,0);
});
test('invalid unapproved notification limit fails before DB use',async()=>{
  const f=fixture();
  for(const maxDaily of [0,101,1.5,NaN])
    await assert.rejects(storeNightAgreementInbox(f.q,{...input,maxDaily}),/invalid_night_inbox_input/);
  assert.equal(f.marks.length,0);
});
