/** Strict role-specific view and command model. The personal account role
 * never proves technical access. Only the server-issued current scope does. */
export type MechanicView={
  orderId:string;scopeEpoch:string;viewer:'owner'|'mechanic';state:'empty'|'pending'|'accepted'|'expired';
  contactId:string|null;assignmentId:string|null;revision:0|1|2;expiresAt:number|null;
  candidates:{contactId:string;name:string}[];canPropose:boolean;canAccept:boolean;canRevoke:boolean;
};
export type MechanicInboxItem={orderNumber:string;view:MechanicView};
export type MechanicAction='propose'|'accept'|'revoke';
type Common={orderId:string;scopeEpoch:string;contactId:string;assignmentId:string;requestId:string;role:'mechanic'};
export type MechanicCommand=Common&({action:'propose';expectedRevision:0;expiresAt:number}|
  {action:'accept';expectedRevision:1}|{action:'revoke';expectedRevision:1|2});
const keys=['orderId','scopeEpoch','viewer','state','contactId','assignmentId','revision','expiresAt','candidates','canPropose','canAccept','canRevoke'];
export const mechanicId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8_640_000_000_000_000;
const object=(v:unknown,k:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===k.length&&k.every(x=>Object.prototype.hasOwnProperty.call(v,x));
export function parseMechanicView(raw:unknown,actorId:string,orderId?:string):MechanicView|null{
  if(!mechanicId(actorId)||!object(raw,keys))return null;
  const v=raw;
  if(!mechanicId(v.orderId)||orderId!==undefined&&v.orderId!==orderId||
    typeof v.scopeEpoch!=='string'||!/^mechanic-v1:[a-f0-9]{64}$/.test(v.scopeEpoch)||
    (v.viewer!=='owner'&&v.viewer!=='mechanic')||typeof v.canPropose!=='boolean'||
    typeof v.canAccept!=='boolean'||typeof v.canRevoke!=='boolean'||!Array.isArray(v.candidates)||v.candidates.length>20)return null;
  const seen=new Set<string>();
  for(const c of v.candidates){
    if(!object(c,['contactId','name'])||!mechanicId(c.contactId)||c.contactId===actorId||
      typeof c.name!=='string'||!c.name.trim()||c.name.length>100||/[\u0000-\u001f\u007f]/.test(c.name)||seen.has(c.contactId))return null;
    seen.add(c.contactId);
  }
  if(v.state==='empty'){
    if(v.viewer!=='owner'||v.contactId!==null||v.assignmentId!==null||v.revision!==0||v.expiresAt!==null||
      v.canPropose!==(v.candidates.length>0)||v.canAccept||v.canRevoke)return null;
  }else{
    if(!['pending','accepted','expired'].includes(String(v.state))||!mechanicId(v.contactId)||
      !mechanicId(v.assignmentId)||!time(v.expiresAt)||v.canPropose||!v.canRevoke||
      (v.state==='pending'?v.revision!==1:v.state==='accepted'?v.revision!==2:v.revision!==1&&v.revision!==2))return null;
    if(v.viewer==='mechanic'){
      if(v.contactId!==actorId||v.candidates.length!==0||v.canAccept!==(v.state==='pending'))return null;
    }else if(v.contactId===actorId||v.candidates.length!==1||!seen.has(v.contactId)||v.canAccept)return null;
  }
  return structuredClone(v) as MechanicView;
}
export function parseMechanicInbox(raw:unknown,actorId:string):MechanicInboxItem[]|null{
  if(!object(raw,['items'])||!Array.isArray(raw.items)||raw.items.length>25)return null;
  const out:MechanicInboxItem[]=[],seen=new Set<string>();
  for(const item of raw.items){
    if(!object(item,['orderNumber','view'])||typeof item.orderNumber!=='string'||!/^[1-9][0-9]{0,18}$/.test(item.orderNumber))return null;
    const v=parseMechanicView(item.view,actorId);
    if(!v||v.viewer!=='mechanic'||v.state==='empty'||seen.has(v.orderId))return null;
    seen.add(v.orderId);out.push({orderNumber:item.orderNumber,view:v});
  }
  return out;
}
export const mechanicDurations=[1,24,168] as const;
export type MechanicDuration=typeof mechanicDurations[number];
export function buildMechanicCommand(v:MechanicView,action:MechanicAction,target:string|null,now:number,
  duration:MechanicDuration,newId:()=>string):MechanicCommand|null{
  if(!time(now)||!mechanicDurations.includes(duration))return null;
  let contactId=v.contactId;
  if(action==='propose'){
    if(v.viewer!=='owner'||v.state!=='empty'||v.revision!==0||!v.canPropose||
      !v.candidates.some(c=>c.contactId===target))return null;
    contactId=target;
  }else if(action==='accept'){
    if(v.viewer!=='mechanic'||v.state!=='pending'||v.revision!==1||!v.canAccept||!v.expiresAt||v.expiresAt<=now)return null;
  }else if(action==='revoke'){
    if(!v.canRevoke||!v.assignmentId||(v.revision!==1&&v.revision!==2))return null;
  }else return null;
  const assignmentId=action==='propose'?newId():v.assignmentId,requestId=newId();
  if(!mechanicId(contactId)||!mechanicId(assignmentId)||!mechanicId(requestId)||assignmentId===requestId)return null;
  const common={orderId:v.orderId,scopeEpoch:v.scopeEpoch,contactId,assignmentId,requestId,role:'mechanic' as const};
  if(action==='propose'){
    const expiresAt=now+duration*3600000;
    return time(expiresAt)?{...common,action,expectedRevision:0,expiresAt}:null;
  }
  return action==='accept'?{...common,action,expectedRevision:1}:
    {...common,action,expectedRevision:v.revision===1?1:2};
}
export function sameMechanicRetryScope(v:MechanicView,c:MechanicCommand){
  if(v.orderId!==c.orderId||v.scopeEpoch!==c.scopeEpoch||
    (c.action==='propose'?v.viewer!=='owner':c.action==='accept'?v.viewer!=='mechanic':false))return false;
  return v.assignmentId===c.assignmentId&&v.contactId===c.contactId||
    v.viewer==='owner'&&v.assignmentId===null&&v.candidates.some(x=>x.contactId===c.contactId);
}
export function matchesMechanicReceipt(raw:unknown,c:MechanicCommand){
  return object(raw,['assignmentId','requestId','recordedAction','recordedRevision'])&&
    raw.assignmentId===c.assignmentId&&raw.requestId===c.requestId&&
    raw.recordedAction===c.action&&raw.recordedRevision===c.expectedRevision+1;
}
export const mechanicEndpoint=(orderId:string)=>'/api/orders/'+encodeURIComponent(orderId)+'/contact-mechanic';
export const mechanicInboxEndpoint='/api/me/contact-mechanic-invitations';
export function mechanicStateLabel(v:MechanicView){
  return {empty:'Механик не назначен',pending:'Ожидает согласия механика',accepted:'Согласие подтверждено',expired:'Срок согласия истёк'}[v.state];
}
