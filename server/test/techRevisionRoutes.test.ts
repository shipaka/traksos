import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { Router, type Ctx } from '../src/http/router.ts';
import { registerTechRevisionRoutes,parseTechCatalogAudience,techRevisionActor } from '../src/http/techRevisionRoutes.ts';
import { TECHBASE_CATALOG, type TechDocument } from '../src/domain/techbase.ts';
import { TechRevisionReadGate } from '../src/services/techRevisionReadGate.ts';

const userId='12345678-1234-1234-1234-123456789abc';
const token='a'.repeat(43);
const policy={accountAllowed:()=>true,canAct:async()=>false,
  verifyCommand:async()=>false,verifyCurrent:async()=>false};
function fixture(){
  const locks:string[]=[];
  let active=true,allowBudget=true,reads=0,role=['client'];
  const q={
    async one(sql:string){
      if(sql.includes('from users'))return active?{id:userId,phone:'+70000000000',roles:role}:null;
      if(sql.includes('from sessions'))return active?{ok:1}:null;
      if(sql.includes('count(*)'))return {n:'0',bytes:'0'};
      throw Error('unexpected one');
    },
    async query(sql:string,params:unknown[]){
      if(sql.includes('pg_advisory_xact_lock')){locks.push(String(params[0]));return [];}
      if(sql.includes('order by sequence')){reads++;return [];}
      throw Error('unexpected query');
    }
  } as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const r=new Router();
  const budget={consume:async()=>allowBudget};
  const ctx={req:{headers:{authorization:'Bearer '+token}},user:{id:userId,status:'active',roles:['client']},
    query:new URLSearchParams(),params:{},rawBody:'{}',body:{}} as unknown as Ctx;
  const enable=()=>registerTechRevisionRoutes(r,db,{enabled:true,policy,budget});
  const get=async(path:string,query='')=>{
    const m=r.match('GET',path);
    assert.ok(m);
    return m.route.handler({...ctx,query:new URLSearchParams(query),params:m.params});
  };
  return {r,db,ctx,enable,get,locks,reads:()=>reads,revoke:()=>{active=false;},
    denyBudget:()=>{allowBudget=false;},setRole:(v:string[])=>{role=v;}};
}
test('disabled registrar does not register routes; refuses duplicate legacy route',()=>{
  const f=fixture();registerTechRevisionRoutes(f.r,f.db);
  assert.equal(f.r.match('GET','/api/techbase'),null);
  f.r.get('/api/techbase',true,()=>({documents:[]}));
  assert.throws(f.enable);
});
test('strict single audience and genuine server bearer binding',()=>{
  assert.equal(parseTechCatalogAudience(new URLSearchParams('audience=driver')),'driver');
  for(const s of ['audience=','audience=admin','audience=driver&audience=master','document=x'])
    assert.throws(()=>parseTechCatalogAudience(new URLSearchParams(s)));
  const f=fixture();assert.equal(techRevisionActor(f.ctx).userId,userId);
  assert.match(techRevisionActor(f.ctx).sessionId,/^[a-f0-9]{64}$/);
  assert.notEqual(techRevisionActor(f.ctx).sessionId,token);
  assert.throws(()=>techRevisionActor({...f.ctx,req:{headers:{authorization:'Bearer fake'}} as Ctx['req']}));
});
test('empty revision histories do not fall back to static links; locks sorted',async()=>{
  const f=fixture();f.enable();
  assert.deepEqual(await f.get('/api/techbase'),{audiences:['driver'],documents:[]});
  const linkOnly=TECHBASE_CATALOG.filter(d=>!d.illustratedMaterial);
  assert.deepEqual(f.locks,linkOnly.map(d=>'tech-revision:'+d.id).sort());
  assert.equal(f.reads(),linkOnly.filter(d=>d.audience==='driver').length);
});
test('foreign audience or revoked session fails without history disclosure',async()=>{
  const f=fixture();f.enable();
  await assert.rejects(f.get('/api/techbase','audience=master'));
  assert.equal(f.reads(),0);
  f.revoke();
  await assert.rejects(f.get('/api/techbase'));
  assert.equal(f.reads(),0);
});
test('shared budget denial happens before catalog locks and reads',async()=>{
  const f=fixture();f.enable();f.denyBudget();
  await assert.rejects(f.get('/api/techbase'),(e:any)=>e.status===429);
  assert.deepEqual(f.locks,[]);
});
test('detail does not expose absent revision or foreign document',async()=>{
  const f=fixture();f.enable();
  await assert.rejects(f.get('/api/techbase/documents/scania-driver'),(e:any)=>e.status===404);
  const count=f.reads();
  const master=TECHBASE_CATALOG.find(d=>d.audience==='master')!;
  await assert.rejects(f.get('/api/techbase/documents/'+master.id),(e:any)=>e.status===404);
  assert.equal(f.reads(),count);
});
test('list rejects total history budget even when all revisions are unavailable',async()=>{
  const q={one:async()=>({n:'0',bytes:'4000000'}),query:async()=>[]} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const gate=new TechRevisionReadGate(db,{roles:async()=>['client'],authorizeCurrent:async()=>true});
  await assert.rejects(gate.list({userId,sessionId:'a'.repeat(64)}),/catalog history limit/);
});

test('inline cards do not consume external link locks or fall back through the legacy reader',async()=>{
  const catalog=TECHBASE_CATALOG as TechDocument[];
  const legacy=catalog.find(d=>d.audience==='driver'&&!d.illustratedMaterial)!;
  const inline:TechDocument={...legacy,id:'qa-inline-record',illustratedMaterial:{status:'approved',version:'r1',caption:'Test',path:['A','B','C']}};
  catalog.push(inline);
  try{
    const f=fixture();f.enable();
    assert.deepEqual(await f.get('/api/techbase'),{audiences:['driver'],documents:[]});
    assert.ok(!f.locks.includes('tech-revision:'+inline.id));
    const priorReads=f.reads();
    await assert.rejects(f.get('/api/techbase/documents/'+inline.id),(e:any)=>e.status===404);
    assert.equal(f.reads(),priorReads);
  }finally{catalog.pop();}
});
test('external link budget stays capped at 128 before locks',async()=>{
  const catalog=TECHBASE_CATALOG as TechDocument[];
  const n=catalog.length,legacy=catalog.find(d=>!d.illustratedMaterial)!;
  const count=129-catalog.filter(d=>!d.illustratedMaterial).length;
  assert.ok(count>0);
  for(let i=0;i<count;i++)catalog.push({...legacy,id:'qa-external-budget-'+i});
  try{const f=fixture();f.enable();await assert.rejects(f.get('/api/techbase'),/invalid TechBase catalog scope/);assert.deepEqual(f.locks,[]);}
  finally{catalog.splice(n);}
});
