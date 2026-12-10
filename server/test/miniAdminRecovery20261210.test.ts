import test from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import {registerMiniResearch} from '../src/services/miniResearch.ts';
import {registerMiniSubscriptions} from '../src/services/miniSubscriptions.ts';
import {createMiniRepairReviewLoader,registerMiniRepairReviewRoutes} from '../src/http/miniRepairReviewRoutes.ts';
import {canSearchModel,modelSearchParams,isAdminMiniSub,subOperationConfirmed,validResearchKeyPage} from '../../web/src/screens/miniAdminRecovery20261210.ts';
import {exactSpnFmi} from '../../web/src/screens/techBaseSearchPresentation20261209.ts';
import {setup,ok} from './helpers.ts';

test('model-only query is explicit and never sends partial SPN/FMI as exact code',()=>{
 assert.equal(canSearchModel('Volvo','FH4',true),true);
 assert.equal(canSearchModel('Volvo','',true),false);
 assert.equal(canSearchModel('Volvo','FH4',false),false);
 assert.equal(exactSpnFmi('789',''),'');
 const p=new URLSearchParams('audience=driver&kind=truck&make=Volvo&model=FH4&year=2018&code=789%3A2&group=g&page=2');
 const q=modelSearchParams(p);
 assert.equal(q.get('make'),'Volvo');assert.equal(q.get('model'),'FH4');assert.equal(q.get('year'),'2018');
 for(const k of ['code','group','page'])assert.equal(q.has(k),false);
 assert.equal(p.has('code'),true);
});
test('subscription readback distinguishes no subscription, revoked and exact expiry',async()=>{
 const router=new Router();
 let row:any=null;
 registerMiniSubscriptions(router,{one:async()=>row} as never);
 const route=router.match('GET','/api/admin/mini-subscriptions/example')!;
 assert.deepEqual(route.route.auth,['admin']);
 const read=()=>route.route.handler({params:{id:'example'}});
 assert.equal(await read(),null);
 const expiry=Date.now()+86400000;
 row={account_id:'test',expires_at:new Date(expiry),revoked_at:null,key_hash:'hidden'};
 const active=await read();
 assert.ok(active&&isAdminMiniSub(active));assert.equal(active.revokedAt,null);
 assert.equal(subOperationConfirmed(active,{kind:'grant',expiresAt:expiry}),true);
 assert.equal(subOperationConfirmed(active,{kind:'grant',expiresAt:expiry+1}),false);
 row={...row,revoked_at:new Date(expiry-86400000),key_hash:null};
 const revoked=await read();
 assert.ok(revoked&&isAdminMiniSub(revoked));assert.equal(subOperationConfirmed(revoked,{kind:'revoke'}),true);
 assert.equal(subOperationConfirmed(null,{kind:'revoke'}),false);
 assert.equal('key_hash' in revoked,false);
});
test('key list pages are admin-only and reject malformed or wrong-scope results',()=>{
 const r=new Router();registerMiniResearch(r,{} as never);
 assert.deepEqual(r.match('GET','/api/admin/mini-research/keys/page')?.route.auth,['admin']);
 const item={id:'a',created_at:'2026-12-10T00:00:00Z',revoked_at:null};
 const page={status:'active',page:1,items:[item],hasMore:false};
 assert.equal(validResearchKeyPage(page,'active',1),true);
 assert.equal(validResearchKeyPage(page,'revoked',1),false);
 assert.equal(validResearchKeyPage(page,'active',2),false);
 assert.equal(validResearchKeyPage({...page,items:[{...item,revoked_at:'2026-12-11T00:00:00Z'}]},'active',1),false);
});
test('key page filters before pagination so old active key survives revoked history',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001');
  const id='bc67be25-ec6f-4fa9-9e99-98c5d688f08f';
  await t.db.query(`insert into mini_research_keys(id,secret_hash,created_at)
    values ($1,$2,now()-interval '30 days')`,[id,'a'.repeat(64)]);
  await t.db.query(`insert into mini_research_keys(id,secret_hash,created_at,revoked_at)
    select gen_random_uuid(),md5('qa24h-key-'||g)||md5('qa24h-key-2-'||g),now()-interval '1 day',now()
    from generate_series(1,201) g`);
  const active=ok(await t.api('GET','/api/admin/mini-research/keys/page?status=active&page=1',undefined,admin.token));
  assert.equal(active.items.length,1);assert.equal(active.items[0].id,id);assert.equal(active.hasMore,false);
  assert.equal('secret_hash' in active.items[0],false);
  const revoked=ok(await t.api('GET','/api/admin/mini-research/keys/page?status=revoked&page=11',undefined,admin.token));
  assert.equal(revoked.items.length,1);assert.equal(revoked.hasMore,false);
  const legacy=ok(await t.api('GET','/api/admin/mini-research/keys',undefined,admin.token));
  assert.ok(legacy.some((x:any)=>x.id===id));assert.equal(legacy.length,201);
 }finally{await t.close();}
});
test('repair loader exposes only safe unavailable category to admin',async()=>{
 const call=async(load:ReturnType<typeof createMiniRepairReviewLoader>)=>{
  const r=new Router();registerMiniRepairReviewRoutes(r,load);
  const route=r.match('GET','/api/admin/mini-research/repair-catalog')!;
  return route.route.handler({user:{roles:['admin']},query:new URLSearchParams()});
 };
 assert.deepEqual(await call(createMiniRepairReviewLoader()),{available:false,publication:'research_only',reason:'not_configured'});
 assert.deepEqual(await call(createMiniRepairReviewLoader('/unavailable-test-path','0'.repeat(64))),{available:false,publication:'research_only',reason:'snapshot_rejected'});
});
