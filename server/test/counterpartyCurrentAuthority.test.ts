import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createCounterpartyCurrentAuthority, counterpartyKeyFingerprint, MAX_COUNTERPARTY_AUTHORITY_BYTES,
  type CounterpartyCurrentCandidate, type CounterpartyAuthorityChallenge } from '../src/services/counterpartyCurrentAuthority.ts';

const auth=generateKeyPairSync('ed25519'), source=generateKeyPairSync('ed25519');
const at='2026-12-01T10:00:00.000Z', expires='2026-12-01T10:00:05.000Z';
const candidate:CounterpartyCurrentCandidate={sourceId:'registry',scopeId:'scope',counterpartyId:'invoice',
  buyerInn:'0123456789',revision:4,generatedAt:'2026-12-01T09:59:30.000Z',digest:'a'.repeat(64),
  keyId:'source-1',keyFingerprint:counterpartyKeyFingerprint(source.publicKey)};
const signal=()=>new AbortController().signal;
function response(c:CounterpartyAuthorityChallenge, patch:Record<string,unknown>={}, key=auth.privateKey){
  const payload=Buffer.from(JSON.stringify({format:'traksos-counterparty-current-v1',authorityId:'authority',
    nonce:c.nonce,candidate:c.candidate,status:'current',issuedAt:at,expiresAt:expires,...patch}));
  return {payload,signature:sign(null,payload,key)};
}
type Reader=Parameters<typeof createCounterpartyCurrentAuthority>[0]['readAssertion'];
function check(readAssertion:Reader,now=()=>new Date(at)){
  return createCounterpartyCurrentAuthority({authorityId:'authority',publicKey:auth.publicKey,maxAgeMs:10_000,now,readAssertion});
}
test('exact independently signed live assertion is accepted and challenges differ',async()=>{
  const nonces:string[]=[];
  const gate=check(async c=>{nonces.push(c.nonce);assert.deepEqual(c.candidate,candidate);return response(c);});
  assert.equal(await gate(candidate,signal()),true);
  assert.equal(await gate(candidate,signal()),true);
  assert.equal(new Set(nonces).size,2);
});
test('revoked, superseded or unavailable status never authorizes',async()=>{
  for(const status of ['revoked','superseded','unavailable']){
    assert.equal(await check(async c=>response(c,{status}))(candidate,signal()),false);
  }
});
test('all candidate identity and version fields are bound',async()=>{
  for(const patch of [{sourceId:'other'},{scopeId:'other'},{counterpartyId:'other'},{buyerInn:'1123456789'},
    {revision:5},{generatedAt:at},{digest:'b'.repeat(64)},{keyId:'other'},{keyFingerprint:'b'.repeat(64)}]){
    assert.equal(await check(async c=>response(c,{candidate:{...c.candidate,...patch}}))(candidate,signal()),false);
  }
});
test('prior response cannot satisfy a new nonce and source key cannot impersonate authority',async()=>{
  let prior:ReturnType<typeof response>|undefined;
  const gate=check(async c=>prior??(prior=response(c)));
  assert.equal(await gate(candidate,signal()),true);
  assert.equal(await gate(candidate,signal()),false);
  assert.equal(await check(async c=>response(c,{},source.privateKey))(candidate,signal()),false);
  let calls=0;
  assert.equal(await check(async c=>{calls++;return response(c);})(
    {...candidate,keyFingerprint:counterpartyKeyFingerprint(auth.publicKey)},signal()),false);
  assert.equal(calls,0);
});
test('wrong authority, stale or future issuance, expired or overlong lease rejected',async()=>{
  for(const patch of [{authorityId:'other'},{issuedAt:'2026-12-01T09:59:59.999Z'},
    {issuedAt:'2026-12-01T10:00:00.001Z'},{expiresAt:at},{expiresAt:'2026-12-01T10:00:10.001Z'}]){
    assert.equal(await check(async c=>response(c,patch))(candidate,signal()),false);
  }
});
test('slow response and cancellation fail closed',async()=>{
  let clock=at;
  const gate=check(async c=>{clock='2026-12-01T10:00:11.000Z';return response(c);},()=>new Date(clock));
  assert.equal(await gate(candidate,signal()),false);
  const ac=new AbortController();
  assert.equal(await check(async c=>{ac.abort();return response(c);})(candidate,ac.signal),false);
});
test('missing, corrupt, oversized, malformed and failed provider denied',async()=>{
  const oversized=Buffer.alloc(MAX_COUNTERPARTY_AUTHORITY_BYTES+1);
  const invalid=Buffer.from([0xff,0xfe]);
  const readers:Reader[]=[async()=>null,async()=>{throw Error('offline');},
    async()=>({payload:oversized,signature:sign(null,oversized,auth.privateKey)}),
    async()=>({payload:invalid,signature:sign(null,invalid,auth.privateKey)}),
    async c=>{const r=response(c);r.payload[0]=r.payload[0]!^1;return r;}];
  for(const reader of readers)assert.equal(await check(reader)(candidate,signal()),false);
});
