import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import type {Db,Queryable} from '../src/db/index.ts';

export const leasePgEnabled=process.env.TRAKSOS_LEASE_PG_TEST==='1';
const ddlFiles=[
  'fleet_lease_preference_grants_candidate.sql',
  'fleet_lease_reminder_preferences_candidate.sql',
  'fleet_lease_reminder_receipts.sql',
  'fleet_lease_reminder_queue_candidate.sql',
  'fleet_lease_reminder_monitor_budget_candidate.sql',
  'fleet_lease_reminder_retention_candidate.sql'
];
function localConfig(){
  if(!leasePgEnabled)throw Error('lease PG test opt-in required');
  const raw=process.env.TRAKSOS_LEASE_PG_URL;
  if(!raw)throw Error('separate lease PG test URL required');
  const u=new URL(raw);
  if(!['postgres:','postgresql:'].includes(u.protocol)||
    !['127.0.0.1','localhost','[::1]'].includes(u.hostname)||
    u.pathname!=='/traksos_lease_test'||u.search||u.hash||!u.username||
    !u.port||Number(u.port)<1||Number(u.port)>65535)
    throw Error('lease PG tests require explicit local disposable database');
  return {host:u.hostname==='[::1]'?'::1':u.hostname,port:Number(u.port),database:'traksos_lease_test',
    user:decodeURIComponent(u.username),password:decodeURIComponent(u.password),ssl:false,
    max:4,connectionTimeoutMillis:3000,statement_timeout:5000,lock_timeout:2000,
    application_name:'traksos_lease_candidate_test'};
}
/** Never uses TEST_DATABASE_URL or the shared setup/drop-public helper.
 * Only generated schema is created/dropped; no canonical production tables.
 * A local dedicated database and explicit credentials remain mandatory. */
export async function withLeaseCandidatePg<T>(run:(db:Db)=>Promise<T>):Promise<T>{
  const pool=new pg.Pool(localConfig());
  const schema='lease_test_'+randomUUID().replace(/-/g,'');
  const ident='"'+schema+'"';
  let created=false;
  async function tx<R>(fn:(q:Queryable)=>Promise<R>):Promise<R>{
    const client=await pool.connect();
    try{
      await client.query('begin');
      await client.query('set local search_path to '+ident+', pg_catalog');
      const q:Queryable={
        async query<T>(sql:string,params?:unknown[]){return (await client.query(sql,params)).rows as T[];},
        async one<T>(sql:string,params?:unknown[]){return ((await client.query(sql,params)).rows[0]??null) as T|null;}
      };
      const result=await fn(q);
      await client.query('commit');return result;
    }catch(e){await client.query('rollback').catch(()=>{});throw e;}
    finally{client.release();}
  }
  const db:Db={driver:'pg',tx,
    query:<T>(s:string,p?:unknown[])=>tx(q=>q.query<T>(s,p)),
    one:<T>(s:string,p?:unknown[])=>tx(q=>q.one<T>(s,p)),
    exec:async s=>{await tx(async q=>{await q.query(s);});},
    close:async()=>{throw Error('harness owns pool lifecycle');}};
  try{
    const id=await pool.query("select current_database() as db,not pg_is_in_recovery() as primary,host(inet_server_addr()) as address");
    if(id.rows.length!==1||id.rows[0].db!=='traksos_lease_test'||id.rows[0].primary!==true||
      !['127.0.0.1','::1'].includes(id.rows[0].address))throw Error('unexpected lease test server');
    await pool.query('create schema '+ident);created=true;
    await tx(async q=>{
      for(const path of ddlFiles){
        // Multi-statement DDL is executed without params; rows are ignored.
        await q.query(readFileSync(new URL('../../docs/sql/'+path,import.meta.url),'utf8'));
      }
      // Minimal synthetic inbox shape for the actual receipt/inbox service.
      // This is NOT a copy or substitute for the canonical notifications DDL.
      await q.query(`create table notifications (
        user_id uuid not null,kind text not null,title text not null,body text not null,data jsonb not null
      )`);
    });
    return await run(db);
  }finally{
    try{if(created)await pool.query('drop schema '+ident+' cascade');}
    finally{await pool.end();}
  }
}
