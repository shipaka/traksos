import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import {bad,forbidden,conflict,type Ctx,type AuthUser} from './router.ts';
import {FleetRepairCostCapability} from '../services/fleetRepairCostCapability.ts';
import {FleetRepairMaterialCabinetBinding,type MaterialCabinetResolution} from '../services/fleetRepairMaterialCabinetBinding.ts';
import type {MaterialCohortProviders} from '../services/fleetRepairMaterialCohortSnapshot.ts';
import {readFleetRepairMaterialLiveSession,materialSessionFingerprint} from '../services/fleetRepairMaterialLiveSession.ts';

const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const key=z.string().min(1).max(160).refine(v=>v===v.trim());
const ms=z.number().int().safe().nonnegative();
const digest=z.string().regex(/^[0-9a-f]{64}$/);
const request=z.object({cohortKey:key,fromMs:ms,toMs:ms}).strict()
  .refine(r=>r.toMs>r.fromMs&&r.toMs-r.fromMs<=366*86400000);
type Request=z.infer<typeof request>;
type Context=Readonly<{actorId:string;sessionDigest:string;operation:'capability'|'report';request:Readonly<Request>|null}>;
const stamp=z.object({actorId:id,sessionDigest:digest,operation:z.enum(['capability','report']),
  revision:key,expiresAtMs:ms}).strict();
type Stamp=z.infer<typeof stamp>;
type Capability=Awaited<ReturnType<FleetRepairCostCapability['read']>>;
type Report=Awaited<ReturnType<FleetRepairMaterialCabinetBinding['read']>>;
export interface MaterialCabinetTransportDeps{
  resolution:MaterialCabinetResolution;
  providers:MaterialCohortProviders;
  capabilitySource(q:Queryable,actor:AuthUser,context:Context):Promise<unknown>;
  // Independent live session/authority/disclosure policy. A grant must bind
  // the exact context (including request), and its revision must not ABA.
  authorize(q:Queryable,actor:AuthUser,context:Context):Promise<unknown>;
  admit(context:Context):Promise<boolean>;
  // Check disclosure against the actual aggregate and current grant.
  // Required for BOTH routes, including small samples/differencing policy.
  disclose(q:Queryable,actor:AuthUser,context:Context,grant:Readonly<Stamp>,result:Readonly<Capability|Report>):Promise<boolean>;
}
const owner=(a:AuthUser)=>id.safeParse(a.id).success&&a.status==='active'&&a.owner_id===null&&
  a.roles.includes('client')&&!a.roles.includes('driver');
const changed=():never=>{throw conflict('repair_cost_scope_changed','Область доступа изменилась. Повторите запрос.');};
const fingerprint=(s:Stamp)=>JSON.stringify([s.actorId,s.sessionDigest,s.operation,s.revision,s.expiresAtMs]);
export function createMaterialCabinetTransport(db:Db,d:MaterialCabinetTransportDeps|undefined,clock:()=>number=Date.now){
  if(db.driver!=='pg'||!d||!d.resolution||!d.providers||
    !['capabilitySource','authorize','admit','disclose'].every(k=>typeof d[k as keyof MaterialCabinetTransportDeps]==='function')||
    typeof d.resolution.resolve!=='function'||typeof d.resolution.admit!=='function'||
    !['authorize','admit','base','authorizeRepair','finance'].every(k=>typeof d.providers[k as keyof MaterialCohortProviders]==='function'))return null;
  const run=async(c:Ctx,operation:Context['operation'])=>{
    if(!c.user||!owner(c.user))throw forbidden();
    if(c.query.toString()!=='')throw bad('validation','Проверьте параметры запроса');
    const header=c.req.headers.authorization;
    // Canonical AuthService hashes the original bearer with SHA-256.
    // Accept only the current 32-byte base64url session token format.
    const m=typeof header==='string'?/^Bearer ([A-Za-z0-9_-]{43})$/.exec(header):null;
    if(!m||m[0]!==header)throw forbidden();
    const actor=c.user,sessionDigest=createHash('sha256').update(m[1]).digest('hex');
    let last=-1;
    const now=()=>{const n=clock();if(!Number.isSafeInteger(n)||n<0||n<last)return changed();last=n;return n;};
    let body:Request|null=null;
    if(operation==='report'){
      if(typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody)>4096)throw bad('validation');
      const p=request.safeParse(c.body);
      if(!p.success||p.data.toMs>now())throw bad('invalid_repair_cost_period','Проверьте период сравнения');
      body=p.data;
    }
    const context:Context=Object.freeze({actorId:actor.id,sessionDigest,operation,request:body?Object.freeze({...body}):null});
    if(await d.admit(context)!==true)throw forbidden();
    const get=async(q:Queryable)=>{
      const before=await readFleetRepairMaterialLiveSession(q,actor,sessionDigest);
      const p=stamp.safeParse(await d.authorize(q,actor,context));
      if(!p.success||!owner(actor)||actor.id!==context.actorId||p.data.actorId!==context.actorId||
        p.data.sessionDigest!==sessionDigest||p.data.operation!==operation||p.data.expiresAtMs<=now())throw forbidden();
      const after=await readFleetRepairMaterialLiveSession(q,actor,sessionDigest);
      if(materialSessionFingerprint(before)!==materialSessionFingerprint(after)||after.expiresAtMs<=now())return changed();
      return {grant:p.data,session:after};
    };
    const primary=async<T>(fn:(q:Queryable)=>Promise<T>)=>db.tx(async q=>{
      await q.query('set transaction isolation level repeatable read read only');
      if((await q.one<{standby:boolean}>('select pg_is_in_recovery() as standby'))?.standby!==false)throw forbidden();
      return fn(q);
    });
    const first=await primary(get);
    const check=async(q:Queryable)=>{
      const current=await get(q);
      if(fingerprint(current.grant)!==fingerprint(first.grant)||
        materialSessionFingerprint(current.session)!==materialSessionFingerprint(first.session))return changed();
    };
    const result=operation==='capability'?
      await new FleetRepairCostCapability(db,async(q,a)=>{
        if((await q.one<{standby:boolean}>('select pg_is_in_recovery() as standby'))?.standby!==false)throw forbidden();
        await check(q);const value=await d.capabilitySource(q,a,context);await check(q);return value;
      }).read(actor):
      await new FleetRepairMaterialCabinetBinding(db,{
        admit:x=>d.resolution.admit(x),
        resolve:async(q,a,x)=>{await check(q);const value=await d.resolution.resolve(q,a,x);await check(q);return value;}
      },d.providers,now).read(actor,sessionDigest,body);
    // Last independent, current-primary disclosure decision. No fallback
    // to the legacy report after denial, timeout or provider failure.
    await primary(async q=>{
      await check(q);
      if(await d.disclose(q,actor,context,Object.freeze({...first.grant}),result)!==true)throw forbidden();
      await check(q);
    });
    if(!owner(actor)||actor.id!==context.actorId||Math.min(first.grant.expiresAtMs,first.session.expiresAtMs)<=now())return changed();
    return result;
  };
  return {report:(c:Ctx)=>run(c,'report'),capability:(c:Ctx)=>run(c,'capability')};
}
