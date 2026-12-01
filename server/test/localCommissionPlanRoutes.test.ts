import test from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
import {config} from '../src/config.ts';
import {registerLocalCommissionPlans} from '../src/http/localCommissionPlanRoutes.ts';
const base='/api/admin/commission-local-plans',id='11111111-1111-4111-8111-111111111111';
test('proposal routes default off, only availability and never activate',()=>{
  const r=new Router();registerLocalCommissionPlans(r,{driver:'pg'} as Db);
  assert.ok(r.match('GET',base+'/availability'));
  assert.equal(r.match('POST',base),null);
  const a=new Router();registerLocalCommissionPlans(a,{driver:'pg'} as Db,true);
  if(config.sandboxInstance)return;
  assert.deepEqual(a.match('POST',base)?.route.auth,['admin']);
  assert.deepEqual(a.match('POST',base+'/'+id+'/review')?.route.auth,['admin']);
  assert.equal(a.match('POST',base+'/'+id+'/activate'),null);
});
test('reject activation or client-supplied state and duplicate query before DB',async()=>{
  if(config.sandboxInstance)return;
  const r=new Router();registerLocalCommissionPlans(r,{driver:'pg'} as Db,true);
  const h=r.match('POST',base+'/'+id+'/review')!.route.handler;
  const query=new URLSearchParams(),reason='Reviewed proposal';
  for(const body of [{action:'activate',revision:1,reason},{action:'approve',revision:1,reason,enabled:true}])
    await assert.rejects(async()=>h({params:{id},body,query}),{status:400});
  const l=r.match('GET',base)!.route.handler;
  await assert.rejects(async()=>l({query:new URLSearchParams('limit=1&limit=2')}),{status:400});
});
