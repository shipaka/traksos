import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {readAdminAuditSnapshot as read,type AdminAuditAuthority,type AuditWindow} from '../src/services/adminAuditSnapshot.ts';
const caller={ownerId:'00000000-0000-4000-8000-000000000001',sessionHash:'a'.repeat(64)};
const w:AuditWindow={fromMs:100,toMs:200,policy:{revision:'test-only',windowMs:100,thresholds:{
  role_change:{warning:1,critical:2},financial_adjustment:{warning:1,critical:2},sensitive_settings:{warning:1,critical:2}}}};
const row={id:'9007199254740993',actor_id:caller.ownerId,action:'user.roles',section:'redacted',at_ms:'150'};
function fixture(options:{rows?:unknown[];now?:string;fail?:boolean;driver?:Db['driver']}={}){
  const queries:{sql:string;params?:unknown[]}[]=[];
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
      queries.push({sql,params});if(sql.includes('from audit_log')){if(options.fail)throw new Error('secret');return (options.rows??[row]) as T[];}return [];
    },
    async one<T>():Promise<T|null>{return {now_ms:options.now??'200'} as T;}
  };
  const db:Db={...q,driver:options.driver??'pg',tx:async fn=>fn(q),exec:async()=>{},close:async()=>{}};
  return {db,queries,q};
}
const auth=(overrides:Partial<AdminAuditAuthority>={}):AdminAuditAuthority=>({
  authorize:async()=>true,selectClosedWindow:async()=>w,verifyEvidence:async()=> 'complete',...overrides
});
test('existing mapped audit metadata only, exact bigint and fresh final authorization',async()=>{
  const {db,queries}=fixture();let calls=0;
  const r=await read(db,caller,auth({authorize:async()=>{calls++;return true;},verifyEvidence:async(_q,_w,rows)=>{
    assert.equal(rows[0]?.id,row.id);assert.equal(rows[0]?.target,'redacted');return 'complete';
  }}));
  assert.equal(calls,3);assert.equal(r.status,'complete');assert.equal(r.signals[0]?.eventCount,1);
  assert.equal(r.unclassifiedEvents,null);assert.equal(queries[0]?.sql,'set transaction isolation level repeatable read read only');
  const sql=queries.find(x=>x.sql.includes('from audit_log'))!;assert.equal(sql.sql.includes('data'),false);
  assert.equal(sql.params?.[4],20001);
});
test('initial access denied before source query; revocation after snapshot hides counts',async()=>{
  const f=fixture();assert.equal((await read(f.db,caller,auth({authorize:async()=>false}))).status,'unavailable');
  assert.equal(f.queries.some(q=>q.sql.includes('from audit_log')),false);
  const g=fixture();const r=await read(g.db,caller,auth({authorize:async q=>q!==g.db}));
  assert.equal(r.status,'unavailable');assert.deepEqual(r.signals,[]);
});
test('historical role/retention evidence mandatory even for empty rows',async()=>{
  for(const rows of [[row],[]]){
    const r=await read(fixture({rows}).db,caller,auth({verifyEvidence:async()=> 'partial'}));
    assert.equal(r.status,'partial');assert.deepEqual(r.signals,[]);
  }
});
test('window must be closed at database clock and match approved policy',async()=>{
  const f=fixture({now:'199'});assert.equal((await read(f.db,caller,auth())).status,'unavailable');
  assert.equal(f.queries.some(q=>q.sql.includes('from audit_log')),false);
  assert.equal((await read(fixture().db,caller,auth({selectClosedWindow:async()=>({...w,toMs:201})}))).status,'unavailable');
});
test('bounded limit, unsupported driver, and database failure fail closed',async()=>{
  assert.equal((await read(fixture({rows:Array.from({length:20001},()=>row)}).db,caller,auth())).status,'partial');
  assert.equal((await read(fixture({driver:'mini'}).db,caller,auth())).status,'unavailable');
  assert.equal((await read(fixture({fail:true}).db,caller,auth())).status,'unavailable');
});
test('unknown action and unredacted target cannot enter projection',async()=>{
  for(const bad of [{...row,action:'unknown'},{...row,section:'private-id'}]){
    assert.equal((await read(fixture({rows:[bad]}).db,caller,auth())).status,'unavailable');
  }
});
