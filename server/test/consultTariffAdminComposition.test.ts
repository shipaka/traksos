import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db} from '../src/db/index.ts';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerConsultTariffAdminRoutes,TARIFF_ADMIN_REVIEW_PATH,TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH} from '../src/http/consultTariffAdminRoutes.ts';
import {composeConsultTariffAdmin} from '../src/services/consultTariffAdminComposition.ts';
const actorId='00000000-0000-4000-8000-000000000001';
const config={enabled:true,production:true,sandbox:false,auditAndGrantPrivilegesReady:true,ingressAndLogRedactionReady:true,persistentAdmissionReady:true,
  tariff:{enabled:true,specialties:['electric'],approvers:[actorId]},confirmationTtlSeconds:60,
  ingress:{enabled:true,origin:'https://admin.example.test',transport:'direct-tls' as const},
  admission:{review:{windowSeconds:60,session:15,actor:30,global:60},confirmation:{windowSeconds:900,session:3,actor:5,global:10},decision:{windowSeconds:60,session:5,actor:10,global:20}}};
function fixture(){
  const db={driver:'pg',async tx(){throw Error('unexpected database access');}} as unknown as Db;
  const p={db,auth:{async authenticate(){return null;}}};
  return p;
}
test('composition defaults closed and requires explicit deployment gates',()=>{
  const p=fixture();
  for(const c of [{...config,enabled:false},{...config,sandbox:true},{...config,production:false},{...config,auditAndGrantPrivilegesReady:false},
    {...config,ingressAndLogRedactionReady:false},{...config,persistentAdmissionReady:false},{...config,confirmationTtlSeconds:121},
    {...config,tariff:{...config.tariff,approvers:[]}},{...config,admission:{...config.admission,confirmation:{windowSeconds:60,session:1,actor:2,global:3}}}])assert.equal(composeConsultTariffAdmin(p,c),null);
  assert.equal(composeConsultTariffAdmin({...p,db:{...p.db,driver:'mini'}},config),null);
});
test('composition supplies real shared providers and rejects invalid scope before database access',async()=>{
  const c=composeConsultTariffAdmin(fixture(),config);assert.ok(c);
  const b={actorId:'bad',sessionHash:'bad'},r={settingsAuditId:'101',pricingDigest:'a'.repeat(64),lastDecisionId:null};
  assert.equal(await c.deps.reserve(b,'review'),false);
  assert.equal(await c.deps.service.read(b),null);
  assert.equal(await c.deps.confirmation!.issue(b,r,'approve','synthetic'),null);
  assert.deepEqual(await c.deps.service.decide(b,r,'approve','A'.repeat(43)),{kind:'unavailable'});
  assert.equal(await c.approvedTariff({} as never,{},'electric'),null);
});

test('composition rejects absent, disabled or malformed concrete ingress despite release flags',()=>{
  const p=fixture();
  for(const ingress of [undefined,{...config.ingress,enabled:false},{...config.ingress,origin:'http://admin.example.test'},
    {...config.ingress,transport:'isolated-proxy',proxyPeer:'not-an-ip'}])
    assert.equal(composeConsultTariffAdmin(p,{...config,ingress} as Parameters<typeof composeConsultTariffAdmin>[1]),null);
});
function request(path:string,origin=config.ingress.origin,tls=true):Ctx{
  const authorization='Bearer '+Buffer.alloc(32,7).toString('base64url');
  return {body:{},rawBody:'{}',query:new URLSearchParams(),req:{url:path,method:'POST',socket:{encrypted:tls},headers:{authorization},
    rawHeaders:['Host','admin.example.test','Origin',origin,'Content-Type','application/json','Authorization',authorization]}} as unknown as Ctx;
}
test('composed gate snapshots origin and protects all registered admin paths',async()=>{
  const mutable={...config,ingress:{...config.ingress}},c=composeConsultTariffAdmin(fixture(),mutable);assert.ok(c);
  mutable.ingress.origin='https://other.example.test';
  const r=new Router();registerConsultTariffAdminRoutes(r,c.deps,{enabled:true,decisionEnabled:true,production:true,sandbox:false,pg:true});
  for(const path of [TARIFF_ADMIN_REVIEW_PATH,TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH]){
    const match=r.match('POST',path);assert.ok(match);
    assert.equal(c.deps.secureRequest!(request(path)),true);
    assert.equal(c.deps.secureRequest!(request(path,mutable.ingress.origin)),false);
    assert.deepEqual(await match.route.handler(request(path,config.ingress.origin,false)),{kind:'unavailable'});
  }
});
