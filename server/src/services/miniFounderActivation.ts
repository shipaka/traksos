import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {forbidden,parse,type Router,type Ctx} from '../http/router.ts';
import {founderActivationConfig,matchFounderCredential} from '../domain/miniFounderActivation.ts';
import {verifyMiniDeviceProof,type MiniDeviceChallenge} from '../domain/miniEntitlements.ts';
import {founderGrantSigner} from '../domain/miniFounderGrant.ts';
const phonePattern=/^\+79[0-9]{9}$/;
const beginSchema=z.object({phone:z.string().regex(phonePattern),code:z.string().min(20).max(28)}).strict();
const finishSchema=z.object({phone:z.string().regex(phonePattern),code:z.string().min(20).max(28),
  challengeId:z.string().uuid(),publicSpki:z.string().min(1).max(256),signature:z.string().min(1).max(128)}).strict();
const phoneDigest=(p:string)=>createHash('sha256').update('TRAKSOS-MINI-FOUNDER-PHONE-V1\n'+p).digest('hex');
type BindingRow={slot:number;license_id:string;phone_digest:string;device_fingerprint:string;revoked_at:Date|string|null};
type ChallengeRow={challenge_id:string;license_id:string;nonce:string;phone_digest:string;expires_at:Date|string};
export function registerMiniFounderActivation(r:Router,db:Db,env:NodeJS.ProcessEnv,sandbox:()=>boolean){
  function entries(){
    if(sandbox()||db.driver!=='pg')throw forbidden('Activation unavailable');
    try{const c=founderActivationConfig(env);if(c.length===3)return c;}catch{/* no config in logs */}
    throw forbidden('Activation unavailable');
  }
  function signer(){try{return founderGrantSigner(env);}catch{throw forbidden('Activation unavailable');}}
  function credential(phone:string,code:string){
    const entry=matchFounderCredential(entries(),phone,code);
    if(!entry)throw forbidden('Activation unavailable');
    return entry;
  }
  r.post('/api/mini/founder/challenge',false,async(c:Ctx)=>{
    const b=parse(beginSchema,c.body),entry=credential(b.phone,b.code); signer();
    return db.tx(async(q)=>{
      await q.query('select pg_advisory_xact_lock($1,$2)',[197306,entry.slot]);
      const bound=await q.one<BindingRow>('select * from mini_founder_bindings where slot=$1 or phone_digest=$2',[entry.slot,phoneDigest(b.phone)]);
      if(bound&&(bound.revoked_at||bound.slot!==entry.slot||bound.phone_digest!==phoneDigest(b.phone)))throw forbidden('Activation unavailable');
      const challenge:MiniDeviceChallenge={accountId:bound?.license_id??randomUUID(),challengeId:randomUUID(),nonce:randomBytes(32).toString('hex'),
        purpose:'ACTIVATE',expiresAt:Date.now()+5*60000};
      await q.query(`insert into mini_founder_challenges(slot,challenge_id,license_id,nonce,phone_digest,expires_at)
        values($1,$2,$3,$4,$5,$6) on conflict(slot) do update set challenge_id=excluded.challenge_id,license_id=excluded.license_id,
        nonce=excluded.nonce,phone_digest=excluded.phone_digest,expires_at=excluded.expires_at`,
        [entry.slot,challenge.challengeId,challenge.accountId,challenge.nonce,phoneDigest(b.phone),new Date(challenge.expiresAt)]);
      return challenge;
    });
  });
  r.post('/api/mini/founder/activate',false,async(c:Ctx)=>{
    const b=parse(finishSchema,c.body),entry=credential(b.phone,b.code),ph=phoneDigest(b.phone),issue=signer();
    return db.tx(async(q)=>{
      await q.query('select pg_advisory_xact_lock($1,$2)',[197306,entry.slot]);
      const existing=await q.one<BindingRow>('select * from mini_founder_bindings where slot=$1 or phone_digest=$2',[entry.slot,ph]);
      if(existing&&(existing.revoked_at||existing.slot!==entry.slot||existing.phone_digest!==ph))throw forbidden('Activation unavailable');
      const row=await q.one<ChallengeRow>('select challenge_id,license_id,nonce,phone_digest,expires_at from mini_founder_challenges where slot=$1 for update',[entry.slot]);
      if(!row||row.challenge_id!==b.challengeId||row.phone_digest!==ph)throw forbidden('Activation unavailable');
      const challenge:MiniDeviceChallenge={accountId:row.license_id,challengeId:row.challenge_id,nonce:row.nonce,
        purpose:'ACTIVATE',expiresAt:new Date(row.expires_at).getTime()};
      const fingerprint=verifyMiniDeviceProof(challenge,b.publicSpki,b.signature,Date.now());
      if(!fingerprint)throw forbidden('Activation unavailable');
      const grant=issue(row.license_id,fingerprint);
      if(existing){
        // Retry after a lost response only with the already bound device proof.
        if(existing.license_id!==row.license_id||existing.device_fingerprint!==fingerprint)throw forbidden('Activation unavailable');
      }else{
        const used=await q.one('select slot from mini_founder_bindings where device_fingerprint=$1',[fingerprint]);
        if(used)throw forbidden('Activation unavailable');
        await q.query('insert into mini_founder_bindings(slot,license_id,phone_digest,device_fingerprint) values($1,$2,$3,$4)',
          [entry.slot,row.license_id,ph,fingerprint]);
      }
      await q.query('delete from mini_founder_challenges where slot=$1',[entry.slot]);
      return grant;
    });
  });
}
