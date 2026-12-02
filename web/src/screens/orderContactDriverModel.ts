/** Contact UI consumes only a narrow server-authorized view. Never infer
 * authorization from general order visibility, a role or previous local state. */
export type ContactView={
  orderId:string;scopeEpoch:string;contactId:string;viewer:'owner'|'driver';
  state:'empty'|'pending'|'accepted'|'expired';assignmentId:string|null;revision:0|1|2;
  expiresAt:number|null;canPropose:boolean;canAccept:boolean;canRevoke:boolean;
};
export type ContactInboxItem={orderNumber:string;view:ContactView};
export type ContactAction='propose'|'accept'|'revoke';
type Common={orderId:string;scopeEpoch:string;contactId:string;assignmentId:string;requestId:string;role:'driver'};
export type ContactCommand=Common&(
  {action:'propose';expectedRevision:0;expiresAt:number}|
  {action:'accept';expectedRevision:1}|
  {action:'revoke';expectedRevision:1|2});
const viewKeys=['orderId','scopeEpoch','contactId','viewer','state','assignmentId','revision','expiresAt','canPropose','canAccept','canRevoke'] as const;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8_640_000_000_000_000;
function object(v:unknown,keys:readonly string[]):v is Record<string,unknown>{
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&
    keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
}
export function parseContactView(raw:unknown,actorId:string,orderId?:string):ContactView|null{
  if(!id(actorId)||!object(raw,viewKeys))return null;
  const v=raw;
  if(!id(v.orderId)||orderId!==undefined&&v.orderId!==orderId||!id(v.contactId)||
    typeof v.scopeEpoch!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(v.scopeEpoch)||
    (v.viewer==='driver'?v.contactId!==actorId:v.viewer!=='owner'||v.contactId===actorId)||
    typeof v.canPropose!=='boolean'||typeof v.canAccept!=='boolean'||typeof v.canRevoke!=='boolean')return null;
  if(v.state==='empty'){
    if(v.viewer!=='owner'||v.assignmentId!==null||v.revision!==0||v.expiresAt!==null||
      !v.canPropose||v.canAccept||v.canRevoke)return null;
  }else{
    if(!['pending','accepted','expired'].includes(String(v.state))||!id(v.assignmentId)||!time(v.expiresAt)||
      v.canPropose||!v.canRevoke||v.canAccept!==(v.viewer==='driver'&&v.state==='pending')||
      (v.state==='pending'?v.revision!==1:v.state==='accepted'?v.revision!==2:v.revision!==1&&v.revision!==2))return null;
  }
  return {...v} as ContactView;
}
export function parseContactInbox(raw:unknown,actorId:string):ContactInboxItem[]|null{
  if(!object(raw,['items'])||!Array.isArray(raw.items)||raw.items.length>25)return null;
  const seen=new Set<string>(),out:ContactInboxItem[]=[];
  for(const item of raw.items){
    if(!object(item,['orderNumber','view'])||typeof item.orderNumber!=='string'||!/^[1-9][0-9]{0,18}$/.test(item.orderNumber))return null;
    const v=parseContactView(item.view,actorId);
    if(!v||v.viewer!=='driver'||v.state==='empty'||seen.has(v.orderId))return null;
    seen.add(v.orderId);out.push({orderNumber:item.orderNumber,view:v});
  }
  return out;
}
export const contactDurations=[1,24,168] as const;
export type ContactDuration=typeof contactDurations[number];
/** UI selection is advisory. T2 checks canonical time, revision and permissions.
 * A new request ID is created exactly once per deliberate action. */
export function buildContactCommand(v:ContactView,action:ContactAction,now:number,
  duration:ContactDuration,newId:()=>string):ContactCommand|null{
  if(!time(now)||!contactDurations.includes(duration))return null;
  if(action==='propose'){
    if(!v.canPropose||v.viewer!=='owner'||v.state!=='empty'||v.revision!==0||v.assignmentId!==null)return null;
  }else if(action==='accept'){
    if(!v.canAccept||v.viewer!=='driver'||v.state!=='pending'||v.revision!==1||!v.expiresAt||v.expiresAt<=now)return null;
  }else if(action==='revoke'){
    if(!v.canRevoke||!v.assignmentId||(v.revision!==1&&v.revision!==2))return null;
  }else return null;
  const assignmentId=action==='propose'?newId():v.assignmentId;
  const requestId=newId();
  if(!id(assignmentId)||!id(requestId)||assignmentId===requestId)return null;
  const common={orderId:v.orderId,scopeEpoch:v.scopeEpoch,contactId:v.contactId,assignmentId,requestId,role:'driver' as const};
  if(action==='propose'){
    const expiresAt=now+duration*3600000;
    return time(expiresAt)?{...common,action,expectedRevision:0,expiresAt}:null;
  }
  if(action==='accept')return {...common,action,expectedRevision:1};
  return {...common,action,expectedRevision:v.revision===1?1:2};
}
/** Never retry an uncertain operation using a different request ID or scope.
 * Even a changed revision can be a committed operation with a lost ACK. */
export function sameRetryScope(v:ContactView,c:ContactCommand):boolean{
  return v.orderId===c.orderId&&v.scopeEpoch===c.scopeEpoch&&v.contactId===c.contactId&&
    (c.action==='propose'?v.viewer==='owner':c.action==='accept'?v.viewer==='driver':true)&&
    (v.assignmentId===c.assignmentId||v.assignmentId===null&&v.viewer==='owner');
}
export function matchesContactReceipt(raw:unknown,c:ContactCommand):boolean{
  return object(raw,['assignmentId','requestId','recordedAction','recordedRevision'])&&
    raw.assignmentId===c.assignmentId&&raw.requestId===c.requestId&&
    raw.recordedAction===c.action&&raw.recordedRevision===c.expectedRevision+1;
}
export const contactEndpoint=(orderId:string)=>'/api/orders/'+encodeURIComponent(orderId)+'/contact-driver';
export const inboxEndpoint='/api/me/contact-driver-invitations';
export function contactStateLabel(v:ContactView){
  switch(v.state){
    case 'empty':return 'Контакт не назначен';
    case 'pending':return 'Ожидает согласия водителя';
    case 'accepted':return 'Согласие подтверждено';
    case 'expired':return 'Срок согласия истёк';
  }
}
