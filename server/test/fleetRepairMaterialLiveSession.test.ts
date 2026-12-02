import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readFleetRepairMaterialLiveSession,materialSessionFingerprint} from '../src/services/fleetRepairMaterialLiveSession.ts';
const id='11111111-1111-4111-8111-111111111111',hash='a'.repeat(64);
const actor:AuthUser={id,phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const valid={actor_id:id,expiry:'2027-01-01 00:00:00+00',expiry_ms:'1798761600000',roles:['client']};
function fixture(value:unknown){
  let reads=0;
  const q:Queryable={async query<T>(){throw Error('unexpected query');},
    async one<T>(sql:string,params?:unknown[]){
      reads++;assert.deepEqual(params,[hash,id]);
      for(const token of ['sessions s join users u','s.token_hash=$1','s.user_id=$2','s.expires_at>clock_timestamp()',
        "u.status='active'",'u.owner_id is null','u.deleted_at is null','u.delete_requested_at is null','u.admin_preview_until is null'])
        assert.ok(sql.includes(token),token);
      return value as T|null;
    }};
  return {q,reads:()=>reads};
}
test('session lookup uses exact existing hash and owner, retains expiry without returning bearer',async()=>{
  const f=fixture(valid),s=await readFleetRepairMaterialLiveSession(f.q,actor,hash);
  assert.equal(s.expiresAtMs,1798761600000);assert.equal(s.actorId,id);assert.equal(f.reads(),1);
  assert.equal('sessionDigest' in s,false);
});
test('missing, foreign, malformed or changed role rows fail closed',async()=>{
  for(const value of [null,{...valid,actor_id:'22222222-2222-4222-8222-222222222222'},
    {...valid,roles:['client','driver']},{...valid,roles:['client','client']},{...valid,expiry_ms:'NaN'},
    {...valid,expiry_ms:'9999999999999999'}]){
    await assert.rejects(readFleetRepairMaterialLiveSession(fixture(value).q,actor,hash));
  }
});
test('non-owner, preview-equivalent staff, inactive and malformed digest are denied before SQL',async()=>{
  const f=fixture(valid);
  for(const a of [{...actor,status:'blocked'},{...actor,owner_id:id},{...actor,roles:['client','admin']},
    {...actor,roles:['client','moderator']},{...actor,roles:['client','driver']}])
    await assert.rejects(readFleetRepairMaterialLiveSession(f.q,a,hash));
  await assert.rejects(readFleetRepairMaterialLiveSession(f.q,actor,hash+'\n'));
  assert.equal(f.reads(),0);
});
test('session fingerprint is stable for role ordering but binds exact expiration',async()=>{
  const a={...actor,roles:['client','master']};
  const first=await readFleetRepairMaterialLiveSession(fixture({...valid,roles:['master','client']}).q,a,hash);
  const second=await readFleetRepairMaterialLiveSession(fixture({...valid,roles:['client','master']}).q,a,hash);
  assert.equal(materialSessionFingerprint(first),materialSessionFingerprint(second));
  const later=await readFleetRepairMaterialLiveSession(fixture({...valid,roles:['client','master'],expiry_ms:'1798761601000'}).q,a,hash);
  assert.notEqual(materialSessionFingerprint(first),materialSessionFingerprint(later));
});
