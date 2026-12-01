import {createHash} from 'node:crypto';
import type {Router,Ctx} from './router.ts';
import {readInterventionOwnerReport,type InterventionOwnerReport,type InterventionReleasePolicy} from '../services/manualInterventionDisclosure.ts';
import type {AuthorizedInterventionReader,SnapshotScope} from '../services/manualInterventionSnapshot.ts';

export const MANUAL_INTERVENTION_REPORT_PATH='/api/admin/ops/manual-intervention-report';
type SessionIdentity={actorId:string;sessionHash:string};
type Authority=SessionIdentity & {authorityEpoch:string;scope:SnapshotScope};
type Capability={authority:Authority;reader:AuthorizedInterventionReader;policy:InterventionReleasePolicy};
export interface ManualInterventionReportDeps {
  // All three providers must enforce canonical live owner privileges, not merely admin role.
  resolve(identity:SessionIdentity):Promise<Capability|null>;
  // Durable shared actor + global budget; must not be a per-request or in-memory counter.
  consumeReadBudget(authority:Authority):Promise<boolean>;
  stillAuthorized(authority:Authority):Promise<boolean>;
}
const hidden=():InterventionOwnerReport=>({status:'not_available'});
const token=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8_640_000_000_000_000;
const copy=(a:Authority):Authority=>({...a,scope:{...a.scope}});
function identity(c:Ctx):SessionIdentity|null{
  const header=c.headers.authorization;
  // Strict single bounded bearer, no cookies, query tokens or fallback to another session.
  if(!c.user||!token(c.user.id)||!Array.isArray(c.user.roles)||!c.user.roles.includes('admin')||
    typeof header!=='string'||header.length>1024||!/^Bearer [\x21-\x7e]+$/.test(header)||header.includes(','))return null;
  return {actorId:c.user.id,sessionHash:createHash('sha256').update(header.slice(7),'utf8').digest('hex')};
}
export function registerManualInterventionReportRoutes(router:Router,deps:ManualInterventionReportDeps|null,enabled=false){
  if(enabled!==true||!deps)return;
  router.get(MANUAL_INTERVENTION_REPORT_PATH,['admin'],async(c:Ctx):Promise<InterventionOwnerReport>=>{
    // Cohort and release chosen only by trusted server capability.
    if(c.query.toString()!==''||c.rawBody!=='')return hidden();
    const id=identity(c);
    if(!id)return hidden();
    try{
      const cap=await deps.resolve({...id});
      const a=cap?.authority,s=a?.scope;
      if(!cap||!a||a.actorId!==id.actorId||a.sessionHash!==id.sessionHash||!token(a.authorityEpoch)||
        !s||!token(s.scopeId)||!time(s.fromMs)||!time(s.toMs)||s.fromMs>=s.toMs)return hidden();
      const authority:Authority={...id,authorityEpoch:a.authorityEpoch,scope:{scopeId:s.scopeId,fromMs:s.fromMs,toMs:s.toMs}};
      if(await deps.consumeReadBudget(copy(authority))!==true)return hidden();
      if(await deps.stillAuthorized(copy(authority))!==true)return hidden();
      const r=await readInterventionOwnerReport({...authority.scope},cap.reader,cap.policy);
      if(r.status!=='available'||await deps.stillAuthorized(copy(authority))!==true)return hidden();
      return {status:'available',operations:r.operations,interventionRateBps:r.interventionRateBps};
    }catch{return hidden();}
  });
}
