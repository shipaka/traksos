import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,type Router,type AuthedCtx} from './router.ts';
import {bindDefectDeadlineSession} from '../services/fleetDefectDeadlineSession.ts';
import {FleetDefectDeadlineGrantStore,type DefectReadGrantApproval} from '../services/fleetDefectDeadlineGrantStore.ts';
const id=z.string().uuid().regex(/^[a-f0-9-]+$/);
const issue=z.object({expectedGrantId:id.nullable(),expectedCohortStamp:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
type Change={organizationId:string;grantId:string;ownerId:string};
// Host resolves affected recipient from the canonical grant and emits only
// fleet_staff invalidation to that owner/employee, never a global broadcast.
export type DefectGrantNotify=(change:Change)=>Promise<void>;
export async function settleDefectGrantNotification(notify:DefectGrantNotify,change:Change):Promise<'requested'|'unconfirmed'>{
  try{await notify(change);return 'requested';}catch{return 'unconfirmed';}
}
export function registerFleetDefectDeadlineGrantManagement(router:Router,db:Db,options:{
  enabled?:boolean;nonproduction?:boolean;deadlineRegistered?:boolean;approval?:DefectReadGrantApproval;notify?:DefectGrantNotify;
}={}){
  if(options.enabled!==true||options.nonproduction!==true||options.deadlineRegistered!==true||
    db.driver!=='pg'||!options.approval||!options.notify)return false;
  const store=new FleetDefectDeadlineGrantStore(db,options.approval),notify=options.notify;
  const root='/api/fleet/organizations/:organizationId/defect-read-grants';
  const actor=(c:AuthedCtx)=>bindDefectDeadlineSession(c.user,c.headers?.authorization);
  const scope=(c:AuthedCtx)=>{
    if([...c.query.keys()].length)throw bad('invalid_defect_grant_query');
    const p=z.object({organizationId:id}).safeParse(c.params);
    if(!p.success)throw bad('invalid_defect_grant_scope');return p.data;
  };
  router.get(root+'/members/:membershipId',true,async(c:AuthedCtx)=>
    store.preview(actor(c),{...scope(c),membershipId:c.params.membershipId}));
  router.post(root+'/members/:membershipId',true,async(c:AuthedCtx)=>{
    const org=scope(c),p=issue.safeParse(c.body);
    if(!p.success)throw bad('invalid_defect_grant_confirmation');
    const a=actor(c),result=await store.issue(a,{...org,membershipId:c.params.membershipId,...p.data});
    // Known committed result remains successful even if the live event fails.
    const notification=await settleDefectGrantNotification(notify,{...org,grantId:result.grantId,ownerId:a.id});
    return {...result,notification};
  });
  router.post(root+'/:grantId/revoke',true,async(c:AuthedCtx)=>{
    const org=scope(c);
    if(!z.object({}).strict().safeParse(c.body).success)throw bad('invalid_defect_grant_revocation');
    const a=actor(c),result=await store.revoke(a,{...org,grantId:c.params.grantId});
    const notification=await settleDefectGrantNotification(notify,{...org,grantId:result.grantId,ownerId:a.id});
    return {...result,notification};
  });
  return true;
}
