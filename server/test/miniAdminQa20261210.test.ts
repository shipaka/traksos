import test from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
import {registerMiniResearch} from '../src/services/miniResearch.ts';
import {registerMiniSubscriptions} from '../src/services/miniSubscriptions.ts';
import {registerMiniRepairReviewRoutes,createMiniRepairReviewLoader} from '../src/http/miniRepairReviewRoutes.ts';

test('key list pages active and revoked independently, with bounded query and no secrets',async()=>{
  const calls:{sql:string;params:unknown[]}[]=[];
  const router=new Router();
  registerMiniResearch(router,{query:async(sql:string,params:unknown[]=[])=>{
    calls.push({sql,params});return Array.from({length:51},(_,i)=>({id:String(i),created_at:'2026-01-01',revoked_at:null}));
  }} as unknown as Db);
  const route=router.match('GET','/api/admin/mini-research/keys')!.route;
  assert.deepEqual(route.auth,['admin']);
  const result=await route.handler({query:new URLSearchParams('status=active&page=2')} as any) as any;
  assert.deepEqual(calls[0].params,[true,50]);
  assert.match(calls[0].sql,/where \(revoked_at is null\)=\$1/);
  assert.doesNotMatch(calls[0].sql,/secret_hash/);
  assert.equal(result.items.length,50);assert.equal(result.hasMore,true);
  await route.handler({query:new URLSearchParams('status=revoked&page=1')} as any);
  assert.deepEqual(calls[1].params,[false,0]);
  await assert.rejects(async()=>route.handler({query:new URLSearchParams('status=all&page=0')} as any));
  assert.equal(calls.length,2);
});
test('admin subscription read distinguishes missing and revoked without exposing key hash',async()=>{
  const id='12345678-1234-4234-8234-123456789abc';
  let row:any=null;
  const router=new Router();registerMiniSubscriptions(router,{one:async()=>row} as unknown as Db);
  const route=router.match('GET','/api/admin/mini-subscriptions/'+id)!.route;
  assert.deepEqual(route.auth,['admin']);
  assert.equal(await route.handler({params:{id}} as any),null);
  row={account_id:id,expires_at:new Date('2027-01-01'),revoked_at:new Date('2026-12-10'),key_hash:null};
  const r=await route.handler({params:{id}} as any) as any;
  assert.equal(r.active,false);assert.equal(r.revokedAt,row.revoked_at.getTime());assert.equal(r.hasKey,false);
  assert.equal('key_hash' in r,false);
});
test('admin research snapshot absence and integrity rejection remain fail-closed and distinct',async()=>{
  assert.equal(await createMiniRepairReviewLoader(undefined,undefined,true)(),null);
  await assert.rejects(createMiniRepairReviewLoader('/not-used','bad-digest',true)(),{message:'snapshot_rejected'});
  for(const [load,reason] of [[async()=>null,'not_configured'],[async()=>{throw Error('private path');},'snapshot_rejected']] as const){
    const router=new Router();registerMiniRepairReviewRoutes(router,load);
    const route=router.match('GET','/api/admin/mini-research/repair-catalog')!.route;
    assert.deepEqual(await route.handler({user:{roles:['admin']},query:new URLSearchParams()} as any),{available:false,publication:'research_only',reason});
    await assert.rejects(async()=>route.handler({user:{roles:['master']},query:new URLSearchParams()} as any),{status:403});
  }
});
