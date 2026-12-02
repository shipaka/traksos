import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {registerOwnerAttentionExternalCostRoutes} from '../src/http/ownerAttentionExternalCostRoutes.ts';
import type {Queryable} from '../src/db/index.ts';
import {readOwnerAttentionExternalCosts,locateOwnerAttentionExternalCost} from '../src/services/ownerAttentionExternalCosts.ts';

const status=(n:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===n;
const alert=(x:string)=>'external_cost_'+x.repeat(64);

test('PG attention source combines readable enabled scopes, excludes resolved and private data',async()=>{
  const t=await setup();
  try{
    const u=await t.db.one<{id:string}>(`insert into users(phone,roles,status) values('+79991160001',array['admin']::text[],'active') returning id`);
    assert.ok(u);
    const actor:AuthUser={id:u.id,phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
    const ids:string[]=[];
    for(const [key,enabled] of [['one',true],['two',true],['private',true],['disabled',false]] as const){
      const s=await t.db.one<{id:string}>(`insert into external_expense_scopes(accounting_key,service_key,currency,enabled)
        values($1,'sms','RUB',$2) returning id`,[key,enabled]);
      assert.ok(s);ids.push(s.id);
    }
    const before=await readOwnerAttentionExternalCosts(t.db,actor);
    assert.equal(before.coverage,'unavailable');
    assert.deepEqual(before.records,[]);
    for(const i of [0,1,3])await t.db.query('insert into external_expense_read_grants(scope_id,user_id,granted_by) values($1,$2,$2)',[ids[i],u.id]);
    assert.equal((await readOwnerAttentionExternalCosts(t.db,actor)).coverage,'complete');
    for(const [letter,idx,state] of [['a',0,'open'],['b',1,'acknowledged'],['c',0,'resolved'],['d',2,'open'],['e',3,'open']] as const){
      await t.db.query(`insert into external_expense_alert_cases(id,scope_id,baseline_start,baseline_end,current_start,current_end,policy,observation,state,responsible_id)
        values($1,$2,'2026-11-01','2026-11-02','2026-11-02','2026-11-03','{}','{"deltaMinor":5000,"private":"synthetic"}',$3,$4)`,
        [alert(letter),ids[idx],state,u.id]);
    }
    const location=await locateOwnerAttentionExternalCost(t.db,actor,alert('a'));
    assert.deepEqual(location,{id:alert('a'),scope:{accountingKey:'one',serviceKey:'sms',currency:'RUB'},state:'open'});
    assert.equal((await locateOwnerAttentionExternalCost(t.db,actor,alert('c'))).state,'resolved');
    for(const letter of ['d','e','f'])await assert.rejects(locateOwnerAttentionExternalCost(t.db,actor,alert(letter)),status(404));
    const full=await readOwnerAttentionExternalCosts(t.db,actor);
    assert.equal(full.coverage,'complete');
    assert.deepEqual(full.records.map(x=>x.id).sort(),[alert('a'),alert('b')]);
    assert.ok(full.records.every(x=>x.state==='open'&&x.priority==='normal'&&x.dueAt===null&&x.updatedAt<=full.asOf));
    assert.doesNotMatch(JSON.stringify(full),/deltaMinor|responsibleId|scopeId|synthetic/);
    const bounded=await readOwnerAttentionExternalCosts(t.db,actor,1);
    assert.equal(bounded.coverage,'partial');
    assert.equal(bounded.records.length,1);
    await t.db.query('update external_expense_read_grants set revoked_at=now() where scope_id=$1 and user_id=$2',[ids[0],u.id]);
    assert.deepEqual((await readOwnerAttentionExternalCosts(t.db,actor)).records.map(x=>x.id),[alert('b')]);
    await assert.rejects(locateOwnerAttentionExternalCost(t.db,actor,alert('a')),status(404));
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[u.id]);
    await assert.rejects(readOwnerAttentionExternalCosts(t.db,actor),status(403));
    await assert.rejects(locateOwnerAttentionExternalCost(t.db,actor,alert('b')),status(403));
  }finally{await t.close();}
});

test('malformed records do not become a complete empty queue',async()=>{
  const actor:AuthUser={id:'x',phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
  const clock='2026-11-03T12:00:00Z';
  const row={asOf:clock,hasScopes:true,items:[
    {id:alert('a'),state:'open',appearedAt:clock,updatedAt:clock},
    {id:alert('b'),state:'open',appearedAt:clock,updatedAt:'2026-11-04T00:00:00Z'},
    {id:'invalid',state:'open',appearedAt:clock,updatedAt:clock},
  ]};
  const q={one:async()=>row} as unknown as Queryable;
  const result=await readOwnerAttentionExternalCosts(q,actor);
  assert.equal(result.coverage,'partial');
  assert.deepEqual(result.records.map(x=>x.id),[alert('a')]);
  await assert.rejects(readOwnerAttentionExternalCosts(q,actor,201),status(400));
});

test('shared snapshot clock rejects later observations instead of shifting queue time',async()=>{
  const actor:AuthUser={id:'x',phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
  const earlier='2026-11-03T12:00:00Z',later='2026-11-03T12:00:01Z';
  const q={one:async()=>({asOf:later,hasScopes:true,items:[
    {id:alert('a'),state:'open',appearedAt:earlier,updatedAt:earlier},
    {id:alert('b'),state:'open',appearedAt:earlier,updatedAt:later},
  ]})} as unknown as Queryable;
  const r=await readOwnerAttentionExternalCosts(q,actor,200,Date.parse(earlier));
  assert.equal(r.asOf,Date.parse(earlier));
  assert.equal(r.coverage,'partial');
  assert.deepEqual(r.records.map(x=>x.id),[alert('a')]);
  await assert.rejects(readOwnerAttentionExternalCosts(q,actor,200,NaN),status(400));
});

test('queue locator registrar is opt-in and read-only',()=>{
  const r=new Router();
  registerOwnerAttentionExternalCostRoutes(r,{} as import('../src/db/index.ts').Db,()=>false);
  const path='/api/admin/owner-attention/external-cost/'+alert('a');
  const match=r.match('GET',path);
  assert.deepEqual(match?.route.auth,['admin']);
  assert.throws(()=>match?.route.handler({}),status(403));
  assert.equal(r.match('POST',path),null);
  assert.equal(r.match('DELETE',path),null);
});
