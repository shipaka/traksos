import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {Db,Queryable} from '../src/db/index.ts';
import {createFleetLeaseReminderGrantIntegrity,expectedGrantGuardSource} from '../src/services/fleetLeaseReminderGrantIntegrity.ts';

const row=(name:string,trigger_type:number)=>({name,trigger_type,enabled:'O',source:expectedGrantGuardSource,
  function_name:'fleet_lease_preference_grants_guard',function_schema:'public',safe_function:true,
  safe_trigger:true,exact_relation:true,owner_separate:true});
const rows=()=>[row('fleet_lease_preference_grants_row_guard',31),row('fleet_lease_preference_grants_truncate_guard',34)];
function fixture(){
  let allowed=true,fail=false,denyAfter=false;
  let data:unknown[]=rows(),identity={db:'traksos',login:'lease_runtime',role:'lease_runtime',primary:true,origin:true};
  const calls:string[]=[];
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const q={one:async(s:string)=>{calls.push(s);return identity;},query:async(s:string)=>{
      calls.push(s);if(s.startsWith('set '))return [];
      if(fail)throw Error('private');
      return data;
    }} as unknown as Queryable;
    const r=await fn(q);if(denyAfter)allowed=false;return r;
  }} as unknown as Db;
  const policy={enabled:true,database:'traksos',schema:'public',runtimeRole:'lease_runtime',allowInspection:()=>allowed};
  return {db,policy,calls,set:(v:unknown[])=>{data=v;},replica:()=>{identity={...identity,origin:false};},
    fail:()=>{fail=true;},denyAfter:()=>{denyAfter=true;}};
}
test('literal source equals the candidate SQL checkout',()=>{
  const text=readFileSync(new URL('../../docs/sql/fleet_lease_preference_grants_candidate.sql',import.meta.url),'utf8');
  assert.equal(text.match(/as \$\$([\s\S]*?)\$\$;/i)?.[1],expectedGrantGuardSource);
});
test('exact two triggers and function source pass read-only baseline',async()=>{
  const f=fixture();assert.equal(createFleetLeaseReminderGrantIntegrity(f.db),null);
  assert.equal(await createFleetLeaseReminderGrantIntegrity(f.db,f.policy)!.check(),true);
  assert.equal(f.calls[0],'set transaction isolation level repeatable read read only');
  assert.match(f.calls[4],/g.tgtype/);assert.match(f.calls[4],/f.prosrc/);
});
test('extra missing disabled or altered triggers fail',async()=>{
  for(const data of [[rows()[0]],[...rows(),rows()[0]],
    ...[{enabled:'D'},{trigger_type:30},{source:'begin return new; end;'},
      {safe_function:false},{safe_trigger:false},{function_schema:'other'},
      {exact_relation:false},{owner_separate:false}].map(p=>[{...rows()[0],...p},rows()[1]])]){
    const f=fixture();f.set(data);
    assert.equal(await createFleetLeaseReminderGrantIntegrity(f.db,f.policy)!.check(),false);
  }
});
test('replication bypass, SQL error or late authority loss fails',async()=>{
  for(const action of ['replica','fail','denyAfter'] as const){
    const f=fixture();f[action]();
    assert.equal(await createFleetLeaseReminderGrantIntegrity(f.db,f.policy)!.check(),false);
  }
});
