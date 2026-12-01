import test from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
import {config} from '../src/config.ts';
import {registerPlatformStaffTemporaryRoutes} from '../src/http/platformStaffTemporaryRoutes.ts';
const id='11111111-1111-4111-8111-111111111111';
test('disabled and mini driver expose no issuance, inventory or data routes',()=>{
  for(const [enabled,driver] of [[false,'pg'],[true,'mini']] as const){
    const r=new Router();registerPlatformStaffTemporaryRoutes(r,{driver} as Db,enabled);
    assert.ok(r.match('GET','/api/staff/temporary-access/availability'));
    assert.equal(r.match('POST','/api/admin/staff-temporary/issue'),null);
    assert.equal(r.match('GET','/api/staff/temporary-access/mine'),null);
    assert.equal(r.match('GET','/api/staff/temporary-access/'+id+'/summary'),null);
  }
});
test('roles separated at router and no arbitrary payment or privilege route',()=>{
  if(config.sandboxInstance)return;
  const r=new Router();registerPlatformStaffTemporaryRoutes(r,{driver:'pg'} as Db,true);
  for(const [method,path] of [['GET','options'],['GET','issued'],['POST','issue'],['POST',id+'/revoke']])
    assert.deepEqual(r.match(method,'/api/admin/staff-temporary/'+path)?.route.auth,['admin']);
  assert.deepEqual(r.match('GET','/api/staff/temporary-access/mine')?.route.auth,['moderator']);
  assert.deepEqual(r.match('GET','/api/staff/temporary-access/'+id+'/summary')?.route.auth,['moderator']);
  assert.equal(r.match('POST','/api/staff/temporary-access/'+id+'/payment'),null);
});
test('rejects duplicate query, extra fields and non-allowlisted capability before service access',async()=>{
  if(config.sandboxInstance)return;
  const r=new Router();registerPlatformStaffTemporaryRoutes(r,{driver:'pg'} as Db,true);
  const list=r.match('GET','/api/admin/staff-temporary/issued')!.route.handler;
  const create=r.match('POST','/api/admin/staff-temporary/issue')!.route.handler;
  const body={scopeId:id,subjectId:id,requestKey:id,capability:'external_cost_alert_summary_read',durationSeconds:60,reason:'Temporary review'};
  await assert.rejects(async()=>list({query:new URLSearchParams('limit=1&limit=2')}),{status:400});
  await assert.rejects(async()=>create({query:new URLSearchParams(),body:{...body,role:'admin'}}),{status:400});
  await assert.rejects(async()=>create({query:new URLSearchParams(),body:{...body,capability:'payment_execute'}}),{status:400});
});
