import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash,randomUUID} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import {Router,HttpError,type AuthUser,type AuthedCtx} from '../src/http/router.ts';
import type {DefectOrganizationAuthorizer} from '../src/services/fleetOrganizationDefectRead.ts';
import {registerFleetDefectPartsComposition,budgetDefectPartsAuthorizer} from '../src/http/fleetDefectPartsComposition.ts';

const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
function fixture(){
  const actor:AuthUser={id:randomUUID(),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
  const orgId=randomUUID(),vehicleId=randomUUID(),sheetId=randomUUID(),ownerId=randomUUID();
  const grant={actorId:actor.id,organizationId:orgId,vehicleId,legacyOwnerId:ownerId,
    membershipId:randomUUID(),vehicleScopeId:randomUUID(),canReadDefectSheets:true};
  const grantRow={grant_id:randomUUID(),owner_membership_id:randomUUID(),actor_role:'client'};
  const bearer='a'.repeat(43),hash=createHash('sha256').update(bearer).digest('hex');
  const state={transactions:0,depth:0,allowed:true,disclose:true,session:true,permission:true,admissions:[] as string[]};
  const q={
    async one(sql:string){
      assert.equal(state.depth,1);
      if(sql.includes('sessions s join users'))return state.session?{actor_id:actor.id,expiry:'2026-12-03 00:00:00+00'}:null;
      if(sql.includes('snapshot_text'))return {revision:2,snapshot_text:null};
      if(sql.includes('fleet_defect_sheet_revisions'))return {revision:2};
      throw new Error('unexpected one');
    },
    async query(sql:string){
      assert.equal(state.depth,1);
      if(sql.includes('fleet_defect_read_grants'))return [grantRow];
      if(sql.includes('fleet_defect_part_evidence'))return [];
      throw new Error('unexpected query');
    }
  } as unknown as Queryable;
  const authorizer:DefectOrganizationAuthorizer={
    async withAccess(req,fn){assert.equal(req.actor.id,actor.id);assert.equal(state.depth,0);state.transactions++;state.depth++;
      try{return await fn(q,grant)}finally{state.depth--;}}
  };
  type Deps=NonNullable<Parameters<typeof registerFleetDefectPartsComposition>[1]['dependencies']>;
  const deps:Deps={db:{driver:'pg'},authorizer,budget:{queries:512,returnedRows:100000},
    policy:{async check(_tx,s,h,op){assert.equal(state.depth,1);assert.equal(h,hash);assert.equal(s.actorId,actor.id);
      assert.equal(op,'receipt');return state.permission?{version:'v1',canRequestReview:false}:null;},
      evidence(){throw new Error('unexpected evidence');},async canonicalDemand(){throw new Error('unexpected demand');}},
    async admit(a){assert.equal(a.sessionHash,hash);assert.equal(a.actorId,actor.id);assert.equal(a.scope.sheetId,sheetId);
      assert.equal(a.operation,'receipt');assert.equal(state.depth,0);state.admissions.push(a.phase);
      return state.allowed&&(a.phase!=='disclose'||state.disclose);}
  };
  const auth={async authenticate(t:string|null|undefined){assert.equal(t,bearer);return actor;}};
  const root='/api/fleet/organizations/'+orgId+'/vehicles/'+vehicleId+'/defect-sheets/'+sheetId+'/parts';
  const router=new Router();
  function register(patch:Partial<Parameters<typeof registerFleetDefectPartsComposition>[1]>={}){
    return registerFleetDefectPartsComposition(router,{enabled:true,auth,dependencies:deps,...patch});
  }
  async function call(){
    const match=router.match('POST',root+'/receipts')!;
    const body={expectedRevision:2,requestId:randomUUID()};
    return match.route.handler({params:match.params,user:actor,query:new URLSearchParams(),headers:{authorization:'Bearer '+bearer},
      rawBody:JSON.stringify(body),body} as AuthedCtx);
  }
  return {actor,orgId,vehicleId,sheetId,grant,q,state,authorizer,deps,root,router,register,call};
}
test('N remains off without enablement, dependencies, PG or valid budget',()=>{
  const f=fixture();assert.equal(f.register({enabled:false}),false);assert.equal(f.register({dependencies:undefined}),false);
  assert.equal(f.register({dependencies:{...f.deps,db:{driver:'mini'}}}),false);
  assert.equal(f.register({dependencies:{...f.deps,budget:{queries:0,returnedRows:1}}}),false);
  assert.equal(f.router.match('POST',f.root+'/receipts'),null);
});
test('N composes actual J/K/L/M/F/H and exposes only authorized historical observation',async()=>{
  const f=fixture();assert.equal(f.register(),true);
  assert.ok(f.router.match('POST',f.root+'/preview'));assert.ok(f.router.match('POST',f.root+'/evidence'));
  assert.deepEqual(await f.call(),{sheetId:f.sheetId,revision:2,items:[],nextBeforeEventId:null,observation:'not_observed'});
  assert.deepEqual(f.state.admissions,['execute','disclose']);assert.equal(f.state.transactions,2);
});
test('N denies admission before opening a canonical transaction',async()=>{
  const f=fixture();f.register();f.state.allowed=false;await assert.rejects(f.call(),status(429));assert.equal(f.state.transactions,0);
});
test('N separately denies disclosure after read and rejects revoked session or policy',async()=>{
  const f=fixture();f.register();f.state.disclose=false;await assert.rejects(f.call(),status(429));assert.equal(f.state.transactions,1);
  const g=fixture();g.register();g.state.session=false;await assert.rejects(g.call(),status(403));
  const h=fixture();h.register();h.state.permission=false;await assert.rejects(h.call(),status(403));
});
test('N budget exhaustion aborts the composed request',async()=>{
  const f=fixture();f.register({dependencies:{...f.deps,budget:{queries:1,returnedRows:100}}});
  await assert.rejects(f.call(),status(503));assert.deepEqual(f.state.admissions,['execute']);
});
test('N query and row budget errors remain fatal even when callback catches them',async()=>{
  const f=fixture(),req={actor:f.actor,organizationId:f.orgId,vehicleId:f.vehicleId};
  const wrapper=budgetDefectPartsAuthorizer(f.authorizer,{queries:1,returnedRows:1});
  await assert.rejects(wrapper.withAccess(req,async(q)=>{
    await q.query('fleet_defect_read_grants');try{await q.query('fleet_defect_read_grants');}catch{}
    return true;
  }),status(503));
  const two={...f.authorizer,async withAccess<T>(_r:Parameters<DefectOrganizationAuthorizer['withAccess']>[0],
    fn:(q:Queryable,g:typeof f.grant)=>Promise<T>){
    return fn({async query<R>(){return [1,2] as R[];},async one<R>(){return null as R|null;}},f.grant);
  }};
  await assert.rejects(budgetDefectPartsAuthorizer(two,{queries:10,returnedRows:1}).withAccess(req,async(q)=>{
    try{await q.query('fixture');}catch{}return true;
  }),status(503));
});
