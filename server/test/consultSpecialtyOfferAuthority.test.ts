import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {lockedConsultOfferProof} from '../src/services/consultSpecialtyOfferAuthority.ts';
const actor='00000000-0000-4000-8000-000000000001',client='00000000-0000-4000-8000-000000000002',privacy='00000000-0000-4000-8000-000000000003';
const at='2026-12-02T00:00:00Z',before='2026-12-01T00:00:00Z';
function fixture(){
  let missing='',denied='',tie=false,changed=false,reads=0,clock=0,back=false;
  const locks:string[]=[];
  const q={async query(sql:string,p:unknown[]){
    if(sql.includes('pg_advisory')){locks.push(String(p[0]));return [];}
    const a=String(p[0]),id=a==='client'?client:privacy;
    if(a===missing)return [];
    const row={id,audience:a,version:'v1',body:changed&&reads>=2?'new text':'approved synthetic text',effective_at:before,published_at:before};
    reads++;return tie?[row,{...row,id:privacy}]:[row];
  },async one(sql:string,p:unknown[]=[]){
    if(sql.includes('clock_timestamp'))return {at:back&&++clock===2?before:at};
    if(sql.includes('from consents'))return p[0]===actor&&p[1]!==denied?{ok:1}:null;
    throw Error('unexpected');
  }} as unknown as Queryable;
  return {q,locks,missing:(x:string)=>{missing=x;},deny:(x:string)=>{denied=x;},tie:()=>{tie=true;},change:()=>{changed=true;},back:()=>{back=true;}};
}
test('same canonical audience locks, proof binds exact two legal texts',async()=>{
  const f=fixture(),p=await lockedConsultOfferProof(f.q,actor);
  assert.ok(p);assert.match(p.revision,/^consult-offers:[a-f0-9]{64}$/);
  assert.equal(p.clientOfferId,client);assert.equal(p.privacyOfferId,privacy);
  assert.deepEqual(f.locks,['traksos-offers:client','traksos-offers:privacy']);
});
test('missing current offer or unaccepted revision denies eligibility',async()=>{
  const f=fixture();f.missing('privacy');assert.equal(await lockedConsultOfferProof(f.q,actor),null);
  const g=fixture();g.deny(client);assert.equal(await lockedConsultOfferProof(g.q,actor),null);
});
test('ambiguous canonical current or changing text cannot yield proof',async()=>{
  const f=fixture();f.tie();assert.equal(await lockedConsultOfferProof(f.q,actor),null);
  const g=fixture();g.change();assert.equal(await lockedConsultOfferProof(g.q,actor),null);
});
test('backward DB clock and malformed actor fail closed',async()=>{
  const f=fixture();f.back();assert.equal(await lockedConsultOfferProof(f.q,actor),null);
  assert.equal(await lockedConsultOfferProof(f.q,'bad'),null);
});
