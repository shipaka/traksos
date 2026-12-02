import assert from 'node:assert/strict';
import test from 'node:test';
import type { Db, Queryable } from '../src/db/index.ts';
import { PgNightAgreementStore } from '../src/services/stoNightAgreementPg.ts';
import { NightAgreementService } from '../src/services/stoNightAgreement.ts';

const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const center='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const owner='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const partner='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const user={id:owner,roles:['client'],status:'active',owner_id:null};
const b={id,center_id:center,client_id:owner,created_by:owner,vehicle_id:null,status:'expected',revision:'1'};
const c={id:center,owner_id:partner,paused:false,revision:'2'};
const policy={version:'p1',startMinute:1320,endMinute:360,maxDurationMinutes:480};
const command={kind:'propose' as const,bookingId:id,expectedRevision:0,expectedBookingRevision:'1',
  expectedScheduleRevision:'2:p1',startLocal:'2026-12-01T23:00',endLocal:'2026-12-02T03:00',
  expiresMs:Date.parse('2026-12-01T19:30:00Z')};

function fixture(failInbox=false) {
  let committed:string[]=[];
  let attempted:string[]=[];
  const tx=async<T>(work:(q:Queryable)=>Promise<T>):Promise<T>=>{
    const writes:string[]=[];
    let snapshot:unknown=null;
    const one=async<T>(sql:string,p:unknown[]=[]):Promise<T|null>=>{
      if(sql.includes('select u.id,u.roles'))return user as T;
      if(sql.includes('select 1 from sessions'))return {ok:1} as T;
      if(sql.includes('from service_bookings'))return b as T;
      if(sql.includes('from service_centers'))return c as T;
      if(sql.includes('insert into sto_night_agreement_revisions')){
        snapshot=JSON.parse(String(p[4]));writes.push('revision');return {revision:1} as T;
      }
      if(sql.includes('select revision::text,actor_id,snapshot'))return {revision:'1',actor_id:owner,snapshot} as T;
      if(sql.includes('select snapshot from sto_night_agreement_revisions'))return null;
      if(sql.includes('select count(*)::int as n'))return {n:0,at:'2026-12-01T18:00:00Z'} as T;
      if(sql.includes('insert into sto_night_inbox_marks')){writes.push('mark');return {revision:1} as T;}
      throw new Error('unexpected one');
    };
    const query=async<T>(sql:string):Promise<T[]>=>{
      if(sql.includes('from users'))return [
        {...user,deleted_at:null,delete_requested_at:null,preview_valid:true},
        {...user,id:partner,roles:['service'],deleted_at:null,delete_requested_at:null,preview_valid:true},
      ] as T[];
      if(sql.includes('insert into notifications')){
        if(failInbox)throw new Error('inbox unavailable');
        writes.push('inbox');return [];
      }
      throw new Error('unexpected query');
    };
    try {const result=await work({one,query});committed=writes.slice();return result;}
    finally {attempted=writes.slice();}
  };
  return {db:{tx,driver:'pg'} as Db, committed:()=>committed, attempted:()=>attempted};
}
const clock=()=>new Date('2026-12-01T18:00:00Z');
const hash='a'.repeat(64);

test('inbox option is separate and disabled by default',async()=>{
  const f=fixture();
  const svc=new NightAgreementService(new PgNightAgreementStore(f.db,policy),clock);
  await svc.change(hash,command);
  assert.deepEqual(f.committed(),['revision']);
});
test('enabled inbox runs in the same transaction after successful revision append',async()=>{
  const f=fixture();
  const svc=new NightAgreementService(new PgNightAgreementStore(f.db,policy,{schemaReady:true,maxDailyPerBooking:5}),clock);
  await svc.change(hash,command);
  assert.deepEqual(f.committed(),['revision','mark','inbox']);
});
test('inbox failure propagates through the transaction rather than acknowledging the revision',async()=>{
  const f=fixture(true);
  const svc=new NightAgreementService(new PgNightAgreementStore(f.db,policy,{schemaReady:true,maxDailyPerBooking:5}),clock);
  await assert.rejects(svc.change(hash,command),/inbox unavailable/);
  assert.deepEqual(f.attempted(),['revision','mark']);
  assert.deepEqual(f.committed(),[]);
});
// This fixture checks composition and error propagation; real PG rollback,
// row locking and schema validation still require integration CI.
