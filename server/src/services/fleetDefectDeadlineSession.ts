import type {Queryable} from '../db/index.ts';
import {HttpError,type AuthUser} from '../http/router.ts';
import {sha256} from '../util.ts';
import type {DefectDeadlineGrantProvider} from './fleetDefectDeadlineAuthority.ts';

type BoundActor=AuthUser&{defectSessionHash:string};
const unauthorized=()=>new HttpError(401,'unauthorized','Войдите заново');
// Same bearer format and canonical hash as AuthService and the staff pilot.
// The staff pilot's FOR SHARE helper is not valid in read-only snapshots.
export function bindDefectDeadlineSession(actor:AuthUser,authorization:unknown):BoundActor{
  if(typeof authorization!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization))throw unauthorized();
  return {...actor,defectSessionHash:sha256(authorization.slice(7))};
}
export async function readDefectDeadlineSession(q:Queryable,actor:AuthUser,lock=false){
  const hash=(actor as Partial<BoundActor>).defectSessionHash;
  if(typeof hash!=='string'||!(/^[a-f0-9]{64}$/.test(hash)))throw unauthorized();
  const row=await q.one<{expiry:string}>(`select expires_at::text as expiry from sessions
    where token_hash=$1 and user_id=$2 and expires_at>clock_timestamp()${lock?' for share':''}`,[hash,actor.id]);
  if(!row||typeof row.expiry!=='string'||!Number.isFinite(Date.parse(row.expiry)))throw unauthorized();
  // Never send the bearer or hash to the independent defect permission source.
  return sha256(JSON.stringify([hash,actor.id,row.expiry]));
}
export function withDefectDeadlineSession(grants:DefectDeadlineGrantProvider):DefectDeadlineGrantProvider{
  return {async read(q,actor,cohort){
    const sessionEpoch=await readDefectDeadlineSession(q,actor);
    const safeActor:AuthUser={id:actor.id,phone:actor.phone,name:actor.name,
      roles:[...actor.roles],status:actor.status,owner_id:actor.owner_id};
    const receipt=await grants.read(q,safeActor,cohort);
    if(!receipt||typeof receipt!=='object'||Array.isArray(receipt))return null;
    // The independently supplied generation remains part of the proof.
    const providerEpoch=(receipt as Record<string,unknown>).sessionEpoch;
    if(typeof providerEpoch!=='string'||!(/^[A-Za-z0-9_:-]{1,160}$/.test(providerEpoch)))return null;
    const final=await readDefectDeadlineSession(q,actor);
    if(sessionEpoch!==final)throw unauthorized();
    return {...receipt,sessionEpoch:sha256(JSON.stringify([sessionEpoch,providerEpoch]))};
  }};
}
