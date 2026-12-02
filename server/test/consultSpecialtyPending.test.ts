import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {ConsultScope,ConsultConsent} from '../src/domain/consultSpecialtyQuote.ts';
import {ConsultSpecialtyPending} from '../src/services/consultSpecialtyPending.ts';

const owner='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002',vehicle='00000000-0000-4000-8000-000000000003',id='00000000-0000-4000-8000-000000000004',other='00000000-0000-4000-8000-000000000005';
const scope:ConsultScope={clientId:owner,actorId:actor,vehicleId:vehicle};
const consent:ConsultConsent={quoteId:id,specialty:'electric',tariffRevision:'r1',total:95000,accepted:true};
const hash='a'.repeat(64);
function fixture(){
  let row={id,client_id:owner,actor_id:actor,vehicle_id:vehicle,specialty:'electric',tariff_revision:'r1',total:95000,
    issued_ms:'1000',expires_ms:'2000',order_id:null as string|null,pending_ms:null as string|null,pending_terms_revision:null as string|null};
  let now='1500',allowed=true,assigned=true,session=true,competing=false,ambiguous=false,termsCalls=0;
  const sqls:string[]=[];
  const q={
    async query(sql:string,p:unknown[]){sqls.push(sql);
      if(sql.includes('from users'))return [{id:owner,roles:['client'],owner_id:null,fleet:{},phone:'+70000000001'},{id:actor,roles:['driver'],owner_id:owner,fleet:null,phone:'+70000000002'}];
      if(sql.includes('from consult_specialty_quotes'))return p[0]===actor&&p[1]===owner&&row.pending_ms!==null?[{...row}]:[];
      throw new Error('unexpected query');
    },
    async one(sql:string,p:unknown[]=[]){sqls.push(sql);
      if(sql.startsWith('update consult_specialty_quotes')){
        assert.deepEqual(p,[id,Number(now),'terms-r1',actor]);
        if(ambiguous)throw new Error('unique conflict or unknown commit');
        if(competing||row.pending_ms!==null)return null;
        row={...row,pending_ms:now,pending_terms_revision:'terms-r1'};return {id};
      }
      if(sql.includes('from consult_specialty_quotes'))return {...row};
      if(sql.includes('from sessions'))return session?{ok:1}:null;
      if(sql.includes('from vehicles'))return {id:vehicle,owner_id:owner,driver_id:assigned?actor:null};
      if(sql.includes('clock_timestamp()'))return {ms:now};
      throw new Error('unexpected query');
    }
  } as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);}} as Db;
  const store=new ConsultSpecialtyPending(db,async(_q,s,c,r)=>{termsCalls++;assert.deepEqual(s,scope);assert.deepEqual(c,consent);return allowed&&r==='terms-r1';},true);
  return {db,store,sqls,reserve:(s=scope,c=consent)=>store.reserve(s,hash,c,'terms-r1'),read:()=>store.read(actor,owner,hash),
    now:(v:string)=>{now=v;},deny:()=>{allowed=false;},unassign:()=>{assigned=false;},expire:()=>{session=false;},
    compete:()=>{competing=true;},ambiguous:()=>{ambiguous=true;},get termsCalls(){return termsCalls;},
    patch:(v:Partial<typeof row>)=>{row={...row,...v};}};
}
test('exact quote reservation is durable on original row and cannot reserve twice',async()=>{
  const f=fixture();assert.equal(await f.reserve(),true);assert.equal(await f.reserve(),false);
  assert.deepEqual(await f.read(),{scope:{actorId:actor,clientId:owner},body:{...consent,vehicleId:vehicle}});
  assert.equal(f.sqls.filter(s=>s.startsWith('update')).length,1);
});
test('default-off, changed quote or denied complete terms never writes',async()=>{
  const f=fixture();assert.equal(await new ConsultSpecialtyPending(f.db,async()=>true).reserve(scope,hash,consent,'terms-r1'),false);
  assert.equal(f.sqls.length,0);assert.equal(await f.reserve(scope,{...consent,total:1}),false);assert.equal(f.termsCalls,0);
  f.deny();assert.equal(await f.reserve(),false);assert.equal(f.sqls.filter(s=>s.startsWith('update')).length,0);
});
test('expiry, assignment and session are checked before reservation',async()=>{
  const f=fixture();f.now('2000');assert.equal(await f.reserve(),false);
  const g=fixture();g.unassign();assert.equal(await g.reserve(),false);
  const h=fixture();h.expire();assert.equal(await h.reserve(),false);
});
test('historical proof survives expiry and consumed state, but not lost authority',async()=>{
  const f=fixture();assert.equal(await f.reserve(),true);f.now('9000');f.patch({order_id:other});
  assert.ok(await f.read());f.unassign();assert.equal(await f.read(),null);
  assert.equal(await f.store.read(actor,other,hash),null);
});
test('existing actor fence rejects another reservation; ambiguous DB error propagates',async()=>{
  const f=fixture();f.compete();assert.equal(await f.reserve(),false);
  const g=fixture();g.ambiguous();await assert.rejects(g.reserve(),/unknown commit/);
});
test('malformed historical pending window and session loss hide proof',async()=>{
  const f=fixture();await f.reserve();f.patch({pending_ms:'2000'});assert.equal(await f.read(),null);
  const g=fixture();await g.reserve();g.expire();assert.equal(await g.read(),null);
});
