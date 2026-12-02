import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Ctx} from '../src/http/router.ts';
import {createConsultTariffAdminIngress} from '../src/http/consultTariffAdminIngress.ts';
import {TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH,TARIFF_ADMIN_REVIEW_PATH} from '../src/http/consultTariffAdminRoutes.ts';
const origin='https://admin.example.test',host='admin.example.test',authorization='Bearer '+'a'.repeat(43);
const policy={enabled:true,origin,transport:'direct-tls'} as const;
function ctx(o:{path?:string;method?:string;tls?:boolean;peer?:string;extra?:string[];origin?:string;host?:string;type?:string;body?:string}={}):Ctx{
  return {query:new URLSearchParams(),rawBody:o.body??'{}',req:{
    url:o.path??TARIFF_ADMIN_CONFIRM_PATH,method:o.method??'POST',
    socket:{encrypted:o.tls??true,remoteAddress:o.peer??'192.0.2.1'},
    headers:{authorization},
    rawHeaders:['Host',o.host??host,'Origin',o.origin??origin,'Content-Type',o.type??'application/json','Authorization',authorization,...(o.extra??[])]
  }} as unknown as Ctx;
}
test('requires explicit canonical HTTPS origin and transport configuration',()=>{
  assert.equal(createConsultTariffAdminIngress({...policy,enabled:false}),null);
  for(const bad of ['http://admin.example.test',origin+'/',origin+'/path',origin+'?x=1','https://user@admin.example.test'])
    assert.equal(createConsultTariffAdminIngress({...policy,origin:bad}),null);
  assert.equal(createConsultTariffAdminIngress({...policy,proxyPeer:'127.0.0.1'}),null);
  assert.equal(createConsultTariffAdminIngress({...policy,transport:'isolated-proxy',proxyPeer:'127.0.0.0/8'}),null);
});
test('direct TLS exact same-origin JSON POST, only the fixed admin paths',()=>{
  const gate=createConsultTariffAdminIngress(policy)!;
  for(const path of [TARIFF_ADMIN_CONFIRM_PATH,TARIFF_ADMIN_DECISION_PATH,TARIFF_ADMIN_REVIEW_PATH])assert.equal(gate(ctx({path})),true);
  assert.equal(gate(ctx({path:TARIFF_ADMIN_CONFIRM_PATH+'?x=1'})),false);
  assert.equal(gate(ctx({method:'GET'})),false);
  assert.equal(gate(ctx({body:'x'.repeat(2049)})),false);
  assert.equal(gate(ctx({type:'text/plain'})),false);
});
test('origin and host are exact, no wildcard or cross-site request',()=>{
  const gate=createConsultTariffAdminIngress(policy)!;
  assert.equal(gate(ctx({origin:'null'})),false);
  assert.equal(gate(ctx({origin:origin+'.evil.test'})),false);
  assert.equal(gate(ctx({host:'evil.test'})),false);
  assert.equal(gate(ctx({extra:['Sec-Fetch-Site','cross-site']})),false);
  assert.equal(gate(ctx({extra:['Sec-Fetch-Site','same-origin']})),true);
});
test('reject ambiguous headers, cookie authentication and alternate body encoding',()=>{
  const gate=createConsultTariffAdminIngress(policy)!;
  for(const extra of [['oRiGiN',origin],['Authorization',authorization],['HOST',host],['Cookie','session=x'],
    ['Content-Encoding','gzip'],['Content-Length','2','Transfer-Encoding','chunked'],['Content-Type','application/json']])
    assert.equal(gate(ctx({extra})),false);
});
test('direct TLS cannot be forged via forwarding metadata',()=>{
  const gate=createConsultTariffAdminIngress(policy)!;
  assert.equal(gate(ctx({tls:false,extra:['X-Forwarded-Proto','https']})),false);
  assert.equal(gate(ctx({extra:['X-Forwarded-Proto','https']})),false);
  assert.equal(gate(ctx({extra:['Forwarded','proto=https']})),false);
});
test('proxy mode pins exact socket peer and singleton overwritten HTTPS scheme',()=>{
  const mutable={enabled:true,origin,transport:'isolated-proxy' as const,proxyPeer:'127.0.0.1'};
  const gate=createConsultTariffAdminIngress(mutable)!;
  const good={tls:false,peer:'127.0.0.1',extra:['X-Forwarded-Proto','https']};
  assert.equal(gate(ctx(good)),true);
  mutable.proxyPeer='192.0.2.1';
  assert.equal(gate(ctx({...good,peer:'192.0.2.1'})),false);
  assert.equal(gate(ctx({...good,extra:[]})),false);
  assert.equal(gate(ctx({...good,extra:['X-Forwarded-Proto','https, http']})),false);
  assert.equal(gate(ctx({...good,extra:['X-Forwarded-Proto','https','x-forwarded-proto','https']})),false);
  assert.equal(gate(ctx({...good,extra:[...good.extra,'X-Forwarded-Host',host]})),false);
});
