import { createHash } from 'node:crypto';
import type { AuthUser, Ctx, Router } from './router.ts';
import type { InviteHint, InviteHintScope } from '../services/nextWorkExistingInviteHint.ts';

export const NEXT_WORK_HINT_PATH='/api/performer/next-work-hint';
export interface InviteHintHttpDeps {
  /** Must be the canonical AuthService, not a decoded client assertion. */
  auth:{authenticate(token:string):Promise<AuthUser|null>};
  reader:{read(scope:InviteHintScope):Promise<InviteHint>};
  /** Shared, durable admission across processes and sessions, including an
   * actor-wide limit. Never record the bearer or the requested order ID. */
  budget:{reserve(scope:{performerId:string;sessionHash:string}):Promise<boolean>};
  now:()=>number;
}
const hidden=():InviteHint=>({kind:'hidden'});
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const master=(u:AuthUser|null,id:string)=>u?.id===id&&u.status==='active'&&Array.isArray(u.roles)&&u.roles.includes('master');
const validTime=(n:number)=>Number.isSafeInteger(n)&&n>=0;

export async function readNextWorkInviteHint(c:Ctx,d:InviteHintHttpDeps):Promise<InviteHint>{
  if(!c.user||!uuid(c.user.id)||!master(c.user,c.user.id))return hidden();
  const id=c.user.id;
  // Do not accept the legacy query-token fallback or an arbitrary session ID.
  if(c.query.toString()!==''||typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody,'utf8')>1024)return hidden();
  const h=c.req.headers.authorization;
  const match=typeof h==='string'?/^Bearer ([A-Za-z0-9_-]{43})$/.exec(h):null;
  if(!match)return hidden();
  const token=match[1]!;
  // Canonical 32-byte base64url token, no alternate representations.
  const bytes=Buffer.from(token,'base64url');
  if(bytes.length!==32||bytes.toString('base64url')!==token)return hidden();
  const b:unknown=c.body;
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==1||
    !Object.prototype.hasOwnProperty.call(b,'completedOrderId'))return hidden();
  const completedOrderId=(b as {completedOrderId:unknown}).completedOrderId;
  if(!uuid(completedOrderId))return hidden();
  const sessionHash=createHash('sha256').update(token).digest('hex');
  try{
    const started=d.now();
    if(!validTime(started)||!master(await d.auth.authenticate(token),id))return hidden();
    if(await d.budget.reserve(Object.freeze({performerId:id,sessionHash}))!==true)return hidden();
    const result=await d.reader.read(Object.freeze({performerId:id,completedOrderId,sessionHash}));
    if(result?.kind!=='existing_invite'||!validTime(result.expiresAtMs))return hidden();
    const expiresAtMs=result.expiresAtMs;
    if(!master(await d.auth.authenticate(token),id))return hidden();
    const finished=d.now();
    if(!validTime(finished)||finished<started||expiresAtMs<=finished)return hidden();
    // Closed response: never forward reader objects or private identifiers.
    return {kind:'existing_invite',expiresAtMs};
  }catch{
    // Do not expose source errors, token material or order existence.
    return hidden();
  }
}

/** Candidate only: absent unless explicitly enabled in production composition.
 * The existing router owns the no-store response and initial authentication.
 * POST is a read operation here; no dispatch, acceptance or notification. */
export function registerNextWorkExistingInviteHintRoutes(r:Router,d:InviteHintHttpDeps,
  config:{enabled?:boolean;sandbox:boolean;production:boolean}){
  if(config.enabled!==true||config.sandbox!==false||config.production!==true)return;
  r.post(NEXT_WORK_HINT_PATH,['master'],(c:Ctx)=>readNextWorkInviteHint(c,d));
}
