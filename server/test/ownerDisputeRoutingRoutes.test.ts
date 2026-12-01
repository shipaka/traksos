import test from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
import {config} from '../src/config.ts';
import {registerOwnerDisputeRouting} from '../src/http/ownerDisputeRoutingRoutes.ts';
const id='11111111-1111-4111-8111-111111111111',base='/api/admin/owner-attention/disputes';
const policy={enabled:true,firstAssignment:true,shiftHandoff:true,roster:{version:'test',staff:[]}};
test('routing is absent by default and on non-PG',()=>{
  for(const [p,driver] of [[undefined,'pg'],[policy,'mini']] as const){
    const r=new Router();registerOwnerDisputeRouting(r,{driver} as Db,p);
    assert.ok(r.match('GET',base+'/routing/capability'));
    assert.equal(r.match('POST',base+'/'+id+'/routing'),null);
  }
});
test('routing requires admin, strict generation, no client roster or assignee',async()=>{
  if(config.sandboxInstance)return;
  const r=new Router();registerOwnerDisputeRouting(r,{driver:'pg'} as Db,policy);
  const route=r.match('POST',base+'/'+id+'/routing')!;
  assert.deepEqual(route.route.auth,['admin']);
  assert.deepEqual(r.match('GET',base+'/routing/load')?.route.auth,['admin']);
  const call=(body:unknown)=>route.route.handler({params:{caseId:id},query:new URLSearchParams(),body});
  for(const body of [{action:'first'},{action:'first',generation:'0',assigneeId:id},
    {action:'handoff',generation:'0'},{action:'first',generation:'0',roster:policy.roster}])
    await assert.rejects(async()=>call(body),{status:400});
});
test('first and handoff independently disabled',async()=>{
  if(config.sandboxInstance)return;
  const r=new Router();registerOwnerDisputeRouting(r,{driver:'pg'} as Db,{...policy,firstAssignment:false});
  const route=r.match('POST',base+'/'+id+'/routing')!;
  await assert.rejects(async()=>route.route.handler({params:{caseId:id},query:new URLSearchParams(),body:{action:'first',generation:'0'}}),{status:403});
});
