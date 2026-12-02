import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {createFleetLeaseReminderUniquenessPreflight} from '../src/services/fleetLeaseReminderUniquenessPreflight.ts';

function row(table_name:string,index_name:string,key_columns:string[],constraint_kind:string|null,predicate:string|null=null){
  return {table_name,index_name,key_columns,constraint_kind,predicate,valid:true,ready:true,live:true,
    immediate:true,btree:true,plain_keys:true,no_include:true,constraint_immediate:true,correct_resolution:true};
}
const rows=()=>[
  row('fleet_lease_preference_grants','fleet_lease_preference_grants_pkey',['grant_revision'],'p'),
  row('fleet_lease_preference_grants','fleet_lease_preference_grants_authority_epoch_key',['authority_epoch'],'u'),
  row('fleet_lease_preference_grants','fleet_lease_preference_grants_one_live_recipient',['recipient_id'],null,'(revoked_at IS NULL)'),
  row('fleet_lease_reminder_preferences','fleet_lease_reminder_preferences_pkey',['organization_id','recipient_id'],'p'),
  row('fleet_lease_reminder_preferences','fleet_lease_reminder_preferences_revision_key',['revision'],'u'),
  row('fleet_lease_reminder_receipts','fleet_lease_reminder_receipts_pkey',['receipt_key'],'p'),
  row('fleet_lease_reminder_queue','fleet_lease_reminder_queue_pkey',['business_day','grant_revision'],'p')
];
function fixture(){
  let allowed=true,fail=false,revokeDuring=false,revokeAfter=false;
  let result:unknown[]=rows();
  let identity:Record<string,unknown>={db:'traksos',login:'lease_runtime',role:'lease_runtime',primary:true};
  const calls:{sql:string;params?:unknown[]}[]=[];
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const q={one:async(sql:string)=>{calls.push({sql});return identity;},
      query:async(sql:string,params?:unknown[])=>{
        calls.push({sql,params});if(sql.startsWith('set '))return [];
        if(fail)throw Error('private');
        if(revokeDuring)allowed=false;return result;
      }} as unknown as Queryable;
    const value=await fn(q);if(revokeAfter)allowed=false;return value;
  }} as unknown as Db;
  const policy={enabled:true,database:'traksos',schema:'public',runtimeRole:'lease_runtime',allowInspection:()=>allowed};
  return {db,policy,calls,setRows:(r:unknown[])=>{result=r;},
    setIdentity:(r:Record<string,unknown>)=>{identity={...identity,...r};},
    deny:()=>{allowed=false;},fail:()=>{fail=true;},revokeDuring:()=>{revokeDuring=true;},revokeAfter:()=>{revokeAfter=true;}};
}
test('explicit enablement and validated policy required',()=>{
  const f=fixture();assert.equal(createFleetLeaseReminderUniquenessPreflight(f.db),null);
  assert.throws(()=>createFleetLeaseReminderUniquenessPreflight(f.db,{...f.policy,schema:'bad schema'}));
  assert.equal(f.calls.length,0);
});
test('exact seven unique indexes accepted via read-only catalog',async()=>{
  const f=fixture(),m=createFleetLeaseReminderUniquenessPreflight(f.db,f.policy)!;
  assert.equal(await m.check(),true);
  assert.equal(f.calls[0].sql,'set transaction isolation level repeatable read read only');
  const c=f.calls[4];assert.match(c.sql,/i.indisunique/);
  assert.match(c.sql,/pg_get_expr/);assert.match(c.sql,/order by k.pos/);
  assert.equal((c.params?.[1] as string[]).length,4);
});
test('duplicate, missing or additional indexes cannot certify baseline',async()=>{
  const good=rows();
  for(const r of [good.slice(1),[...good,good[0]],[good[1],...good.slice(1)],
    [...good,row('fleet_lease_reminder_queue','extra_unique',['grant_revision'],'u')]]){
    const f=fixture();f.setRows(r);
    assert.equal(await createFleetLeaseReminderUniquenessPreflight(f.db,f.policy)!.check(),false);
  }
});
test('ordered composite key, constraint type and exact partial predicate required',async()=>{
  for(const patch of [{key_columns:['recipient_id','organization_id']},{constraint_kind:'u'}]){
    const f=fixture(),r=rows();Object.assign(r[3],patch);f.setRows(r);
    assert.equal(await createFleetLeaseReminderUniquenessPreflight(f.db,f.policy)!.check(),false);
  }
  for(const patch of [{predicate:null},{predicate:'(revoked_at IS NOT NULL)'},{index_name:'wrong_live_index'}]){
    const f=fixture(),r=rows();Object.assign(r[2],patch);f.setRows(r);
    assert.equal(await createFleetLeaseReminderUniquenessPreflight(f.db,f.policy)!.check(),false);
  }
});
test('invalid, deferred, shadowed or nonplain index denied',async()=>{
  for(const field of ['valid','ready','live','immediate','btree','plain_keys','no_include','constraint_immediate','correct_resolution']){
    const f=fixture(),r=rows();Object.assign(r[5],{[field]:false});f.setRows(r);
    assert.equal(await createFleetLeaseReminderUniquenessPreflight(f.db,f.policy)!.check(),false);
  }
});
test('wrong database or role or replica denied before index inspection',async()=>{
  for(const patch of [{db:'other'},{login:'other'},{role:'other'},{primary:false}]){
    const f=fixture();f.setIdentity(patch);
    assert.equal(await createFleetLeaseReminderUniquenessPreflight(f.db,f.policy)!.check(),false);
    assert.equal(f.calls.length,4);
  }
});
test('revocation, failure and local overlap fail closed',async()=>{
  for(const action of ['deny','fail','revokeDuring','revokeAfter'] as const){
    const f=fixture();f[action]();
    assert.equal(await createFleetLeaseReminderUniquenessPreflight(f.db,f.policy)!.check(),false);
    if(action==='deny')assert.equal(f.calls.length,0);
  }
  const f=fixture(),m=createFleetLeaseReminderUniquenessPreflight(f.db,f.policy)!;
  const first=m.check();assert.equal(await m.check(),false);assert.equal(await first,true);
});
