import {test} from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type {AddressInfo} from "node:net";
import {readFile} from "node:fs/promises";
import {createHash,randomBytes} from "node:crypto";

// Explicit opt-in; NEVER use the normal shared test DB or an existing DB.
// No DROP/TRUNCATE/reset. The operator creates a fresh empty dedicated DB.
const target=process.env.LTV_STAFF_HTTP_TEST_DATABASE_URL;
const dbName="traksos_ltv_staff_http_test";
test("isolated real PG HTTP: employee assignment, independent grant, release and revoke",{skip:!target,timeout:120000},async()=>{
 assert.ok(target);
 const u=new URL(target);
 assert.ok(["postgres:","postgresql:"].includes(u.protocol));
 assert.ok(["127.0.0.1","localhost","[::1]"].includes(u.hostname));
 assert.equal(u.pathname,"/"+dbName);assert.equal(u.search,"");assert.equal(u.hash,"");
 assert.notEqual(process.env.NODE_ENV,"production");
 assert.notEqual(process.env.SANDBOX_INSTANCE,"true");
 process.env.ADMIN_PHONES="+79990000001";
 const {createDb}=await import("../src/db/index.ts");
 const {migrate}=await import("../src/db/migrate.ts");
 const {createApp}=await import("../src/app.ts");
 const {LogSms}=await import("../src/providers/sms.ts");
 const {LogPush}=await import("../src/providers/push.ts");
 const {MockProvider}=await import("../src/payments/provider.ts");
 const {prepareLtvRelease}=await import("../src/services/ltvReleasePreparation.ts");
 const {ltvPilotScope,ltvPilotRelease}=await import("../src/services/ltvStaffPilotReadiness.ts");
 const db=await createDb(target);
 const runId=randomBytes(16).toString("hex");
 const scopeId=ltvPilotScope(runId),releaseId=ltvPilotRelease(runId);
 const servers:http.Server[]=[];
 let markerCreated=false;
 try{
  assert.equal(db.driver,"pg");
  const check=await db.one<{db:string;primary:boolean;empty:boolean}>(`select current_database() as db,not pg_is_in_recovery() as primary,
   not exists(select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relkind in ('r','p','v','m','S'))
   and not exists(select 1 from pg_catalog.pg_namespace where nspname='ltv_security') as empty`);
  assert.deepEqual(check,{db:dbName,primary:true,empty:true},"use a new empty local database");
  await migrate(db);
  for(const name of ["ltv_financial_grant_candidate.sql","ltv_published_release_candidate.sql",
     "ltv_staff_grant_binding_candidate.sql","ltv_staff_pilot_candidate.sql"]){
   const sql=await readFile(new URL("../../docs/sql/"+name,import.meta.url),"utf8");await db.exec(sql);
  }
  await db.query("insert into ltv_security.staff_pilot_run(run_id,expires_at,enabled) values($1,clock_timestamp()+interval '20 minutes',true)",[runId]);
  markerCreated=true;
  const deps={db,sms:new LogSms(),push:new LogPush(),payments:new MockProvider("http://test"),platformStaffPilotEnabled:true};
  const serve=async(app:ReturnType<typeof createApp>)=>{
   const server=http.createServer((req,res)=>void app.handle(req,res));servers.push(server);
   await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
   return "http://127.0.0.1:"+(server.address() as AddressInfo).port;
  };
  const base=await serve(createApp({...deps,ltvStaffPilot:{runId}}));
  const offBase=await serve(createApp(deps));
  type Person={id:string;token:string};
  const api=async(method:string,path:string,person?:Person,body?:unknown,raw?:string,host=base)=>{
   const response=await fetch(host+path,{method,headers:{"content-type":"application/json",
    ...(person?{authorization:"Bearer "+person.token}:{})},body:raw??(body===undefined?undefined:JSON.stringify(body))});
   return {status:response.status,body:await response.json(),cache:response.headers.get("cache-control")};
  };
  const ok=async(p:ReturnType<typeof api>)=>{const r=await p;assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
  const login=async(phone:string):Promise<Person>=>{
   const code=await ok(api("POST","/api/auth/code",undefined,{phone}));
   const v=await ok(api("POST","/api/auth/verify",undefined,{phone,code:code.devCode}));
   return {id:v.user.id,token:v.token};
  };
  const owner=await login("+79990000001"),analyst=await login("+79996665011"),
   outsider=await login("+79996665012"),accountant=await login("+79996665013");
  const root="/api/platform-staff/cabinet";
  const invite=async(person:Person,phone:string,role:string)=>{
   const a=await ok(api("POST",root+"/invite",owner,{phone,role}));
   await ok(api("POST",root+"/"+a.id+"/accept",person,{}));return a.id as string;
  };
  const first=await invite(analyst,"+79996665011","analyst");
  const acct=await invite(accountant,"+79996665013","accountant");
  const path=(id:string)=>root+"/"+id+"/observed-ltv";
  const cap=(id:string)=>path(id)+"/capability";
  assert.equal((await api("GET",cap(first),analyst,undefined,undefined,offBase)).status,404);
  assert.equal((await ok(api("GET","/api/me",analyst))).ltvStaffPilotEnabled,true);
  assert.equal((await api("GET",cap(first),analyst)).status,403,"employment alone is not financial permission");
  const grant=async(person:Person,assignment:string,revision:number)=>{
   const bearerHash=createHash("sha256").update(person.token).digest("hex");
   const sessionId=createHash("sha256").update("ltv-session-v1:"+bearerHash).digest("hex");
   return db.one<{revision:string}>(`select ltv_security.append_staff_financial_grant($1,$2,$3,$4,$5,
    clock_timestamp()+interval '10 minutes',$6)::text as revision`,
     [person.id,revision,assignment,sessionId,scopeId,"fixture-grant:"+assignment+":"+revision]);
  };
  assert.equal((await grant(analyst,first,0))?.revision,"1");
  assert.equal((await api("GET",cap(acct),accountant)).status,403);
  assert.equal((await api("GET",cap(first),outsider)).status,403);
  assert.equal((await api("GET",cap(first),owner)).status,403);
  assert.deepEqual(await ok(api("GET",cap(first),analyst)),{status:"unavailable"});
  // Synthetic immutable publication, never derived from actual money or
  // used as evidence of real-world source/disclosure approval.
  const day=(offset:number)=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10);
  const scope={scopeId,releaseId,currency:"RUB",methodologyRevision:"v1",cohortStart:day(-90),
   cohortEnd:day(-60),observedThrough:day(-2)};
  const members=Array.from({length:10},(_,i)=>({id:"synthetic:"+i,acquiredOn:day(-89)}));
  const revenue=members.map(m=>({id:"fee:"+m.id,customerId:m.id,currency:"RUB",kind:"platform_fee" as const,recognizedOn:day(-70),minor:"101"}));
  const d=(sourceId:string)=>({sourceId,revision:"fixture-r1",coverage:"complete" as const});
  const prepared=prepareLtvRelease({scope,members,revenue,costs:[],descriptors:{membership:d("fixture-members"),revenue:d("fixture-fees"),costs:d("fixture-costs")},
    minimumCustomers:5,disclosurePolicyRevision:"fixture-only",validUntilMs:Date.now()+600000},Date.now());
  assert.equal(prepared.status,"review_required");assert.ok(prepared.proposedPlan);
  const plan=prepared.proposedPlan,p=prepared.payload;
  await db.query("insert into ltv_security.ltv_frozen_payloads(release_id,scope_id,members,revenue,costs) values($1,$2,$3::jsonb,$4::jsonb,$5::jsonb)",
    [releaseId,scopeId,JSON.stringify(p.members),JSON.stringify(p.revenue),JSON.stringify(p.costs)]);
  await db.query(`insert into ltv_security.ltv_source_approvals(release_id,scope_id,cohort_start,cohort_end,observed_through,currency,methodology_revision,manifest,manifest_digest,source_review_ref)
    values($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,'fixture-source-only')`,
    [releaseId,scopeId,scope.cohortStart,scope.cohortEnd,scope.observedThrough,scope.currency,scope.methodologyRevision,JSON.stringify(prepared.manifest),prepared.manifestDigest]);
  await db.query(`insert into ltv_security.ltv_disclosure_approvals(release_id,scope_id,manifest_digest,minimum_customers,policy_revision,approved_output_digest,valid_until_ms,disclosure_review_ref)
    values($1,$2,$3,$4,$5,$6,$7,'fixture-disclosure-only')`,
    [releaseId,scopeId,prepared.manifestDigest,plan.minimumCustomers,plan.disclosurePolicyRevision,plan.approvedOutputDigest,plan.validUntilMs]);
  await db.query("select ltv_security.select_ltv_release($1,0,$2,'fixture-selection-only')",[scopeId,releaseId]);
  const discovered=await ok(api("GET",cap(first),analyst));assert.equal(discovered.status,"available");
  assert.equal(discovered.netRevenueMinor,undefined);
  const binding={scopeKey:discovered.scopeKey,generation:discovered.generation};
  const report=await api("POST",path(first),analyst,binding);
  assert.equal(report.status,200,JSON.stringify(report.body));assert.equal(report.cache,"no-store");
  assert.equal(report.body.netRevenueMinor,"1010");assert.equal(report.body.customers,10);
  assert.equal(JSON.stringify(report.body).includes("synthetic:0"),false);
  assert.equal((await api("GET","/api/admin/audit",analyst)).status,403);
  assert.equal((await api("GET",cap(first)+"?scope=other",analyst)).status,400);
  const raw=JSON.stringify(binding).replace("{",'{"scopeKey":"'+binding.scopeKey+'",');
  const before=await db.one("select global_used from ltv_security.staff_pilot_run where run_id=$1",[runId]);
  assert.equal((await api("POST",path(first),analyst,undefined,raw)).status,400);
  assert.deepEqual(await db.one("select global_used from ltv_security.staff_pilot_run where run_id=$1",[runId]),before);
  await ok(api("POST",root+"/"+first+"/end",owner,{}));
  assert.equal((await api("POST",path(first),analyst,binding)).status,403);
  const second=await invite(analyst,"+79996665011","analyst");
  assert.notEqual(second,first);assert.equal((await api("GET",cap(second),analyst)).status,403);
  assert.equal((await grant(analyst,second,1))?.revision,"2");
  assert.deepEqual(await ok(api("POST",path(second),analyst,binding)),{status:"unavailable"});
  const next=await ok(api("GET",cap(second),analyst));assert.notEqual(next.generation,binding.generation);
  await db.query("select ltv_security.append_financial_grant_event($1,2,'revoke',null,null,null,'fixture-revoke')",[analyst.id]);
  assert.equal((await api("GET",cap(second),analyst)).status,403);
  assert.deepEqual(await db.one("select roles,owner_id from users where id=$1",[analyst.id]),{roles:["client"],owner_id:null});
  await db.query("update ltv_security.staff_pilot_run set enabled=false where run_id=$1",[runId]);
  assert.equal((await ok(api("GET","/api/me",analyst))).ltvStaffPilotEnabled,undefined);
 }finally{
  if(markerCreated)await db.query("update ltv_security.staff_pilot_run set enabled=false where run_id=$1",[runId]).catch(()=>{});
  for(const s of servers){s.closeAllConnections();await new Promise<void>(resolve=>s.close(()=>resolve()));}
  await db.close();
 }
});
