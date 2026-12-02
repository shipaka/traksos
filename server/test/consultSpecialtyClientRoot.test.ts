import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import type {AddressInfo} from 'node:net';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {createConsultSpecialtyClientRoot,type ConsultSpecialtyClientConfig} from '../src/http/consultSpecialtyClientRoot.ts';
import {CONSULT_CAPABILITY_PATH,CONSULT_QUOTE_PATH,CONSULT_TERMS_PATH,CONSULT_CONSENT_PATH,CONSULT_RECEIPT_PATH,
  CONSULT_PENDING_READ_PATH,CONSULT_PENDING_RESERVE_PATH} from '../src/http/consultSpecialtyQuoteRoutes.ts';
import {consultPricingDigest} from '../src/services/consultSpecialtyApprovedTariff.ts';

const actor='00000000-0000-4000-8000-000000000001',admin='00000000-0000-4000-8000-000000000002',
  offer='00000000-0000-4000-8000-000000000003',privacy='00000000-0000-4000-8000-000000000004';
const origin='https://consult.example.test',token=Buffer.alloc(32,7).toString('base64url');
const user:AuthUser={id:actor,owner_id:null,roles:['client'],status:'active',phone:'',name:null};
const rule={windowSeconds:60,session:5,actor:10,global:20};
const config:ConsultSpecialtyClientConfig={mountEnabled:true,enabled:true,ttlMs:30000,
  auditPrivilegesReady:true,admissionSchemaReady:true,offerAuthorityReady:true,ingressAndLogRedactionReady:true,
  ingress:{enabled:true,origin,transport:'isolated-proxy',proxyPeer:'127.0.0.1'},bodyReadTimeoutMs:1000,maxConcurrent:2,
  tariff:{enabled:true,specialties:['electric','diag'],approvers:[admin]},
  admission:{issue:rule,pending_reserve:rule,pending_read:rule,consent:rule,receipt:rule}};
const runtime={production:true,sandbox:false};
const purchase=[CONSULT_TERMS_PATH,CONSULT_CONSENT_PATH,CONSULT_RECEIPT_PATH,CONSULT_PENDING_READ_PATH,CONSULT_PENDING_RESERVE_PATH];
function fixture(){
  let authCalls=0,txCalls=0,inserts=0,charges=0,revoked=false,unaccepted=false,unapproved=false,denied=false;
  const snapshot={consult:{specialtyEnabled:true,specialtyPrices:{electric:95000,diag:85000}}};
  const q={async query(sql:string,params:unknown[]=[]){
    if(sql.includes('pg_advisory_xact_lock'))return [];
    if(sql.includes('from users where id=any'))return [{id:actor,roles:['client'],owner_id:null,fleet:null,phone:''}];
    if(sql.includes('from offers')){
      const audience=params[0];return [{id:audience==='client'?offer:privacy,audience,version:'v1',body:'Synthetic accepted legal text',
        effective_at:'2020-01-01T00:00:00Z',published_at:'2020-01-01T00:00:00Z'}];
    }
    throw Error('unexpected query '+sql);
  },async one(sql:string,params:unknown[]=[]){
    if(sql.includes('from sessions'))return revoked?null:{ok:1};
    if(sql.includes('from consents'))return unaccepted?null:{ok:1};
    if(sql.includes('from settings'))return {value:snapshot};
    if(sql.includes("action='settings.update'"))return {id:'10'};
    if(sql.includes("action in ('consult.tariff.approved','consult.tariff.revoked')"))
      return unapproved?null:{id:'11',action:'consult.tariff.approved',actor_id:admin,data:{settingsAuditId:'10',pricingDigest:consultPricingDigest(snapshot)}};
    if(sql.includes('from users where id=$1')&&params[0]===admin)return {id:admin};
    if(sql.includes('clock_timestamp()::text as at'))return {at:new Date().toISOString()};
    if(sql.includes('extract(epoch from clock_timestamp())'))return {ms:String(Date.now())};
    if(sql.startsWith('insert into public.consult_specialty_admission')){charges++;return denied?null:{used:1};}
    if(sql.startsWith('insert into consult_specialty_quotes')){inserts++;return {id:params[0]};}
    throw Error('unexpected one '+sql);
  }} as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){txCalls++;return fn(q);}} as Db;
  const p={db,auth:{async authenticate(t:string){authCalls++;return t===token&&!revoked?user:null;}}};
  return {p,get authCalls(){return authCalls;},get txCalls(){return txCalls;},get inserts(){return inserts;},get charges(){return charges;},
    revoke:()=>{revoked=true;},unaccepted:()=>{unaccepted=true;},unapproved:()=>{unapproved=true;},deny:()=>{denied=true;}};
}
async function withHttp<T>(f:ReturnType<typeof fixture>,c:ConsultSpecialtyClientConfig|undefined,fn:(call:(path:string,body:unknown,opts?:{scheme?:string;method?:string;authorization?:string})=>Promise<{status:number;body:unknown;headers:Record<string,unknown>}>)=>Promise<T>){
  const router=new Router(),root=createConsultSpecialtyClientRoot(router,f.p,runtime,c);
  const server=createServer((req,res)=>{
    const u=new URL(req.url??'/',origin);
    if(root.owns(req,u.pathname))void root.handle(req,res,u,'synthetic');
    else{res.statusCode=204;res.end();}
  });
  await new Promise<void>((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',()=>ok());});
  try{
    const port=(server.address() as AddressInfo).port;
    return await fn((path,body,opts={})=>new Promise((resolve,reject)=>{
      const raw=JSON.stringify(body),req=request({hostname:'127.0.0.1',port,path,method:opts.method??'POST',agent:false,
        headers:{host:'consult.example.test',origin,'content-type':'application/json','content-length':Buffer.byteLength(raw),
          authorization:opts.authorization??'Bearer '+token,'x-forwarded-proto':opts.scheme??'https'}},res=>{
        const chunks:Buffer[]=[];res.on('data',x=>chunks.push(Buffer.from(x)));res.on('error',reject);
        res.on('end',()=>{try{const text=Buffer.concat(chunks).toString('utf8');resolve({status:res.statusCode??0,body:text?JSON.parse(text):null,headers:res.headers});}catch(e){reject(e);}});
      });
      req.on('error',reject);req.setTimeout(3000,()=>req.destroy(Error('synthetic timeout')));req.end(raw);
    }));
  }finally{server.closeAllConnections();await new Promise<void>(ok=>server.close(()=>ok()));}
}
test('default-off root reserves consultation namespace, leaves unrelated routes untouched',async()=>{
  const f=fixture(),r=new Router(),root=createConsultSpecialtyClientRoot(r,f.p,runtime);
  assert.equal(root.enabled,false);assert.equal(r.match('POST',CONSULT_QUOTE_PATH),null);
  await withHttp(f,undefined,async call=>{
    assert.equal((await call(CONSULT_QUOTE_PATH,{})).status,404);
    assert.equal((await call('/api/orders',{})).status,204);
  });
  assert.equal(f.authCalls,0);assert.equal(f.txCalls,0);
});
test('invalid release configuration and conflicting route abort startup',()=>{
  const f=fixture();
  for(const c of [{...config,auditPrivilegesReady:false},{...config,maxConcurrent:0},{...config,bodyReadTimeoutMs:0},{...config,ingressAndLogRedactionReady:false}])
    assert.throws(()=>createConsultSpecialtyClientRoot(new Router(),f.p,runtime,c),/startup refused/);
  assert.throws(()=>createConsultSpecialtyClientRoot(new Router(),f.p,{production:true,sandbox:true},config),/startup refused/);
  const r=new Router();r.post(CONSULT_CONSENT_PATH,true,()=>null);
  assert.throws(()=>createConsultSpecialtyClientRoot(r,f.p,runtime,config),/startup refused/);
});
test('actual HTTP preview traverses canonical admission, live scope, approved tariff, accepted offers and quote storage',async()=>{
  const f=fixture();
  await withHttp(f,config,async call=>{
    const cap=await call(CONSULT_CAPABILITY_PATH,{vehicleId:null});
    assert.equal(cap.status,200);assert.equal(cap.headers['cache-control'],'no-store');
    assert.deepEqual(cap.body,{kind:'preview',vehicleId:null,specialties:['diag','electric'],clientOfferId:offer,privacyOfferId:privacy});
    assert.equal(f.inserts,0);
    const quote=await call(CONSULT_QUOTE_PATH,{vehicleId:null,specialty:'electric'});
    assert.equal(quote.status,200);const v=quote.body as Record<string,unknown>;
    assert.equal(v.kind,'quote');assert.equal(v.total,95000);assert.equal(v.tariffRevision,'consult-audit:11');
    assert.equal(Object.hasOwn(v,'actorId'),false);assert.equal(f.inserts,1);assert.equal(f.charges,6);
  });
});
test('every purchase route and malformed transport are rejected before auth or DB',async()=>{
  const f=fixture();
  await withHttp(f,config,async call=>{
    for(const path of [...purchase,CONSULT_QUOTE_PATH+'?secret=x',CONSULT_QUOTE_PATH+'/'])
      assert.equal((await call(path,{})).status,400);
    assert.equal((await call(CONSULT_QUOTE_PATH,{}, {scheme:'http'})).status,400);
    assert.equal((await call(CONSULT_QUOTE_PATH,{}, {method:'OPTIONS'})).status,400);
  });
  assert.equal(f.authCalls,0);assert.equal(f.txCalls,0);
});
test('unapproved tariff, revoked session, absent consent and exhausted budget cannot produce a quote',async()=>{
  for(const action of ['unapproved','unaccepted','deny','revoke'] as const){
    const f=fixture();f[action]();
    await withHttp(f,config,async call=>{
      const v=await call(CONSULT_QUOTE_PATH,{vehicleId:null,specialty:'electric'});
      assert.deepEqual(v.body,{kind:'unavailable'});
    });
    assert.equal(f.inserts,0);
  }
});
test('unknown specialty or client-supplied amount never writes order or quote',async()=>{
  const f=fixture();
  await withHttp(f,config,async call=>{
    assert.deepEqual((await call(CONSULT_QUOTE_PATH,{vehicleId:null,specialty:'not-approved'})).body,{kind:'unavailable'});
    assert.deepEqual((await call(CONSULT_QUOTE_PATH,{vehicleId:null,specialty:'electric',total:1})).body,{kind:'unavailable'});
  });
  assert.equal(f.inserts,0);
});
