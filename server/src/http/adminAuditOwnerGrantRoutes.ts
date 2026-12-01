import type {Router,Ctx} from './router.ts';
import {auditOwnerIdentity,checkedAuditScope,readOwnerAuditSummary,type AdminAuditSignalDeps,type OwnerScope,type OwnerAuditSummary} from './adminAuditSignalRoutes.ts';
import {issueAdminAuditOwnerGrant,verifyAdminAuditOwnerGrant,ADMIN_AUDIT_GRANT_TTL_MS} from '../services/adminAuditOwnerGrant.ts';

export const AUDIT_OWNER_GRANT_PATH='/api/admin/ops/audit-signals/grant';
export const AUDIT_OWNER_BOUND_READ_PATH='/api/admin/ops/audit-signals/read';
type GrantReply={status:'not_available'}|{status:'available';fromMs:number;toMs:number;proof:string;ttlMs:number};
export interface AdminAuditOwnerGrantDeps extends AdminAuditSignalDeps{
  // Dedicated server secret, not APP_SECRET fallback or a client key.
  grantKey:Buffer;
  nowMs():number;
  // Separate durable issue budget, including denied/unknown requests at gateway.
  consumeGrantBudget(scope:OwnerScope):Promise<boolean>;
}
const hidden=()=>({status:'not_available'} as const);
function proofFrom(c:Ctx):string|null{
  if(c.query.toString()!==''||typeof c.rawBody!=='string'||c.rawBody.length>256)return null;
  const b=c.body;
  if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==1||!Object.hasOwn(b,'proof')||typeof b.proof!=='string')return null;
  return b.proof;
}
// Replacement pair: do not mount alongside the legacy T4 GET summary.
export function registerAdminAuditOwnerGrantRoutes(router:Router,deps:AdminAuditOwnerGrantDeps|null,enabled=false){
  if(enabled!==true||!deps||!Buffer.isBuffer(deps.grantKey)||deps.grantKey.length!==32)return;
  const key=Buffer.from(deps.grantKey);
  router.get(AUDIT_OWNER_GRANT_PATH,['admin'],async(c:Ctx):Promise<GrantReply>=>{
    if(c.query.toString()!==''||c.rawBody!=='')return hidden();
    const id=auditOwnerIdentity(c);if(!id)return hidden();
    try{
      const started=deps.nowMs();
      const scope=checkedAuditScope(id,await deps.resolve({...id}));
      if(!scope||await deps.consumeGrantBudget({...scope})!==true||await deps.stillAuthorized({...scope})!==true)return hidden();
      const now=deps.nowMs();
      if(!Number.isSafeInteger(started)||started<0||now<started||now-started>=ADMIN_AUDIT_GRANT_TTL_MS)return hidden();
      const proof=issueAdminAuditOwnerGrant(key,scope,now);
      return proof?{status:'available',fromMs:scope.fromMs,toMs:scope.toMs,proof,ttlMs:ADMIN_AUDIT_GRANT_TTL_MS}:hidden();
    }catch{return hidden();}
  });
  router.post(AUDIT_OWNER_BOUND_READ_PATH,['admin'],async(c:Ctx):Promise<OwnerAuditSummary>=>{
    const id=auditOwnerIdentity(c),proof=proofFrom(c);
    if(!id||!proof)return hidden();
    return readOwnerAuditSummary(deps,id,scope=>verifyAdminAuditOwnerGrant(key,scope,proof,deps.nowMs()));
  });
}
