import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {LeaseRevision} from '../src/domain/fleetLeaseDeadline.ts';
import {fleetLeaseCalendar as read,type LeaseCalendarAuthority,type LeaseCalendarEvidence} from '../src/services/fleetLeaseCalendar.ts';

const actorId='10000000-0000-4000-8000-000000000001';
const vehicleId='10000000-0000-4000-8000-000000000002';
const caller={actorId,sessionHash:'a'.repeat(64)};
const row=(p:Partial<LeaseRevision>={}):LeaseRevision=>({
  organizationId:'org-a',authorityEpoch:'epoch-a',contractId:'contract-a',
  vehicleId,kind:'leasing',revision:1,state:'confirmed',endOn:'2026-12-01',...p
});
const evidence=(revisions:LeaseRevision[]=[row()]):LeaseCalendarEvidence=>({
  scope:{organizationId:'org-a',authorityEpoch:'epoch-a',snapshotRevision:'rev-1'},
  coverage:'complete',revisions
});
function mock(e:LeaseCalendarEvidence|null=evidence(),opts:{denyFirst?:boolean;denyFinal?:boolean;
  midnight?:boolean;stale?:boolean;driver?:'pg'|'mini';throwRead?:boolean}={}){
  const events:string[]=[];let transactions=0;
  const db={driver:opts.driver??'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const n=++transactions;
    const q={query:async(sql:string)=>{assert.match(sql,/^set /);return [];},
      one:async(sql:string,params:unknown[])=>{
        assert.match(sql,/sessions s join users u/);assert.match(sql,/admin_preview_until is null/);
        assert.match(sql,/expires_at>clock_timestamp/);assert.deepEqual(params,[caller.sessionHash,actorId]);
        events.push('owner-'+n);
        return {allowed:!(n===1?opts.denyFirst:opts.denyFinal),
          today:n===2&&opts.midnight?'2026-12-02':'2026-12-01'};
      }} as unknown as Queryable;
    return fn(q);
  }} as unknown as Db;
  const authority:LeaseCalendarAuthority={
    read:async(q,c)=>{assert.deepEqual(c,caller);events.push('read');
      if(opts.throwRead)throw Error('source unavailable');return e;},
    stillCurrent:async(q,c,scope)=>{assert.deepEqual(c,caller);assert.deepEqual(scope,e?.scope);
      events.push('scope-'+transactions);return !(transactions===2&&opts.stale);}
  };
  return {db,authority,events};
}
const run=(m:ReturnType<typeof mock>,from='2026-11-30',to='2026-12-31')=>read(m.db,caller,from,to,m.authority);
test('confirmed deadline is a separate minimal calendar row, with fresh scope check',async()=>{
  const m=mock(),r=await run(m);
  assert.equal(r.status,'complete');assert.equal(r.unknown,0);
  assert.deepEqual(r.items.map(({id,...rest})=>rest),[{vehicle_id:vehicleId,kind:'leasing',
    day:'2026-12-01',status:'due_today',source:'confirmed_contract'}]);
  assert.match(r.items[0]!.id,/^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(r),/contract-a|org-a|epoch-a|rev-1|booking/);
  assert.deepEqual(m.events,['owner-1','read','scope-1','owner-2','scope-2','owner-2']);
});
test('extension outside range and unknown dates do not resurrect old entries',async()=>{
  const r=await run(mock(evidence([row(),row({revision:2,endOn:'2027-01-15'}),
    row({contractId:'other',endOn:null})])));
  assert.deepEqual(r,{status:'complete',items:[],unknown:1,truncated:false});
});
test('revoked owner, stale snapshot or Moscow midnight discards entire result',async()=>{
  for(const opts of [{denyFinal:true},{midnight:true},{stale:true}]){
    assert.deepEqual(await run(mock(evidence(),opts)),{status:'unavailable',items:[],unknown:null,truncated:false});
  }
});
test('initial denial, invalid credentials or unsupported db do not read contracts',async()=>{
  const m=mock(evidence(),{denyFirst:true});
  assert.equal((await run(m)).status,'unavailable');assert.deepEqual(m.events,['owner-1']);
  const invalid=mock();
  assert.equal((await read(invalid.db,{...caller,sessionHash:'wrong'},'2026-12-01','2026-12-02',invalid.authority)).status,'unavailable');
  assert.equal(invalid.events.length,0);
  assert.equal((await run(mock(evidence(),{driver:'mini'}))).status,'unavailable');
});
test('partial, foreign scope, invalid vehicle or failed provider never looks empty',async()=>{
  for(const m of [mock({...evidence(),coverage:'partial'}),mock(evidence([row({organizationId:'org-b'})])),
    mock(evidence([row({vehicleId:'invalid'})])),mock(null),mock(evidence(),{throwRead:true})]){
    const r=await run(m);assert.equal(r.status,'unavailable');assert.equal(r.unknown,null);
  }
});
test('range follows existing customer calendar inclusive 62 day limit',async()=>{
  const m=mock();
  for(const [from,to] of [['2026-12-02','2026-12-01'],['2026-02-30','2026-03-01'],
    ['2026-01-01','2026-03-04']]){
    assert.equal((await run(m,from,to)).status,'unavailable');
  }
  assert.equal(m.events.length,0);
  assert.equal((await run(m,'2026-01-01','2026-03-03')).status,'complete');
});
test('large complete report caps calendar rows with explicit truncation',async()=>{
  const r=await run(mock(evidence(Array.from({length:501},(_,i)=>row({contractId:'contract-'+i})))));
  assert.equal(r.status,'complete');assert.equal(r.items.length,500);assert.equal(r.truncated,true);
  assert.equal(new Set(r.items.map(x=>x.id)).size,500);
});
