import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable,PassThrough} from 'node:stream';
import {EventEmitter} from 'node:events';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {Db} from '../src/db/index.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {createConsultTariffAdminRoot,type ConsultTariffAdminRootConfig} from '../src/http/consultTariffAdminRoot.ts';
import {TARIFF_ADMIN_REVIEW_PATH,TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH} from '../src/http/consultTariffAdminRoutes.ts';

const actor='00000000-0000-4000-8000-000000000001',origin='https://admin.example.test';
const admin:AuthUser={id:actor,phone:'+70000000000',name:null,roles:['admin'],status:'active',owner_id:null};
const runtime={production:true,sandbox:false};
const config:ConsultTariffAdminRootConfig={enabled:true,mountEnabled:true,auditAndGrantPrivilegesReady:true,
  ingressAndLogRedactionReady:true,persistentAdmissionReady:true,bodyReadTimeoutMs:1000,maxConcurrent:1,
  tariff:{enabled:true,specialties:['electric'],approvers:[actor]},confirmationTtlSeconds:60,
  ingress:{enabled:true,origin,transport:'direct-tls'},
  admission:{review:{windowSeconds:60,session:15,actor:30,global:60},confirmation:{windowSeconds:900,session:3,actor:5,global:10},
    decision:{windowSeconds:60,session:5,actor:10,global:20}}};
function providers(fn:()=>Promise<AuthUser|null>=async()=>null){
  let authCalls=0,dbCalls=0;
  return {db:{driver:'pg',async tx(){dbCalls++;throw Error('private database details');}} as unknown as Db,
    auth:{async authenticate(){authCalls++;return fn();}},get authCalls(){return authCalls;},get dbCalls(){return dbCalls;}};
}
function request(path=TARIFF_ADMIN_REVIEW_PATH,opts:{body?:string;tls?:boolean;method?:string;origin?:string;complete?:boolean;stream?:Readable}={}){
  const rawBody=opts.body??'{}',authorization='Bearer '+Buffer.alloc(32,7).toString('base64url');
  const stream=opts.stream??Readable.from([Buffer.from(rawBody)],{objectMode:false});
  return Object.assign(stream,{url:path,method:opts.method??'POST',socket:{encrypted:opts.tls??true,destroyed:false,remoteAddress:'192.0.2.1'},
    headers:{authorization},complete:opts.complete??true,aborted:false,
    rawHeaders:['Host','admin.example.test','Origin',opts.origin??origin,'Content-Type','application/json','Authorization',authorization,
      'Content-Length',String(Buffer.byteLength(rawBody))]}) as unknown as IncomingMessage;
}
function response(){
  let status=0,headers:Record<string,string>={},body:unknown,destroyed=false,writableEnded=false;
  const e=new EventEmitter();
  const res=Object.assign(e,{shouldKeepAlive:true,get destroyed(){return destroyed;},get writableEnded(){return writableEnded;},
    headersSent:false,writeHead(s:number,h:Record<string,string>){status=s;headers=h;return this;},
    end(raw:string){body=JSON.parse(raw);writableEnded=true;e.emit('finish');return this;},
    destroy(){destroyed=true;return this;}}) as unknown as ServerResponse;
  return {res,get status(){return status;},get headers(){return headers;},get body(){return body;}};
}
const url=(path:string)=>new URL(path,'https://admin.example.test');
test('default disabled root reserves namespace without registering routes or parsing inputs',async()=>{
  const r=new Router(),p=providers(),root=createConsultTariffAdminRoot(r,p,runtime);
  const req=request(),out=response();
  assert.equal(root.owns(req,TARIFF_ADMIN_REVIEW_PATH),true);
  assert.equal(root.owns(request('/api/orders'),'/api/orders'),false);
  assert.equal(root.owns(request('/api/admin/consult/tariff/../../other'),'/api/admin/other'),true);
  await root.handle(req,out.res,url(TARIFF_ADMIN_REVIEW_PATH),'request');
  assert.equal(out.status,404);assert.deepEqual(out.body,{kind:'unavailable'});
  assert.equal(out.headers.connection,'close');assert.equal(p.authCalls,0);assert.equal(r.match('POST',TARIFF_ADMIN_REVIEW_PATH),null);
});
test('explicit invalid runtime, concurrency, or route collision aborts startup',()=>{
  const p=providers();
  for(const [rt,c] of [[{production:false,sandbox:false},config],[{production:true,sandbox:true},config],[runtime,{...config,maxConcurrent:0}]] as const)
    assert.throws(()=>createConsultTariffAdminRoot(new Router(),p,rt,c),/startup refused/);
  const r=new Router();r.post(TARIFF_ADMIN_CONFIRM_PATH,['admin'],()=>null);
  assert.throws(()=>createConsultTariffAdminRoot(r,p,runtime,config),/startup refused/);
});
test('all disabled or malformed requests terminate before authorization, with no-store generic response',async()=>{
  const p=providers(),root=createConsultTariffAdminRoot(new Router(),p,runtime,config);
  for(const req of [request(TARIFF_ADMIN_CONFIRM_PATH),request(TARIFF_ADMIN_DECISION_PATH),
    request(TARIFF_ADMIN_REVIEW_PATH,{tls:false}),request(TARIFF_ADMIN_REVIEW_PATH,{method:'OPTIONS'}),
    request(TARIFF_ADMIN_REVIEW_PATH,{origin:'https://other.example.test'}),
    request(TARIFF_ADMIN_REVIEW_PATH,{body:'{"password":'}),request(TARIFF_ADMIN_REVIEW_PATH+'?secret=x')]){
    const out=response();await root.handle(req,out.res,url(req.url!),'request');
    assert.equal(out.status,400);assert.deepEqual(out.body,{kind:'unavailable'});assert.equal(out.headers['cache-control'],'no-store');
    assert.equal(out.headers['access-control-allow-origin'],undefined);
  }
  assert.equal(p.authCalls,0);assert.equal(p.dbCalls,0);
});
test('canonical authentication rejects absent and mixed-role identities without service reads',async()=>{
  for(const [identity,status] of [[null,401],[{...admin,roles:['admin','client']},403],[{...admin,owner_id:actor},403]] as const){
    const p=providers(async()=>identity),root=createConsultTariffAdminRoot(new Router(),p,runtime,config),out=response();
    await root.handle(request(),out.res,url(TARIFF_ADMIN_REVIEW_PATH),'request');
    assert.equal(out.status,status);assert.deepEqual(out.body,{kind:'unavailable'});assert.equal(p.authCalls,1);assert.equal(p.dbCalls,0);
  }
});
test('actual matched review handler rechecks authorization, admission and fails closed on DB error',async()=>{
  const p=providers(async()=>admin),root=createConsultTariffAdminRoot(new Router(),p,runtime,config),out=response();
  await root.handle(request(),out.res,url(TARIFF_ADMIN_REVIEW_PATH),'request');
  assert.equal(out.status,200);assert.deepEqual(out.body,{kind:'unavailable'});
  assert.equal(p.authCalls,2);assert.equal(p.dbCalls,1);
});
test('one local slot spans auth and handler; saturation cannot authenticate and slot is released on return',async()=>{
  let finish!:(u:AuthUser|null)=>void,entered!:()=>void;
  const started=new Promise<void>(r=>{entered=r;});
  let first=true;
  const p=providers(async()=>{if(!first)return null;first=false;entered();return new Promise<AuthUser|null>(r=>{finish=r;});});
  const root=createConsultTariffAdminRoot(new Router(),p,runtime,config);
  const a=response(),pending=root.handle(request(),a.res,url(TARIFF_ADMIN_REVIEW_PATH),'a');
  await started;
  const b=response();await root.handle(request(),b.res,url(TARIFF_ADMIN_REVIEW_PATH),'b');
  assert.equal(b.status,429);assert.equal(b.headers.connection,'close');assert.equal(p.authCalls,1);
  finish(null);await pending;assert.equal(a.status,401);
  const c=response();await root.handle(request(),c.res,url(TARIFF_ADMIN_REVIEW_PATH),'c');
  assert.equal(c.status,401);assert.equal(p.authCalls,2);
});
test('generic authentication exception is never returned as diagnostic details',async()=>{
  const p=providers(async()=>{throw Error('private authentication details');});
  const root=createConsultTariffAdminRoot(new Router(),p,runtime,config),out=response();
  await root.handle(request(),out.res,url(TARIFF_ADMIN_REVIEW_PATH),'request');
  assert.equal(out.status,503);assert.deepEqual(out.body,{kind:'unavailable'});
});
test('socket closed before dispatch cannot start service; no response attempted',async()=>{
  const p=providers(),root=createConsultTariffAdminRoot(new Router(),p,runtime,config),out=response(),req=request();
  req.socket.destroyed=true;
  await root.handle(req,out.res,url(TARIFF_ADMIN_REVIEW_PATH),'request');
  assert.equal(p.authCalls,0);assert.equal(out.status,0);
});
