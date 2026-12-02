import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createFleetLeaseReminderStoragePreflight} from '../src/services/fleetLeaseReminderStoragePreflight.ts';

const tableColumns:Record<string,string[]>={
  fleet_lease_preference_grants:['grant_revision:uuid','authority_epoch:uuid','organization_id:uuid',
    'recipient_id:uuid','membership_id:uuid','approval_evidence_id:text','vehicle_manifest:jsonb',
    'issued_at:timestamp with time zone','revoked_at:timestamp with time zone?'],
  fleet_lease_reminder_preferences:['organization_id:text','recipient_id:uuid','authority_epoch:text',
    'revision:uuid','enabled:boolean','lead_days:integer[]','updated_at:timestamp with time zone'],
  fleet_lease_reminder_receipts:['receipt_key:text','created_at:timestamp with time zone'],
  fleet_lease_reminder_queue:['business_day:date','grant_revision:uuid','organization_id:uuid',
    'recipient_id:uuid','authority_epoch:uuid','state:text','attempts:integer',
    'available_at:timestamp with time zone','claim_token:uuid?','lease_until:timestamp with time zone?']
};
const validRows=()=>Object.entries(tableColumns).flatMap(([relation_name,cols])=>cols.map(col=>{
  const [column_name,t]=col.split(':');
  return {relation_name,column_name,column_type:t.replace(/\?$/,''),not_null:!t.endsWith('?'),
    exact_resolution:true,ordinary:true,runtime_not_owner:true,no_rls:true,receipt_safe:true,
    generated:'',identity_kind:''};
}));
function fixture(){
  let allowed=true,fail=false,revokeDuring=false,revokeAfter=false;
  let identity:Record<string,unknown>={database_name:'traksos',login_role:'lease_runtime',effective_role:'lease_runtime',
    primary:true,safe_role:true,schema_usable:true};
  let rows:unknown[]=validRows();
  const queries:{sql:string;params?:unknown[]}[]=[];
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const q={one:async(sql:string,params?:unknown[])=>{queries.push({sql,params});return identity;},
      query:async(sql:string,params?:unknown[])=>{
        queries.push({sql,params});if(sql.startsWith('set '))return [];
        if(fail)throw Error('private database details');
        if(revokeDuring)allowed=false;return rows;
      }} as unknown as Queryable;
    const r=await fn(q);if(revokeAfter)allowed=false;return r;
  }} as unknown as Db;
  const policy={enabled:true,database:'traksos',schema:'public',runtimeRole:'lease_runtime',allowInspection:()=>allowed};
  return {db,policy,queries,setIdentity:(v:Record<string,unknown>)=>{identity={...identity,...v};},
    setRows:(v:unknown[])=>{rows=v;},deny:()=>{allowed=false;},fail:()=>{fail=true;},
    revokeDuring:()=>{revokeDuring=true;},revokeAfter:()=>{revokeAfter=true;}};
}
test('storage inspection disabled by default; malformed pin denied',()=>{
  const f=fixture();assert.equal(createFleetLeaseReminderStoragePreflight(f.db),null);
  for(const patch of [{schema:'public;drop'},{database:''},{runtimeRole:'bad role'}])
    assert.throws(()=>createFleetLeaseReminderStoragePreflight(f.db,{...f.policy,...patch}));
  assert.equal(f.queries.length,0);
});
test('exact four-table candidate shape and pinned primary identity pass the limited baseline',async()=>{
  const f=fixture(),m=createFleetLeaseReminderStoragePreflight(f.db,f.policy)!;
  assert.equal(await m.check(),true);
  assert.equal(f.queries[0].sql,'set transaction isolation level repeatable read read only');
  assert.match(f.queries[3].sql,/not pg_is_in_recovery/);
  const c=f.queries[4];assert.match(c.sql,/to_regclass/);assert.match(c.sql,/has_any_column_privilege/);
  assert.deepEqual(c.params,['public',Object.keys(tableColumns)]);
  assert.doesNotMatch(c.sql,/\b(insert into|delete from|update fleet|alter table)\b/i);
});
test('wrong database, login, effective role, replica or dangerous role fails before catalog read',async()=>{
  for(const patch of [{database_name:'other'},{login_role:'other'},{effective_role:'other'},
    {primary:false},{safe_role:false},{schema_usable:false}]){
    const f=fixture();f.setIdentity(patch);
    assert.equal(await createFleetLeaseReminderStoragePreflight(f.db,f.policy)!.check(),false);
    assert.equal(f.queries.length,4);
  }
});
test('missing, extra, duplicate or altered columns fail',async()=>{
  const good=validRows();
  for(const rows of [good.slice(1),[...good,good[0]],[good[1],...good.slice(1)],
    [{...good[0],column_type:'text'},...good.slice(1)],
    [{...good[0],not_null:false},...good.slice(1)]]){
    const f=fixture();f.setRows(rows);
    assert.equal(await createFleetLeaseReminderStoragePreflight(f.db,f.policy)!.check(),false);
  }
});
test('shadowed, privileged, nonordinary, RLS or mutable receipt storage fails',async()=>{
  for(const patch of [{exact_resolution:false},{ordinary:false},{runtime_not_owner:false},
    {no_rls:false},{receipt_safe:false},{generated:'s'},{identity_kind:'a'}]){
    const f=fixture(),rows=validRows();
    const i=rows.findIndex(r=>r.relation_name==='fleet_lease_reminder_receipts');
    Object.assign(rows[i],patch);f.setRows(rows);
    assert.equal(await createFleetLeaseReminderStoragePreflight(f.db,f.policy)!.check(),false);
  }
});
test('authorization revocation or database failure does not certify readiness',async()=>{
  for(const action of ['deny','revokeDuring','revokeAfter','fail'] as const){
    const f=fixture();f[action]();
    assert.equal(await createFleetLeaseReminderStoragePreflight(f.db,f.policy)!.check(),false);
    if(action==='deny')assert.equal(f.queries.length,0);
  }
});
test('parallel checks denied locally without permanent lockout',async()=>{
  const f=fixture(),m=createFleetLeaseReminderStoragePreflight(f.db,f.policy)!;
  const first=m.check();assert.equal(await m.check(),false);assert.equal(await first,true);
  assert.equal(await m.check(),true);
});
