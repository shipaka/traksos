import {z} from 'zod';
import type {Db,Queryable} from '../db/index.ts';
import type {Router} from '../http/router.ts';
import {registerMiniReportAnnotationRoutes,type MiniAnnotationRouteOptions} from './miniReportAnnotationRoutes.ts';
import {miniReportOwnerAuthority} from './miniReportAnnotationOwnerAuthority.ts';
import {miniReportLockedPhotos,type MiniPhotoKeyring} from './miniReportProtectedPhoto.ts';
import {readGrant,reportDigest,sameGrant,type Target,type ReportRow} from './miniReportAnnotationStore.ts';

const id=z.string().uuid().transform(v=>v.toLowerCase());
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const token=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const accountSchema=z.object({ownerId:id,accountId:id}).strict();
const bindingSchema=accountSchema.extend({credentialHash:hash}).strict();
const scopeSchema=z.object({kind:z.enum(['truck','trailer']),id}).strict();
const actionSchema=z.enum(['append','upload','history','read','revoke']);
type Action=z.infer<typeof actionSchema>;
type Binding=z.infer<typeof bindingSchema>;
const permissionSchema=accountSchema.extend({scope:scopeSchema,reportId:id,
  organizationId:id,authorityEpoch:token,permission:actionSchema}).strict();
type PermissionTarget=z.infer<typeof accountSchema>&{
  scope:z.infer<typeof scopeSchema>;reportId:string;permission:Action;
};
export interface MiniAnnotationCompositionDependencies {
  // Explicit pilot opt-in; production is independently denied.
  pilotEnabled():boolean;
  subscriptionsEnabled():boolean;
  sandboxInstance():boolean;
  schemaReady():boolean;
  // Must independently authorize the specific action and report; lock
  // canonical organization, permission and non-reused epoch records in
  // this very transaction. Never accept client-supplied grant or epoch.
  lockedPermission(q:Queryable,target:PermissionTarget):Promise<unknown>;
  rateAllowed:MiniAnnotationRouteOptions['rateAllowed'];
  processPhoto:MiniAnnotationRouteOptions['processPhoto'];
  keys:MiniPhotoKeyring;
  keyVersion:string;
}
export async function resolveMiniAnnotationAccount(db:Db,credentialHash:string){
  if(db.driver!=='pg'||!hash.safeParse(credentialHash).success)return null;
  // Preflight only: one canonical DB snapshot, no new credential registry.
  // Compare exact account again under user/subscription/asset locks later.
  const rows=await db.query<{ownerId:string;accountId:string}>(`select
    s.owner_id as "ownerId",s.account_id::text as "accountId"
    from mini_subscriptions s join users u on u.id::text=s.owner_id
    where s.key_hash=$1 and s.expires_at>clock_timestamp() and s.revoked_at is null
      and u.status='active' and u.deleted_at is null and u.delete_requested_at is null
      and u.admin_preview_until is null and u.owner_id is null
      and 'client'=any(u.roles) and not ('driver'=any(u.roles)) limit 2`,[credentialHash]);
  if(rows.length!==1)return null;
  const parsed=accountSchema.safeParse(rows[0]);return parsed.success?parsed.data:null;
}
export function composeMiniAnnotationPilot(db:Db,d:MiniAnnotationCompositionDependencies):MiniAnnotationRouteOptions{
  const enabled=()=>db.driver==='pg'&&process.env.NODE_ENV!=='production'&&
    d.pilotEnabled()===true&&d.subscriptionsEnabled()===true&&
    d.sandboxInstance()===false&&d.schemaReady()===true&&token.safeParse(d.keyVersion).success;
  function authority(raw:Binding,permission:Action){
    return async(q:Queryable,target:Target)=>{
      const binding=bindingSchema.safeParse(raw);
      if(!enabled()||!binding.success||target.actorId!==binding.data.ownerId||
        target.reportOwnerId!==binding.data.ownerId)return null;
      const b=binding.data;
      // Reuse canonical ownership checks, NOT an append permission.
      // The independent callback must supply the requested action's grant.
      const owner=miniReportOwnerAuthority({enabled:true,sandboxInstance:false,
        credentialHash:b.credentialHash,expectedAccount:{ownerId:b.ownerId,accountId:b.accountId},
        async lockedEpoch(tx,scopeTarget){
          if(!enabled())return null;
          const p=permissionSchema.safeParse(await d.lockedPermission(tx,{
            ...scopeTarget,reportId:target.reportId,permission,
          }));
          if(!p.success||p.data.permission!==permission||p.data.reportId!==target.reportId||
            p.data.ownerId!==b.ownerId||p.data.accountId!==b.accountId||
            p.data.scope.kind!==scopeTarget.scope.kind||p.data.scope.id!==scopeTarget.scope.id)return null;
          const {permission:_permission,reportId:_reportId,...epoch}=p.data;
          return epoch;
        }});
      const grant=readGrant(await owner(q,target),target);
      return enabled()?grant:null;
    };
  }
  function separate(raw:Binding,permission:'history'|'read'|'revoke'){
    return async(q:Queryable,target:Target)=>{
      const g=await authority(raw,permission)(q,target);
      if(!g)return null;
      const {canAnnotate:_internal,...binding}=g;
      return {...binding,permission};
    };
  }
  return {
    enabled,sandboxInstance:()=>d.sandboxInstance(),
    rateAllowed:async input=>enabled()&&(await d.rateAllowed(input))===true,
    resolveAccount:async credentialHash=>enabled()?resolveMiniAnnotationAccount(db,credentialHash):null,
    servicesFor(binding){
      return {
        append:{lockedAuthority:authority(binding,'append'),lockedPhotos:miniReportLockedPhotos(d.keys)},
        ingest:{enabled:enabled(),sandboxInstance:d.sandboxInstance(),keyVersion:d.keyVersion,
          keys:d.keys,lockedAuthority:authority(binding,'upload')},
        history:{enabled:enabled(),sandboxInstance:d.sandboxInstance(),lockedHistoryAuthority:separate(binding,'history')},
        access:{enabled:enabled(),sandboxInstance:d.sandboxInstance(),keys:d.keys,
          lockedPhotoAuthority:(q,target,action)=>separate(binding,action)(q,target)},
      };
    },
    async uploadPreflight(input){
      const {reportId,...binding}=input;
      if(!enabled()||!id.safeParse(reportId).success)return false;
      const target={actorId:binding.ownerId,reportOwnerId:binding.ownerId,reportId};
      return db.tx(async q=>{
        const provider=authority(binding,'upload');
        const a=await provider(q,target);if(!a)return false;
        const row=await q.one<ReportRow>(`select owner_id,id::text as id,payload::text as payload_text,
          garage_vehicle_id::text as garage_vehicle_id,garage_trailer_id::text as garage_trailer_id,
          diagnostic_order_id::text as diagnostic_order_id from mini_private_reports
          where owner_id=$1 and id=$2::uuid for update`,[target.reportOwnerId,target.reportId]);
        if(!row||!reportDigest(row,a))return false;
        const final=await provider(q,target);
        return !!final&&sameGrant(a,final)&&enabled();
      });
    },
    processPhoto:async(bytes,mime)=>enabled()?d.processPhoto(bytes,mime):null,
  };
}
// Explicit host call only. No registration from imports or environment flag
// alone. A false gate leaves the existing router unchanged.
export function registerMiniAnnotationPilot(r:Router,db:Db,d:MiniAnnotationCompositionDependencies):boolean{
  const options=composeMiniAnnotationPilot(db,d);
  if(!options.enabled())return false;
  registerMiniReportAnnotationRoutes(r,db,options);
  return true;
}
