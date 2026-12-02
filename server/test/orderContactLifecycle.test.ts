import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { OrderContactLifecycle, parseOrderContactCommand, projectOrderContactEvent, type OrderContactCommand, type ContactLifecycleAuthority } from '../src/services/orderContactLifecycle.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={orderId:id(1),clientId:id(2),vehicleId:id(3),scopeEpoch:'epoch-1'};
const owner={userId:scope.clientId,sessionHash:'a'.repeat(64)};
const target={userId:id(4),sessionHash:'b'.repeat(64)};
const base={orderId:scope.orderId,scopeEpoch:scope.scopeEpoch,assignmentId:id(5),contactId:target.userId,role:'driver' as const};
const propose={...base,action:'propose' as const,expectedRevision:0 as const,requestId:id(6),expiresAt:2000};
const accept={...base,action:'accept' as const,expectedRevision:1 as const,requestId:id(7)};
const revoke={...base,action:'revoke' as const,expectedRevision:2 as const,requestId:id(8)};
type E=Parameters<typeof projectOrderContactEvent>[0];
function fixture(){
  const rows:E[]=[];
  let now=1000, allowed=true, calls=0, denySecond=false;
  const q={
    async query(sql:string){assert.match(sql,/pg_advisory_xact_lock/);return [];},
    async one(sql:string,p:unknown[]=[]){
      if(sql.includes('clock_timestamp()'))return {ms:String(now)};
      if(sql.includes('where order_id=$1 and request_id=$2'))return rows.find(r=>r.order_id===p[0]&&r.request_id===p[1])??null;
      if(sql.includes('where order_id=$1 and assignment_id=$2'))return rows.filter(r=>r.order_id===p[0]&&r.assignment_id===p[1]).at(-1)??null;
      if(sql.includes('as occupied')){
        const latest=new Map<string,E>();
        for(const row of rows.filter(r=>r.order_id===p[0]&&r.scope_epoch===p[1]&&r.role===p[2]))latest.set(row.assignment_id,row);
        return {occupied:[...latest.values()].some(e=>e.action!=='revoke')};
      }
      if(sql.includes('insert into order_contact_events')){
        const [order_id,client_id,vehicle_id,scope_epoch,assignment_id,request_id,contact_id,role,actor_id,action,revision,expires,at]=p;
        const row={order_id,client_id,vehicle_id,scope_epoch,assignment_id,request_id,contact_id,role,actor_id,action,revision,expires_ms:String(expires),at_ms:String(at)} as E;
        rows.push(row);return row;
      }
      throw Error('unexpected SQL '+sql);
    },
  } as unknown as Queryable;
  const db={driver:'pg',tx:async (fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const authority:ContactLifecycleAuthority={async authorize(_q,actor,c){
    calls++;
    return {scope:{...scope},actorId:actor.userId,allowed:allowed&&(!denySecond||calls%2===1)&&c.orderId===scope.orderId};
  }};
  return {rows, service:new OrderContactLifecycle(db,authority),
    setNow:(v:number)=>{now=v;},setAllowed:(v:boolean)=>{allowed=v;},denySecond:()=>{denySecond=true;}};
}
test('owner proposes, contact accepts and either party may revoke; preserve history',async()=>{
  const f=fixture();
  await f.service.execute(owner,propose);
  assert.equal(projectOrderContactEvent(f.rows[0]).state,'pending');
  await f.service.execute(target,accept);
  assert.equal(projectOrderContactEvent(f.rows[1]).consent?.revision,2);
  await f.service.execute(owner,revoke);
  assert.equal(projectOrderContactEvent(f.rows[2]).state,'revoked');
  assert.equal(f.rows.length,3);
});
test('wrong actor, epoch and unavailable canonical proof never append',async()=>{
  const f=fixture();
  await assert.rejects(f.service.execute(target,propose));
  await assert.rejects(f.service.execute(owner,{...propose,scopeEpoch:'old'}));
  f.setAllowed(false);
  await assert.rejects(f.service.execute(owner,propose));
  assert.equal(f.rows.length,0);
});
test('exact retry records one event; changed payload and revoked authority fail',async()=>{
  const f=fixture();
  const a=await f.service.execute(owner,propose);
  assert.deepEqual(await f.service.execute(owner,propose),a);
  await assert.rejects(f.service.execute(owner,{...propose,expiresAt:1900}));
  f.setAllowed(false);
  await assert.rejects(f.service.execute(owner,propose));
  assert.equal(f.rows.length,1);
});
test('expired contact cannot accept or silently free a slot; explicit revoke permits replacement',async()=>{
  const f=fixture();await f.service.execute(owner,propose);
  f.setNow(2000);
  await assert.rejects(f.service.execute(target,accept));
  const next={...propose,assignmentId:id(9),requestId:id(10),expiresAt:3000};
  await assert.rejects(f.service.execute(owner,next));
  await f.service.execute(target,{...revoke,expectedRevision:1});
  await f.service.execute(owner,next);
  assert.equal(f.rows.length,3);
});
test('foreign assignment identity, stale revision, or wrong role rejected',async()=>{
  const f=fixture();await f.service.execute(owner,propose);
  await assert.rejects(f.service.execute(target,{...accept,role:'payer'}));
  await assert.rejects(f.service.execute(owner,accept));
  await assert.rejects(f.service.execute(owner,revoke));
  await f.service.execute(target,accept);
  await assert.rejects(f.service.execute(target,{...accept,requestId:id(11)}));
  assert.equal(f.rows.length,2);
});
test('last authorization check denies write and strict command excludes private fields',async()=>{
  const f=fixture();f.denySecond();
  await assert.rejects(f.service.execute(owner,propose));
  assert.equal(f.rows.length,0);
  assert.throws(()=>parseOrderContactCommand({...propose,phone:'123'}));
  assert.throws(()=>parseOrderContactCommand({...accept,expectedRevision:2}));
});
