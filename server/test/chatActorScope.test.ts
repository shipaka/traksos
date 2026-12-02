import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatActorScope } from '../src/domain/chatActorScope.ts';
import { ChatService } from '../src/services/chat.ts';
import type { AuthUser } from '../src/http/router.ts';
import type { Db } from '../src/db/index.ts';

const user=(id:string,roles:string[],owner_id:string|null=null):AuthUser=>({
  id,roles,owner_id,phone:'+79996662201',name:null,status:'active',
});
const order={client_id:'owner',created_by:'driver',performer_id:'worker',vehicle_id:'vehicle',service:'diag',status:'working'};

test('current owner requires client role and independent account scope',()=>{
  const owner=user('owner',['client']);
  assert.equal(chatActorScope(owner,owner,order),'client');
  for(const roles of [['driver'],['insurer'],[],['master']]){
    const other=user('owner',roles);
    assert.equal(chatActorScope(other,other,order),null);
  }
  const linked=user('owner',['client'],'another-owner');
  assert.equal(chatActorScope(linked,linked,order),null);
});

test('assigned performer requires a current performer role, not just historical ID',()=>{
  for(const roles of [['master'],['tow'],['service'],['master','service']]){
    const worker=user('worker',roles);
    assert.equal(chatActorScope(worker,worker,order),'performer');
  }
  for(const roles of [['client'],['driver'],['courier'],['insurer'],[]]){
    const worker=user('worker',roles);
    assert.equal(chatActorScope(worker,worker,order),null);
  }
});

test('driver requires exact owner and still needs canonical assignment verification',()=>{
  const driver=user('driver',['driver'],'owner');
  assert.equal(chatActorScope(driver,driver,order),'driver_check');
  assert.equal(chatActorScope(driver,{...driver,owner_id:'other'},order),null);
  const former=user('driver',['driver'],'other');
  assert.equal(chatActorScope(former,former,order),null);
  const outsider=user('outsider',['driver'],'owner');
  assert.equal(chatActorScope(outsider,outsider,order),null);
});

test('stale auth snapshot cannot gain or retain changed authority',()=>{
  const owner=user('owner',['client']);
  for(const current of [null,{...owner,status:'blocked'},{...owner,id:'other'},
    {...owner,phone:'+79996662202'},{...owner,roles:['admin']},
    {...owner,roles:['client','admin']},{...owner,roles:[]}])
    assert.equal(chatActorScope(owner,current,order),null);
  const worker=user('worker',['service','master']);
  assert.equal(chatActorScope(worker,{...worker,roles:['master','service']},order),'performer');
});

test('unchanged moderator or administrator keeps existing support access',()=>{
  for(const role of ['admin','moderator']){
    const staff=user('staff',[role]);
    assert.equal(chatActorScope(staff,staff,order),'admin');
    assert.equal(chatActorScope(staff,{...staff,roles:['client']},order),null);
  }
});

function fixture(current:AuthUser|null,assignment:boolean){
  let reads=0,assignments=0,writes=0;
  const queries:string[]=[];
  const q={
    async one(sql:string){
      queries.push(sql);
      if(sql.includes('from orders where id='))return order;
      if(sql.includes('from users where id='))return current;
      if(sql.includes('join vehicles v')){assignments++;return assignment?{ok:1}:null;}
      if(sql.includes('insert into chat_messages')){writes++;throw new Error('unexpected write');}
      return null;
    },
    async query(){reads++;return [];},
  };
  const db={tx:async(fn:any)=>fn(q)} as unknown as Db;
  const service=new ChatService(db,{get:async()=>({suspiciousWords:[]})} as any,
    {} as any,{mustSee:async()=>order} as any);
  return {service,queries,counts:()=>({reads,assignments,writes})};
}

test('actual list denies stale owner role before reading messages',async()=>{
  const owner=user('owner',['client']);
  const f=fixture({...owner,roles:['insurer']},false);
  await assert.rejects(f.service.list(owner,'order',0,'a'.repeat(64)),(e:any)=>e.status===403);
  assert.deepEqual(f.counts(),{reads:0,assignments:0,writes:0});
  assert.ok(f.queries.some(sql=>sql.includes('deleted_at is null') &&
    sql.includes('admin_preview_until>clock_timestamp()') && sql.includes('for share')));
});

test('actual post denies revoked assignment and changed performer role before insertion',async()=>{
  const driver=user('driver',['driver'],'owner');
  const d=fixture(driver,false);
  await assert.rejects(d.service.post(driver,'order','synthetic','text','a'.repeat(64)),(e:any)=>e.status===403);
  assert.deepEqual(d.counts(),{reads:0,assignments:1,writes:0});
  const worker=user('worker',['master']);
  const p=fixture({...worker,roles:['client']},false);
  await assert.rejects(p.service.post(worker,'order','synthetic','text','a'.repeat(64)),(e:any)=>e.status===403);
  assert.deepEqual(p.counts(),{reads:0,assignments:0,writes:0});
});
