import test from 'node:test';
import assert from 'node:assert/strict';
import {Router,type AuthUser} from '../src/http/router.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {registerPartFailureModule,type PartFailureModuleOptions} from '../src/http/partFailureModule.ts';
import {partFailureCapabilityMatches} from '../../web/src/screens/fleetPartFailureCapability.ts';
const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const scope='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003';
const choice={id:'r',policy:{part:{manufacturerId:'m',articleId:'a',variantId:'v'},metric:'days' as const,
  threshold:90,installedFrom:'2025-01-01',installedBefore:'2025-02-01',asOf:'2025-06-01'}};
function fixture(){
  let checks=0,reads=0,allow=true;
  const q:Queryable={async query<T>(){return [] as T[];},async one<T>(sql:string){
    assert.match(sql,/fleet_organization_memberships/);return {authorized:true,vehicles:[]} as T;
  }};
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);},
    async exec(){throw Error('unexpected write');},async close(){}};
  const options:PartFailureModuleOptions={enabled:true,reports:[choice],privacy:{minimumInstallations:2,minimumVehicles:2},
    evidence:{historicalGrant:async()=>null,verifyRevision:async()=>false,proofs:async()=>{throw Error('unexpected proof');}},
    publication:{authorize:async()=>{throw Error('unexpected reservation');}},
    visibleReportIds:async()=>{reads++;return ['r'];},verifyRequest:async()=>{checks++;return allow;}};
  return {db,options,counts:()=>({checks,reads}),deny:()=>{allow=false;}};
}
test('composition defaults off and rejects enabled incomplete authority or mini database',()=>{
  const f=fixture(),router=new Router();
  registerPartFailureModule(router,f.db);
  assert.equal(router.match('GET','/api/fleet/parts/failure-reports'),null);
  assert.throws(()=>registerPartFailureModule(router,{...f.db,driver:'mini'},f.options),/missing_part_failure_module_authority/);
  assert.throws(()=>registerPartFailureModule(router,f.db,{...f.options,publication:undefined!}),/missing_part_failure_module_authority/);
  assert.equal(router.match('POST','/api/fleet/parts/failure-report'),null);
});
test('composed discovery checks session twice and canonical current owner, no reservation',async()=>{
  const f=fixture(),router=new Router();registerPartFailureModule(router,f.db,f.options);
  const get=router.match('GET','/api/fleet/parts/failure-reports');assert.ok(get);
  const ctx={user:actor,query:new URLSearchParams({scopeId:scope})};
  assert.deepEqual(await get.route.handler(ctx),{scopeId:scope,reports:[choice]});
  assert.deepEqual(f.counts(),{checks:2,reads:1});
  f.deny();await assert.rejects(get.route.handler(ctx),{status:403});
  assert.deepEqual(f.counts(),{checks:3,reads:1});
  await assert.rejects(get.route.handler({...ctx,user:{...actor,roles:['driver']}}),{status:403});
});
test('host capability is owner only and bound to exact organization and session',()=>{
  const req={organizationId:scope,audience:'owner' as const};
  const cap={organizationId:scope,sessionKey:'s1',revision:'rev1'};
  assert.equal(partFailureCapabilityMatches(cap,req,'s1'),true);
  assert.equal(partFailureCapabilityMatches(undefined,req,'s1'),false);
  assert.equal(partFailureCapabilityMatches(cap,{...req,audience:'mechanic'},'s1'),false);
  assert.equal(partFailureCapabilityMatches(cap,{...req,organizationId:other},'s1'),false);
  assert.equal(partFailureCapabilityMatches(cap,req,'s2'),false);
  assert.equal(partFailureCapabilityMatches({...cap,revision:''},req,'s1'),false);
});
