import test from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
import {registerExternalFinanceRoutes} from '../src/http/externalFinanceRoutes.ts';
import {config} from '../src/config.ts';
test('disabled finance integration exposes no real data routes',()=>{
  const r=new Router();registerExternalFinanceRoutes(r,{} as Db,false);
  assert.ok(r.match('GET','/api/admin/external-costs/availability'));
  assert.equal(r.match('GET','/api/admin/external-costs/scopes'),null);
  assert.equal(r.match('POST','/api/admin/external-costs/rollup'),null);
  assert.equal(r.match('GET','/api/admin/external-costs/comparison'),null);
});
test('enabled integration is admin-only and mounts no mutation or payment route',()=>{
  const r=new Router();registerExternalFinanceRoutes(r,{} as Db,true);
  for(const [method,path] of [['GET','scopes'],['POST','rollup'],['GET','comparison']]){
    const match=r.match(method,'/api/admin/external-costs/'+path);
    if(config.sandboxInstance)assert.equal(match,null);
    else assert.deepEqual(match?.route.auth,['admin']);
  }
  assert.equal(r.match('POST','/api/admin/external-costs/import'),null);
  assert.equal(r.match('POST','/api/admin/external-costs/pay'),null);
});
