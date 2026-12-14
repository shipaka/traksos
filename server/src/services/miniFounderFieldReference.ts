import {randomBytes,randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {forbidden,parse,type Router,type Ctx} from '../http/router.ts';
import {verifyMiniDeviceProof,type MiniDeviceChallenge} from '../domain/miniEntitlements.ts';
import {searchSpecialFieldBasic} from '../http/specialFieldReviewRoutes.ts';

const identity=z.object({
  licenseId:z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
  deviceFingerprint:z.string().regex(/^[0-9a-f]{64}$/)
}).strict();
const searchSchema=identity.extend({
  challengeId:z.string().uuid(),publicSpki:z.string().min(1).max(256),signature:z.string().min(1).max(128),
  query:z.string().min(1).max(200),make:z.string().max(100).default(''),
  model:z.string().max(100).default(''),year:z.string().max(4).default('')
}).strict();
type Binding={license_id:string;device_fingerprint:string;revoked_at:Date|string|null};
type Challenge={challenge_id:string;license_id:string;nonce:string;expires_at:Date|string};
const deny=()=>forbidden('Founder reference unavailable');
async function binding(q:Queryable,id:string,fingerprint:string):Promise<Binding>{
  const row=await q.one<Binding>('select license_id,device_fingerprint,revoked_at from mini_founder_bindings where license_id=$1 for update',[id]);
  if(!row||row.revoked_at||row.device_fingerprint!==fingerprint)throw deny();
  return row;
}
// No bearer grant or local flag is sufficient. The current binding is checked
// in both transactions; a valid proof consumes exactly one scoped challenge.
export function registerMiniFounderFieldReference(r:Router,db:Db,env:NodeJS.ProcessEnv,sandbox:()=>boolean,now=Date.now){
  const requireEnabled=()=>{if(sandbox()||db.driver!=='pg'||env.MINI_FOUNDER_FIELD_REFERENCE_ENABLED!=='true')throw deny();};
  r.post('/api/mini/founder/special-field/challenge',false,async(c:Ctx)=>{
    requireEnabled();
    const b=parse(identity,c.body);
    return db.tx(async(q)=>{
      const row=await binding(q,b.licenseId,b.deviceFingerprint),at=now();
      await q.query('delete from mini_founder_field_challenges where license_id=$1 and expires_at<=$2',[row.license_id,new Date(at)]);
      const pending=await q.one<{count:string|number}>('select count(*) as count from mini_founder_field_challenges where license_id=$1',[row.license_id]);
      if(!pending||!Number.isSafeInteger(Number(pending.count))||Number(pending.count)>=8)throw deny();
      const challenge:MiniDeviceChallenge={accountId:row.license_id,challengeId:randomUUID(),
        nonce:randomBytes(32).toString('hex'),purpose:'FIELD_REFERENCE',expiresAt:at+60000};
      await q.query('insert into mini_founder_field_challenges(challenge_id,license_id,nonce,expires_at) values($1,$2,$3,$4)',
        [challenge.challengeId,challenge.accountId,challenge.nonce,new Date(challenge.expiresAt)]);
      return challenge;
    });
  });
  r.post('/api/mini/founder/special-field/search',false,async(c:Ctx)=>{
    requireEnabled();
    const b=parse(searchSchema,c.body);
    const params=new URLSearchParams({query:b.query,make:b.make,model:b.model,year:b.year});
    return db.tx(async(q)=>{
      const row=await binding(q,b.licenseId,b.deviceFingerprint);
      const stored=await q.one<Challenge>('select challenge_id,license_id,nonce,expires_at from mini_founder_field_challenges where license_id=$1 and challenge_id=$2 for update',[row.license_id,b.challengeId]);
      if(!stored)throw deny();
      const challenge:MiniDeviceChallenge={accountId:stored.license_id,challengeId:stored.challenge_id,nonce:stored.nonce,
        purpose:'FIELD_REFERENCE',expiresAt:new Date(stored.expires_at).getTime()};
      const verified=verifyMiniDeviceProof(challenge,b.publicSpki,b.signature,now());
      if(verified!==row.device_fingerprint)throw deny();
      const result=searchSpecialFieldBasic(params);
      const removed=await q.one<{challenge_id:string}>('delete from mini_founder_field_challenges where license_id=$1 and challenge_id=$2 returning challenge_id',[row.license_id,b.challengeId]);
      if(!removed)throw deny();
      return {accountId:row.license_id,...result};
    });
  });
}
