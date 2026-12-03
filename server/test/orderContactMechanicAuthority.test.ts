import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {createMechanicContactAuthority,mechanicContactAdapters} from '../src/services/orderContactMechanicAuthority.ts';
import type {OrderContactCommand} from '../src/services/orderContactLifecycle.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const order=id(1),car=id(2),ownerId=id(3),org=id(4),ownerMember=id(5),first=id(6),second=id(7);
const actor=(userId:string)=>({userId,sessionHash:'a'.repeat(64)});
const proposal=(scopeEpoch:string,contactId=first):OrderContactCommand=>({orderId:order,scopeEpoch,contactId,
  role:'mechanic',action:'propose',assignmentId:id(21),requestId:id(22),expectedRevision:0,expiresAt:200000});
const root={order_id:order,client_id:ownerId,vehicle_id:car,status:'accepted',service:'electric',
  order_generation:'11',vehicle_generation:'12',owner_generation:'13'};
const organization={organization_id:org,owner_membership_id:ownerMember,org_generation:'14',owner_membership_generation:'15'};
const grant=(user_id:string,n:number)=>({membership_id:id(n),scope_id:id(n+1),user_id,membership_generation:String(n+50),scope_generation:String(n+51)});
function fixture(){
  let currentRoot={...root},orgs=[{...organization}],grants=[grant(first,30),grant(second,32)];
  let generations=new Map([[ownerId,'13'],[first,'16'],[second,'17']]),water={org:'14',member:'82',grant:'83'};
  let gate=true,live=true,blocked=new Set<string>(),history:unknown[]=[],queries=0;
  const q={async one(sql:string,p:unknown[]=[]){
    queries++;
    if(sql.startsWith('select client_id::text'))return {client_id:currentRoot.client_id,vehicle_id:currentRoot.vehicle_id};
    if(sql.startsWith('select id from fleet_organizations'))return {id:org};
    if(sql.includes('o.contact_scope_generation::text'))return currentRoot;
    if(sql.includes("member_role='owner'")&&sql.startsWith('select id from fleet_organization_memberships'))return {id:ownerMember};
    if(sql.includes('join public.sessions'))return live?{id:p[0]}:null;
    if(sql.includes('max(contact_scope_generation)'))return water;
    if(sql.includes('clock_timestamp())*1000'))return {ms:'100000'};
    throw Error('unexpected one '+sql);
  },async query(sql:string,p:unknown[]=[]){
    queries++;
    if(sql.includes('org_generation')&&sql.includes('owner_membership_generation'))return orgs;
    if(sql.includes('s.contact_scope_generation::text'))return grants;
    if(sql.startsWith('select id,roles,status,owner_id')){
      return (p[0] as string[]).map(userId=>({id:userId,roles:[userId===ownerId?'client':'driver'],status:blocked.has(userId)?'blocked':'active',
        owner_id:null,deleted_at:null,delete_requested_at:null,admin_preview_until:null}));
    }
    if(sql.includes('contact_scope_generation::text as generation'))
      return (p[0] as string[]).map(userId=>({id:userId,generation:generations.get(userId),name:userId===first?'Первый':'Второй'}));
    if(sql.includes('order by assignment_id,revision'))return history;
    throw Error('unexpected query '+sql);
  }} as unknown as Queryable;
  const authority=createMechanicContactAuthority(async()=>gate);
  return {q,authority,adapters:mechanicContactAdapters(authority),queries:()=>queries,
    status:(status:string)=>{currentRoot.status=status;},generation:(userId:string,g:string)=>generations.set(userId,g),
    water:(g:string)=>{water={...water,grant:g};},block:(userId:string)=>blocked.add(userId),
    grants:(rows:typeof grants)=>{grants=rows;},orgs:(rows:typeof orgs)=>{orgs=rows;},disable:()=>{gate=false;},
    expire:()=>{live=false;},history:(rows:unknown[])=>{history=rows;}};
}
test('owner and assigned mechanics share one role-specific epoch and only authorized candidate set',async()=>{
  const f=fixture();
  const a=await f.authority.current(f.q,actor(ownerId),order);
  const b=await f.authority.current(f.q,actor(first),order);
  assert.ok(a&&b);assert.equal(a.viewer,'owner');assert.equal(b.viewer,'mechanic');
  assert.equal(a.scope.scopeEpoch,b.scope.scopeEpoch);assert.match(a.scope.scopeEpoch,/^mechanic-v1:[a-f0-9]{64}$/);
  assert.deepEqual(a.candidates.map(c=>c.contactId),[first,second]);
  assert.equal(await f.authority.current(f.q,actor(id(99)),order),null);
  const one=await f.adapters.lifecycle.authorize(f.q,actor(ownerId),proposal(a.scope.scopeEpoch,first));
  const two=await f.adapters.lifecycle.authorize(f.q,actor(ownerId),proposal(a.scope.scopeEpoch,second));
  assert.equal(one?.scope.scopeEpoch,two?.scope.scopeEpoch,'target selection cannot change role epoch');
});
test('revocation watermark, member generation and account ABA change mechanic epoch',async()=>{
  const f=fixture(),before=await f.authority.current(f.q,actor(ownerId),order);
  f.water('100');const next=await f.authority.current(f.q,actor(ownerId),order);
  assert.notEqual(before?.scope.scopeEpoch,next?.scope.scopeEpoch);
  f.grants([grant(first,40),grant(second,32)]);
  const regrant=await f.authority.current(f.q,actor(ownerId),order);
  assert.notEqual(regrant?.scope.scopeEpoch,next?.scope.scopeEpoch);
  f.generation(first,'101');
  assert.notEqual((await f.authority.current(f.q,actor(ownerId),order))?.scope.scopeEpoch,regrant?.scope.scopeEpoch);
});
test('ineligible scoped account is excluded, foreign mechanic cannot use scope',async()=>{
  const f=fixture();f.block(first);
  const p=await f.authority.current(f.q,actor(ownerId),order);
  assert.deepEqual(p?.candidates.map(c=>c.contactId),[second]);
  assert.equal(await f.authority.current(f.q,actor(first),order),null);
  assert.equal(await f.adapters.lifecycle.authorize(f.q,actor(ownerId),proposal(p!.scope.scopeEpoch,first)),null);
});
test('ambiguous organizations, grant overflow, duplicates and malformed generations deny',async()=>{
  const a=fixture();a.orgs([{...organization},{...organization,organization_id:id(90)}]);
  assert.equal(await a.authority.current(a.q,actor(ownerId),order),null);
  const b=fixture();b.grants([grant(first,30),grant(first,32)]);
  assert.equal(await b.authority.current(b.q,actor(ownerId),order),null);
  const c=fixture();c.grants(Array.from({length:21},(_,i)=>grant(id(100+i),150+i)));
  assert.equal(await c.authority.current(c.q,actor(ownerId),order),null);
  const d=fixture();d.generation(first,'999999999999999999999');
  assert.equal(await d.authority.current(d.q,actor(ownerId),order),null);
});
test('active order, current session, independent deployment gate and purpose are mandatory',async()=>{
  const f=fixture(),p=await f.authority.current(f.q,actor(ownerId),order);
  assert.ok(p);
  assert.equal((await f.adapters.read.authorize(f.q,actor(ownerId),order,'technical',100000))?.authority.eligible.length,2);
  assert.equal(await f.adapters.read.authorize(f.q,actor(ownerId),order,'arrival',100000),null);
  assert.equal(await f.adapters.read.authorize(f.q,actor(first),order,'technical',100000),null);
  f.status('completed');
  assert.equal(await f.authority.current(f.q,actor(ownerId),order),null);
  assert.equal((await f.authority.current(f.q,actor(ownerId),order,true))?.activeOrder,false);
  assert.equal(await f.adapters.lifecycle.authorize(f.q,actor(ownerId),proposal(p.scope.scopeEpoch)),null);
  f.status('accepted');f.expire();assert.equal(await f.authority.current(f.q,actor(ownerId),order),null);
  const g=fixture();g.disable();assert.equal(await g.authority.current(g.q,actor(ownerId),order),null);assert.equal(g.queries(),0);
});
test('mechanic accepts only own assignment; no payer or driver operation and corrupt history blocks write',async()=>{
  const f=fixture(),p=(await f.authority.current(f.q,actor(ownerId),order))!;
  const c=proposal(p.scope.scopeEpoch);
  const {expiresAt:_,...rest}=c as Extract<OrderContactCommand,{action:'propose'}>;
  const accept={...rest,action:'accept' as const,expectedRevision:1 as const};
  assert.ok(await f.adapters.lifecycle.authorize(f.q,actor(first),accept));
  assert.equal(await f.adapters.lifecycle.authorize(f.q,actor(second),accept),null);
  assert.equal(await f.adapters.lifecycle.authorize(f.q,actor(ownerId),{...c,role:'payer'}),null);
  assert.equal(await f.adapters.lifecycle.authorize(f.q,actor(ownerId),{...c,role:'driver'}),null);
  f.history([{}]);assert.equal(await f.adapters.lifecycle.authorize(f.q,actor(ownerId),c),null);
});
