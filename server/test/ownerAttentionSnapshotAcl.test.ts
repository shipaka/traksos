import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readOwnerOperationalSources} from '../src/services/ownerAttentionDisputes.ts';
import type {Db,Queryable} from '../src/db/index.ts';

const path='/api/admin/owner-attention';

test('owner attention rejects active and expired preview administrators at both entry points',async()=>{
  const t=await setup({ownerAttention:{enabled:true}});
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    assert.deepEqual(ok(await t.api('GET',path+'/capability',undefined,admin.token)),{enabled:true});
    for(const minutes of [10,-10]){
      await t.db.query("update users set admin_preview_until=now()+$2::int*interval '1 minute' where id=$1",[admin.id,minutes]);
      await assert.rejects(readOwnerOperationalSources(t.db,actor),{status:403});
      for(const endpoint of [path+'/capability',path]){
        const status=(await t.api('GET',endpoint,undefined,admin.token)).status;
        if(minutes>0)assert.equal(status,403);
        else assert.ok(status===401||status===403);
      }
    }
    await t.db.query('update users set admin_preview_until=null where id=$1',[admin.id]);
    assert.deepEqual(ok(await t.api('GET',path+'/capability',undefined,admin.token)),{enabled:true});
  }finally{await t.close();}
});

test('owner source transaction chooses repeatable read before any source or authorization query',async()=>{
  const calls:string[]=[];
  const now=new Date('2026-11-30T12:00:00Z');
  const q={
    async query(sql:string){
      calls.push(sql);
      if(sql.startsWith('set transaction'))return [];
      if(sql.includes('statement_timestamp()'))return [{source:'disputes',id:null,priority:null,created_at:null,due_at:null,observed_at:now}];
      if(sql.includes('from payouts'))return [];
      throw new Error('Unexpected SQL');
    },
    async one(sql:string){
      calls.push(sql);
      return {id:'admin'};
    }
  } as unknown as Queryable;
  const db={driver:'pg',tx:async <T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  const actor:AuthUser={id:'admin',phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
  const snapshot=await readOwnerOperationalSources(db,actor,{includePayoutReview:true});
  assert.equal(calls[0],'set transaction isolation level repeatable read');
  assert.match(calls[1],/admin_preview_until is null/);
  assert.match(calls[1],/for share/);
  assert.equal(snapshot.sources.find(s=>s.source==='payout_reconciliation')?.coverage,'partial');
  assert.equal(snapshot.asOf,now.getTime());
});
