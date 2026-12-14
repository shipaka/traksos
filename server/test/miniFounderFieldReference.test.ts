import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {Router} from '../src/http/router.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {miniLicenseChallengeBytes,type MiniDeviceChallenge} from '../src/domain/miniEntitlements.ts';
import {registerMiniFounderFieldReference} from '../src/services/miniFounderFieldReference.ts';

const id='12345678-1234-4234-8234-123456789abc';
const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const other=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const der=pair.publicKey.export({format:'der',type:'spki'});
const fingerprint=createHash('sha256').update(der).digest('hex');
const identity={licenseId:id,deviceFingerprint:fingerprint};
const endpoint='/api/mini/founder/special-field/';
function harness(){
  let at=100000,revoked=false;
  const challenges=new Map<string,{challenge_id:string;license_id:string;nonce:string;expires_at:Date}>();
  const q={
    async query(sql:string,p:unknown[]=[]){
      if(sql.startsWith('delete')&&sql.includes('expires_at<=')){
        for(const [k,v] of challenges)if(v.license_id===p[0]&&v.expires_at<=(p[1] as Date))challenges.delete(k);
        return [];
      }
      if(sql.startsWith('insert')){
        challenges.set(String(p[0]),{challenge_id:String(p[0]),license_id:String(p[1]),nonce:String(p[2]),expires_at:p[3] as Date});return [];
      }
      throw Error('Unexpected query');
    },
    async one(sql:string,p:unknown[]=[]){
      if(sql.includes('from mini_founder_bindings'))return p[0]===id?{license_id:id,device_fingerprint:fingerprint,revoked_at:revoked?new Date(at):null}:null;
      if(sql.startsWith('select count'))return {count:[...challenges.values()].filter(x=>x.license_id===p[0]).length};
      if(sql.startsWith('select challenge_id')){const v=challenges.get(String(p[1]));return v?.license_id===p[0]?v:null;}
      if(sql.startsWith('delete')&&sql.includes('returning')){const v=challenges.get(String(p[1]));if(!v||v.license_id!==p[0])return null;challenges.delete(String(p[1]));return {challenge_id:v.challenge_id};}
      throw Error('Unexpected query');
    }
  } as unknown as Queryable;
  const db={driver:'pg',tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  const r=new Router();registerMiniFounderFieldReference(r,db,{MINI_FOUNDER_FIELD_REFERENCE_ENABLED:'true'},()=>false,()=>at);
  const post=async(path:string,body:unknown):Promise<unknown>=>r.match('POST',endpoint+path)!.route.handler({body});
  const challenge=():Promise<MiniDeviceChallenge>=>post('challenge',identity) as Promise<MiniDeviceChallenge>;
  function payload(c:MiniDeviceChallenge,signer=pair,purpose=c.purpose){
    const pub=signer.publicKey.export({format:'der',type:'spki'});
    const fp=createHash('sha256').update(pub).digest('hex');
    return {...identity,challengeId:c.challengeId,publicSpki:pub.toString('base64url'),
      signature:sign('sha256',miniLicenseChallengeBytes({...c,purpose},fp),signer.privateKey).toString('base64url'),
      query:'Goodeng GS420-LS FU6'};
  }
  return {r,post,challenge,payload,advance:(ms:number)=>{at+=ms;},revoke:()=>{revoked=true;},challenges};
}
test('founder field search consumes a verified device challenge and returns only basic facts',async()=>{
  const h=harness(),c=await h.challenge();
  assert.equal(c.purpose,'FIELD_REFERENCE');
  const body=h.payload(c),r=await h.post('search',body) as any;
  assert.equal(r.accountId,id);
  assert.equal(r.publication,'basic_field_observations');
  assert.equal(r.records.length,1);
  assert.equal(r.records[0].fullGuidanceAvailable,false);
  assert.equal(h.challenges.size,0);
  await assert.rejects(()=>h.post('search',body),{status:403});
});
test('wrong key, wrong purpose, expired or revoked grants cannot read cards',async()=>{
  const h=harness(),c=await h.challenge();
  await assert.rejects(()=>h.post('search',h.payload(c,other)),{status:403});
  await assert.rejects(()=>h.post('search',h.payload(c,pair,'ACTIVATE')),{status:403});
  h.advance(60000);
  await assert.rejects(()=>h.post('search',h.payload(c)),{status:403});
  const next=await h.challenge();h.revoke();
  await assert.rejects(()=>h.post('search',h.payload(next)),{status:403});
  await assert.rejects(()=>h.challenge(),{status:403});
});
test('challenge issuance is bounded and disabled/sandbox paths never touch the DB',async()=>{
  const h=harness();
  for(let i=0;i<8;i++)await h.challenge();
  await assert.rejects(()=>h.challenge(),{status:403});
  h.advance(60000);await h.challenge();assert.equal(h.challenges.size,1);
  for(const [env,sandbox] of [[{},false],[{MINI_FOUNDER_FIELD_REFERENCE_ENABLED:'true'},true]] as const){
    const r=new Router();registerMiniFounderFieldReference(r,{driver:'pg'} as Db,env,()=>sandbox);
    const route=r.match('POST',endpoint+'challenge')!.route;
    await assert.rejects(async()=>route.handler({body:identity}),{status:403});
  }
});
