import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {IncomingMessage} from 'node:http';
import {Readable} from 'node:stream';
import type {Db} from '../src/db/index.ts';
import {Router} from '../src/http/router.ts';
import {mountConsultTariffAdminModule} from '../src/http/consultTariffAdminModule.ts';
import {TARIFF_ADMIN_REVIEW_PATH,TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH} from '../src/http/consultTariffAdminRoutes.ts';
const actorId='00000000-0000-4000-8000-000000000001',origin='https://admin.example.test';
const config={enabled:true,mountEnabled:true,production:true,sandbox:false,auditAndGrantPrivilegesReady:true,
  ingressAndLogRedactionReady:true,persistentAdmissionReady:true,tariff:{enabled:true,specialties:['electric'],approvers:[actorId]},
  confirmationTtlSeconds:60,bodyReadTimeoutMs:1000,ingress:{enabled:true,origin,transport:'direct-tls' as const},
  admission:{review:{windowSeconds:60,session:15,actor:30,global:60},confirmation:{windowSeconds:900,session:3,actor:5,global:10},
    decision:{windowSeconds:60,session:5,actor:10,global:20}}};
function providers(){
  return {db:{driver:'pg',async tx(){throw Error('unexpected DB access');}} as unknown as Db,
    auth:{async authenticate(){throw Error('unexpected auth');}}};
}
function request(path:string,extra:string[]=[],method='POST',tls=true){
  const authorization='Bearer '+Buffer.alloc(32,7).toString('base64url');
  return {url:path,method,socket:{encrypted:tls},headers:{authorization},
    rawHeaders:['Host','admin.example.test','Origin',origin,'Content-Type','application/json','Authorization',authorization,...extra]} as unknown as IncomingMessage;
}
test('mount default-off and incomplete release policy do not register routes',()=>{
  for(const c of [{...config,mountEnabled:false},{...config,bodyReadTimeoutMs:0},{...config,enabled:false},{...config,sandbox:true},{...config,ingressAndLogRedactionReady:false}]){
    const r=new Router();assert.equal(mountConsultTariffAdminModule(r,providers(),c).kind,'disabled');
    assert.equal(r.match('POST',TARIFF_ADMIN_REVIEW_PATH),null);
  }
});
test('existing exact or parameterized route blocks entire candidate before registration',()=>{
  for(const path of [TARIFF_ADMIN_DECISION_PATH,'/api/admin/consult/tariff/:action']){
    const r=new Router();r.get(path,['admin'],()=>null);
    assert.equal(mountConsultTariffAdminModule(r,providers(),config).kind,'conflict');
    assert.equal(r.match('POST',TARIFF_ADMIN_REVIEW_PATH),null);
  }
});
test('review-only mounting denies disabled decision paths before parser',()=>{
  const r=new Router(),m=mountConsultTariffAdminModule(r,providers(),config);assert.equal(m.kind,'mounted');
  if(m.kind!=='mounted')throw Error('unexpected mount result');
  assert.ok(r.match('POST',TARIFF_ADMIN_REVIEW_PATH));
  assert.equal(r.match('POST',TARIFF_ADMIN_CONFIRM_PATH),null);
  assert.deepEqual(m.inspect(request(TARIFF_ADMIN_REVIEW_PATH),TARIFF_ADMIN_REVIEW_PATH),{kind:'allow',bodyLimit:2048});
  for(const path of [TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH])
    assert.deepEqual(m.inspect(request(path),path),{kind:'deny'});
  assert.deepEqual(m.inspect(request('/api/orders'),'/api/orders'),{kind:'outside'});
});
test('all enabled endpoints use same strict pre-parser gate and bounded read contract',()=>{
  const r=new Router(),m=mountConsultTariffAdminModule(r,providers(),{...config,decisionEnabled:true});
  if(m.kind!=='mounted')throw Error('unexpected mount result');
  for(const path of [TARIFF_ADMIN_REVIEW_PATH,TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH]){
    assert.ok(r.match('POST',path));
    assert.deepEqual(m.inspect(request(path,['Content-Length','2048']),path),{kind:'allow',bodyLimit:2048});
    for(const req of [request(path,['Content-Length','2049']),request(path,['Content-Length','0']),
      request(path,['Transfer-Encoding','gzip']),request(path,['Content-Length','2','Transfer-Encoding','chunked']),
      request(path,[],'GET'),request(path,[],'POST',false),request(path+'?x=1'),request(path+'/'),
      request('/api/admin/consult/tariff/unused/../'+path.split('/').at(-1))])
      assert.deepEqual(m.inspect(req,path),{kind:'deny'});
  }
});
test('second mount conflicts and unknown paths in reserved namespace cannot fall through',()=>{
  const r=new Router(),m=mountConsultTariffAdminModule(r,providers(),config);
  if(m.kind!=='mounted')throw Error('unexpected mount result');
  assert.equal(mountConsultTariffAdminModule(r,providers(),config).kind,'conflict');
  for(const path of ['/api/admin/consult/tariff','/api/admin/consult/tariff/other'])
    assert.deepEqual(m.inspect(request(path),path),{kind:'deny'});
});

test('prepare consumes approved request once and never consumes outside or denied requests',async()=>{
  const r=new Router(),m=mountConsultTariffAdminModule(r,providers(),config);
  if(m.kind!=='mounted')throw Error('unexpected mount result');
  const path=TARIFF_ADMIN_REVIEW_PATH,headers=request(path,['Content-Length','2']);
  const stream=Readable.from([Buffer.from('{}')],{objectMode:false});
  const req=Object.assign(stream,{url:headers.url,method:headers.method,socket:headers.socket,
    headers:headers.headers,rawHeaders:headers.rawHeaders,complete:true}) as unknown as IncomingMessage;
  assert.deepEqual(await m.prepare(req,path),{kind:'prepared',rawBody:'{}',body:{}});
  assert.deepEqual(await m.prepare(request('/api/orders'),'/api/orders'),{kind:'outside'});
  assert.deepEqual(await m.prepare(request(TARIFF_ADMIN_DECISION_PATH),TARIFF_ADMIN_DECISION_PATH),{kind:'deny'});
});
