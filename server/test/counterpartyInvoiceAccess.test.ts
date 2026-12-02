import test from 'node:test';
import assert from 'node:assert/strict';
import type { Queryable } from '../src/db/index.ts';
import type { AuthUser } from '../src/http/router.ts';
import { requireCounterpartyInvoiceGrant, requireCounterpartyInvoiceSession,
  type CounterpartyInvoiceGrantRequest } from '../src/services/counterpartyInvoiceAccess.ts';
import { config } from '../src/config.ts';

const request:CounterpartyInvoiceGrantRequest={actorId:'staff',sessionHash:'a'.repeat(64),paymentId:'p',
  orderId:'o',scopeId:'s',counterpartyId:'tochka-invoice:p',snapshotDigest:'b'.repeat(64)};
const q={} as unknown as Queryable;
test('exact canonical grant and bounded epoch required',async()=>{
  assert.equal(await requireCounterpartyInvoiceGrant(q,async(tx,r)=>{
    assert.equal(tx,q);assert.ok(Object.isFrozen(r));return {...r,epoch:'5'};
  },request),'5');
  for(const field of Object.keys(request) as (keyof CounterpartyInvoiceGrantRequest)[]){
    await assert.rejects(requireCounterpartyInvoiceGrant(q,async()=>({...request,[field]:'other',epoch:'5'}),request),/Нет доступа/);
  }
  for(const epoch of ['0','01','-1','1.2','9223372036854775808','x']){
    await assert.rejects(requireCounterpartyInvoiceGrant(q,async()=>({...request,epoch}),request),/Нет доступа/);
  }
});
test('grant denial or provider error is generic forbidden',async()=>{
  await assert.rejects(requireCounterpartyInvoiceGrant(q,async()=>null,request),/Нет доступа/);
  await assert.rejects(requireCounterpartyInvoiceGrant(q,async()=>{throw Error('private data');},request),
    (e:unknown)=>e instanceof Error && e.message==='Нет доступа');
});
const actor:AuthUser={id:'staff',phone:'+79990000001',name:null,roles:['admin'],status:'active',owner_id:null};
test('missing bearer and nonadmin actor never read database',async()=>{
  let calls=0;
  const db={one:async()=>{calls++;return null;}} as unknown as Queryable;
  await assert.rejects(requireCounterpartyInvoiceSession(db,actor,''),/Нет доступа/);
  await assert.rejects(requireCounterpartyInvoiceSession(db,{...actor,roles:['client']},'x'.repeat(43)),/Нет доступа/);
  assert.equal(calls,0);
});
test('database user allowlist and exact live bearer lock, never raw token in SQL',async()=>{
  const old=config.adminPhones.slice();config.adminPhones.splice(0,config.adminPhones.length,actor.phone);
  try{
    const token='x'.repeat(43); const calls:{sql:string;params:unknown[]}[]=[];
    const db={one:async(sql:string,params:unknown[])=>{
      calls.push({sql,params});return calls.length===1?{phone:actor.phone,roles:['admin']}:{ok:1};
    }} as unknown as Queryable;
    const hash=await requireCounterpartyInvoiceSession(db,actor,token);
    assert.match(hash,/^[a-f0-9]{64}$/);
    assert.match(calls[0]!.sql,/admin_preview_until is null for share/);
    assert.match(calls[1]!.sql,/expires_at>clock_timestamp\(\) for share/);
    assert.deepEqual(calls[1]!.params,[actor.id,hash]);
    assert.ok(!JSON.stringify(calls).includes(token));
    const denied={one:async()=>({phone:'other',roles:['admin']})} as unknown as Queryable;
    await assert.rejects(requireCounterpartyInvoiceSession(denied,actor,token),/Нет доступа/);
  } finally {config.adminPhones.splice(0,config.adminPhones.length,...old);}
});
