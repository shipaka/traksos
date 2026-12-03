import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type AuthedCtx} from '../src/http/router.ts';
import {allocationPilotEnabled,withAllocationPilot,type AllocationPilot} from '../src/services/performerExpenseAllocationAccess.ts';
import {registerPerformerExpenseAllocationStoreRoutes} from '../src/http/performerExpenseAllocationStoreRoutes.ts';
import {sha256} from '../src/util.ts';

const actor='00000000-0000-4000-8000-000000000001';
const token='synthetic-allocation-session';
const auth='Bearer '+token;
function ctx():AuthedCtx{
  return {headers:{authorization:auth},req:{rawHeaders:['Authorization',auth]},
    user:{id:actor,roles:['master'],status:'active',phone:'',name:null,owner_id:null},
    query:new URLSearchParams(),params:{},body:{}} as unknown as AuthedCtx;
}
function fixture(opts:{actorRoles?:string[];session?:boolean;expireAfter?:boolean;schema?:boolean;policy?:boolean}={}){
  const calls:string[]=[];let sessionReads=0,committed=0,rolledBack=0;
  const q:Queryable={
    async query<T>(sql:string){calls.push(sql);return [] as T[];},
    async one<T>(sql:string,params?:unknown[]){
      calls.push(sql);
      let result:unknown;
      if(sql.includes('from users')){assert.deepEqual(params,[actor]);result={roles:opts.actorRoles??['master']};}
      else if(sql.includes('from sessions')){
        assert.deepEqual(params,[sha256(token),actor]);sessionReads++;
        result=opts.session===false||(opts.expireAfter&&sessionReads>1)?null:{ok:1};
      }else if(sql.includes('to_regclass'))result={ready:opts.schema!==false};
      else throw Error('unexpected query');
      return result as T|null;
    }
  };
  const db:Db={driver:'pg',...q,async tx<T>(fn:(q:Queryable)=>Promise<T>){
    try{const r=await fn(q);committed++;return r;}catch(e){rolledBack++;throw e;}
  },async exec(){throw Error('unexpected exec');},async close(){}};
  const pilot:AllocationPilot={schemaReady:true,async authorize(conn,scope){
    assert.equal(conn,q);assert.equal(scope.actorId,actor);assert.deepEqual(Object.keys(scope).sort(),['actorId','operation']);
    calls.push('policy:'+scope.operation);return opts.policy!==false;
  }};
  return {db,pilot,q,calls,committed:()=>committed,rolledBack:()=>rolledBack};
}
test('allocation pilot disabled without explicit schema, base expense flag, pg or nonproduction',()=>{
  const f=fixture();
  assert.equal(allocationPilotEnabled(f.db,true,false,f.pilot),true);
  assert.equal(allocationPilotEnabled(f.db,false,false,f.pilot),false);
  assert.equal(allocationPilotEnabled(f.db,true,true,f.pilot),false);
  assert.equal(allocationPilotEnabled({...f.db,driver:'mini'},true,false,f.pilot),false);
  assert.equal(allocationPilotEnabled(f.db,true,false),false);
  const r=new Router();registerPerformerExpenseAllocationStoreRoutes(r,f.db,true);
  assert.equal(r.match('GET','/api/performer/expenses/allocation-capability'),null);
});
test('policy, actor and session locks bind every service operation to one transaction',async()=>{
  const f=fixture();
  const result=await withAllocationPilot(f.db,f.pilot,ctx(),'write',async bound=>{
    assert.equal(bound.driver,'pg');
    await bound.tx(async q=>{assert.equal(q,f.q);await q.query('synthetic operation');});
    return 'receipt';
  });
  assert.equal(result,'receipt');assert.equal(f.committed(),1);assert.equal(f.rolledBack(),0);
  assert.match(f.calls[0]!,/for update/);assert.match(f.calls[1]!,/for share/);
  assert.equal(f.calls[3],'policy:write');assert.equal(f.calls[4],'synthetic operation');
  assert.match(f.calls[5]!,/expires_at>clock_timestamp/);
});
test('stale roles, missing session, schema or independent approval deny before service',async()=>{
  for(const opts of [{actorRoles:['tow']},{session:false},{schema:false},{policy:false}]){
    const f=fixture(opts);
    await assert.rejects(()=>withAllocationPilot(f.db,f.pilot,ctx(),'history',async()=>{throw Error('must not execute');}),
      (e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===403);
    assert.equal(f.committed(),0);assert.equal(f.rolledBack(),1);
  }
});
test('ambiguous bearer framing denies before transaction',async()=>{
  const f=fixture(),c=ctx();
  c.req.rawHeaders.push('Authorization',auth);
  await assert.rejects(()=>withAllocationPilot(f.db,f.pilot,c,'capability',async()=>true));
  assert.equal(f.calls.length,0);
});
test('session expiry during operation prevents commit of receipt',async()=>{
  const f=fixture({expireAfter:true});
  await assert.rejects(()=>withAllocationPilot(f.db,f.pilot,ctx(),'write',async()=>true));
  assert.equal(f.committed(),0);assert.equal(f.rolledBack(),1);
});
