import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {parse,forbidden,type AuthedCtx,type Router} from './router.ts';
import {createInsuranceGroupDraft} from '../services/insuranceGroupDrafts.ts';
import {createInsuranceGroupItem} from '../services/insuranceGroupItems.ts';
import {readInsuranceGroup} from '../services/insuranceGroupRead.ts';
import {insuranceGroupCapability,listInsuranceGroups} from '../services/insuranceGroupRecovery.ts';

type ItemInput=Parameters<typeof createInsuranceGroupItem>[4];
type Options={
  enabled?:boolean;
  maxVehicles?:number;
  /** Must be the same validated manual insurance input as the existing
   * individual request route, with server-generated consentAt excluded. */
  parseManualInsurance:(value:unknown)=>Omit<ItemInput,'comment'>;
  /** Existing live notification only; no provider submission here. */
  notifyCreated:(event:{ownerId:string;agentId:string;vehicleId:string;requestId:string})=>void|Promise<void>;
};
const id=z.string().uuid().transform(v=>v.toLowerCase());

/** Registers only isolated routes. No mounting or enabling by default.
 * Caller must preserve the app's ordinary authenticated routing/middleware. */
export function registerInsuranceGroupRoutes(r:Router,db:Db,options:Options){
  const max=options.maxVehicles;
  if(options.enabled!==true||db.driver!=='pg')return false;
  if(typeof max!=='number'||!Number.isSafeInteger(max)||max<1)
    throw new Error('insurance_group_limit_required');
  const draft=z.object({retryKey:id,vehicleIds:z.array(id).min(1).max(max)}).strict();
  const item=z.object({comment:z.string().max(2000).optional(),
    insurance:z.object({agentId:id,consentToPartner:z.literal(true),details:z.unknown()}).strict()
  }).strict();
  const owner=(c:AuthedCtx)=>{
    if(!c.user||c.user.status!=='active'||c.user.owner_id!==null||
      !c.user.roles.includes('client')||c.user.roles.includes('driver'))
      throw forbidden('Групповая заявка доступна владельцу автопарка');
  };
  r.get('/api/insurance/group-capability',true,(c:AuthedCtx)=>
    insuranceGroupCapability(db,c.user,max));
  r.get('/api/insurance/groups',true,async(c:AuthedCtx)=>{
    owner(c);
    const cursors=c.query.getAll('before');
    const before=parse(z.array(id).max(1),cursors)[0]??null;
    return listInsuranceGroups(db,c.user,before);
  });
  r.post('/api/insurance/groups',true,async(c:AuthedCtx)=>{
    owner(c);
    const b=parse(draft,c.body);
    return createInsuranceGroupDraft(db,c.user,b.retryKey,b.vehicleIds,max);
  });
  r.get('/api/insurance/groups/:groupId',true,async(c:AuthedCtx)=>{
    owner(c);
    return readInsuranceGroup(db,c.user,parse(id,c.params.groupId));
  });
  r.post('/api/insurance/groups/:groupId/items/:vehicleId',true,async(c:AuthedCtx)=>{
    owner(c);
    const groupId=parse(id,c.params.groupId),vehicleId=parse(id,c.params.vehicleId);
    const b=parse(item,c.body);
    const validated=options.parseManualInsurance(b.insurance);
    const result=await createInsuranceGroupItem(db,c.user,groupId,vehicleId,{...validated,comment:b.comment});
    if(result.replayed)return {...result,notification:'not_repeated' as const};
    // Durable creation has already committed. A live notification error must
    // not turn a successful request into a failed create or trigger a duplicate.
    try{
      await options.notifyCreated({ownerId:c.user.id,agentId:validated.agentId,vehicleId,requestId:result.requestId});
      return {...result,notification:'dispatched' as const};
    }catch{
      return {...result,notification:'unknown' as const};
    }
  });
  return true;
}
