import {test} from 'node:test';
import assert from 'node:assert/strict';
import {platformStaffRoute,checkPlatformStaffIngress,checkPlatformStaffBody,PLATFORM_STAFF_BODY_LIMIT} from '../src/http/platformStaffIngress.ts';
import type {IncomingMessage} from 'node:http';
const root='/api/platform-staff/cabinet';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
type Req=Pick<IncomingMessage,'method'|'url'|'headers'|'rawHeaders'>;
function request(path:string,method='POST',headers:Req['headers']={'content-length':'2','content-type':'application/json'}):Req{
  return {method,url:path,headers,rawHeaders:Object.entries(headers).flatMap(([k,v])=>[k,String(v)])};
}
function check(req:Req){
  const u=new URL(req.url!,'http://fixture');
  const route=platformStaffRoute(u.pathname);
  assert.ok(route);
  checkPlatformStaffIngress(req,u,route);
}
test('staff ingress classifies owned route shapes only, including malformed dynamic parameters',()=>{
  assert.equal(platformStaffRoute(root),'read');
  assert.equal(platformStaffRoute(root+'/manage'),'directory');
  assert.equal(platformStaffRoute(root+'/manage/summary'),'read');
  assert.equal(platformStaffRoute(root+'/invite/'),'invite');
  assert.equal(platformStaffRoute(root+'/'+id+'/accept'),'accept');
  assert.equal(platformStaffRoute(root+'/%61'+id.slice(1)+'/end'),'end');
  assert.equal(platformStaffRoute(root+'/'+id+'/report/unknown'),'read');
  assert.equal(platformStaffRoute(root+'/'+id+'/report/accountant/ledger'),'read');
  assert.equal(platformStaffRoute(root+'/'+id+'/report/accountant/ledger-daily/7d'),'read');
  assert.equal(platformStaffRoute(root+'/'+id+'/report/accountant/ledger-daily/invalid'),'read');
  assert.equal(platformStaffRoute(root+'/'+id+'/report/analyst/ledger-daily/7d'),null);
  assert.equal(platformStaffRoute(root+'/'+id+'/report/analyst/ledger'),null);
  assert.equal(platformStaffRoute(root+'/manage/'+id+'/history'),'read');
  assert.equal(platformStaffRoute(root+'/'+id+'/observed-ltv'),null);
  assert.equal(platformStaffRoute(root+'/'+id+'/observed-ltv/capability'),null);
  assert.equal(platformStaffRoute('/api/fleet/staff'),null);
});
test('staff ingress permits canonical requests and directory queries only',()=>{
  check(request(root,'GET',{}));
  check(request(root+'/manage?state=active&limit=1','GET',{}));
  check(request(root+'/invite'));
  check(request(root+'/'+id+'/accept','POST',{'content-length':'2','content-type':'application/json; charset=utf-8'}));
  for(const req of [request(root+'?role=accountant','GET',{}),request(root+'/invite/'),
    request(root+'/%61'+id.slice(1)+'/accept'),request(root+'/'+id+'/report/unknown','GET',{}),
    request('http://fixture'+root+'/invite'),request(root+'/manage?x='+ 'x'.repeat(2048),'GET',{}),
    request(root+'/invite','GET',{})])assert.throws(()=>check(req),{status:400});
});
test('staff ingress rejects duplicate sensitive headers and unsupported framing',()=>{
  for(const key of ['authorization','content-length','content-type','transfer-encoding','content-encoding']){
    const req=request(root+'/invite');
    req.rawHeaders.push(key,'x',key.toUpperCase(),'x');
    assert.throws(()=>check(req),{status:400});
  }
  for(const headers of [{'transfer-encoding':'chunked'},{'content-encoding':'gzip'},
    {'content-length':'0'},{'content-length':'02'},{'content-length':'-1'},{'content-length':'2','content-type':'text/plain'}])
    assert.throws(()=>check(request(root+'/invite','POST',headers)),{status:400});
  assert.throws(()=>check(request(root,'GET',{'content-length':'1'})),{status:400});
  assert.throws(()=>check(request(root+'/invite','POST',{'content-length':String(PLATFORM_STAFF_BODY_LIMIT+1),'content-type':'application/json'})),{status:413});
});
test('raw staff invite grammar rejects duplicate decoded keys and unexpected JSON',()=>{
  for(const raw of ['{"phone":"+79996664801","role":"accountant"}',
    '{ "role" : "analyst", "phone" : "+7 (999) 666-48-01" }'])
    checkPlatformStaffBody('invite',raw);
  for(const raw of ['{"phone":"+79996664801","role":"accountant","role":"analyst"}',
    '{"phone":"+79996664801","\\u0072ole":"accountant"}',
    '{"phone":"+79996664801","phone":"+79996664802","role":"accountant"}',
    '{"phone":"+79996664801","role":"admin"}','{"phone":"+79996664801","role":"analyst","extra":true}',
    'null','[]','{}','{"phone":123,"role":"analyst"}','{"phone":"+79996664801","role":"analyst"}{}'])
    assert.throws(()=>checkPlatformStaffBody('invite',raw),{status:400});
});
test('accept and end require exactly an empty JSON object and bounded body',()=>{
  for(const kind of ['accept','end'] as const){
    checkPlatformStaffBody(kind,' { \n } ');
    for(const raw of ['', 'null','[]','{"x":true}','{}{}'])assert.throws(()=>checkPlatformStaffBody(kind,raw),{status:400});
    assert.throws(()=>checkPlatformStaffBody(kind,' '.repeat(PLATFORM_STAFF_BODY_LIMIT+1)),{status:413});
  }
  checkPlatformStaffBody('read','');
  assert.throws(()=>checkPlatformStaffBody('read','{}'),{status:400});
});
