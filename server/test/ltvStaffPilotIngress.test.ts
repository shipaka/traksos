import {test} from "node:test";
import assert from "node:assert/strict";
import type {IncomingMessage} from "node:http";
import {checkLtvStaffPilotIngress,checkLtvStaffPilotBody,isLtvStaffPilotPath} from "../src/http/ltvStaffPilotIngress.ts";
const path="/api/platform-staff/cabinet/00000000-0000-0000-0000-000000000001/observed-ltv";
const body={scopeKey:"a".repeat(64),generation:"b".repeat(64)};
function req(method="POST",url=path,headers:Record<string,string>={},peer="127.0.0.1"){
 const h={authorization:"Bearer token","content-type":"application/json","content-length":String(JSON.stringify(body).length),...headers};
 return {method,url,headers:h,rawHeaders:Object.entries(h).flat(),socket:{remoteAddress:peer}} as unknown as IncomingMessage;
}
const run=(r:IncomingMessage)=>checkLtvStaffPilotIngress(r,new URL(r.url!,"http://local"));
test("canonical pilot requests only",()=>{
 assert.ok(isLtvStaffPilotPath(path));assert.ok(isLtvStaffPilotPath(path+"/capability"));
 assert.equal(isLtvStaffPilotPath("/api/admin/analytics/observed-ltv"),false);
 run(req());run(req("GET",path+"/capability",{"content-length":"0"}));
 for(const url of [path+"/",path+"?scope=other",path.replace("00000000","%300000000"),path+"?"])
   assert.throws(()=>run(req("POST",url)),/ltv_path/);
});
test("no nonlocal traffic, missing credential or GET body",()=>{
 assert.throws(()=>run(req("POST",path,{},"192.168.1.1")),/Нет доступа/);
 assert.throws(()=>run(req("POST",path,{authorization:""})),/Нет доступа/);
 assert.throws(()=>run(req("GET",path+"/capability")),/ltv_body/);
});
test("strict framing, media type, body limit and duplicated headers",()=>{
 for(const h of [{"transfer-encoding":"chunked"},{"content-encoding":"gzip"},{"content-length":"00"},
  {"content-length":"0"},{"content-type":"text/plain"},{"content-length":"1025"}])
   assert.throws(()=>run(req("POST",path,h)));
 const r=req();r.rawHeaders.push("Authorization","Bearer duplicate");
 assert.throws(()=>run(r),/ltv_headers/);
});
test("raw grammar accepts both orders and legal ASCII whitespace",()=>{
 checkLtvStaffPilotBody(JSON.stringify(body));
 checkLtvStaffPilotBody(JSON.stringify({generation:body.generation,scopeKey:body.scopeKey},null,2));
});
test("raw grammar denies duplicates including escapes and unexpected values",()=>{
 const a=JSON.stringify(body);
 for(const raw of [a.replace("{",'{"scopeKey":"'+body.scopeKey+'",'),
   a.replace("scopeKey","\\u0073copeKey"),a.replace("generation","extra"),
   a+"{}",a.replace(body.scopeKey,"ABC"),JSON.stringify({...body,scope:"another"}),a+" ".repeat(1024)])
  assert.throws(()=>checkLtvStaffPilotBody(raw));
});
