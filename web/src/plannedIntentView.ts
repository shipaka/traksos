export type PlannedSpan={startsAt:string;endsAt:string};
export type PlannedState='awaiting_owner'|'owner_allowed'|'awaiting_performer'|'performer_selected'|'negotiation_cancelled'|'rejected';
export type PlannedIntentView={
 id:string;vehicle:{id:string;brand:string;model:string|null};service:string;version:number;
 ownerDecision:'awaiting_owner'|'owner_allowed'|'rejected';state:PlannedState;requested:PlannedSpan;
 proposal:(PlannedSpan&{status:'proposed'|'selected'|'cancelled';version:number})|null;
 expired:boolean;confirmed:false;orderCreated:false;
};
export type PlannedList={timezone:'Europe/Moscow';from:string;to:string;items:PlannedIntentView[];truncated:boolean};
export const plannedId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const states:Record<PlannedState,string>={
 awaiting_owner:'Ожидает решения владельца',owner_allowed:'Владелец разрешил обращение',
 awaiting_performer:'Ожидает предложения исполнителя',performer_selected:'Исполнитель предложил время',
 negotiation_cancelled:'Согласование отменено',rejected:'Отклонено владельцем',
};
const services=new Set(['electric','diag','air','autonomy','tyre','hydraulics','tow']);
function obj(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==='object'&&!Array.isArray(v);}
function positive(v:unknown){return typeof v==='number'&&Number.isSafeInteger(v)&&v>0;}
function instant(v:unknown):v is string{
 return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
}
function span(v:unknown):v is PlannedSpan{
 return obj(v)&&instant(v.startsAt)&&instant(v.endsAt)&&Date.parse(v.startsAt)<Date.parse(v.endsAt);
}
export function parsePlannedIntent(v:unknown):PlannedIntentView|null{
 if(!obj(v)||typeof v.id!=='string'||!plannedId.test(v.id)||!obj(v.vehicle)||
 typeof v.vehicle.id!=='string'||!plannedId.test(v.vehicle.id)||typeof v.vehicle.brand!=='string'||
 !(v.vehicle.model===null||typeof v.vehicle.model==='string')||typeof v.service!=='string'||!services.has(v.service)||
 !positive(v.version)||typeof v.state!=='string'||!Object.hasOwn(states,v.state)||
 !['awaiting_owner','owner_allowed','rejected'].includes(String(v.ownerDecision))||!span(v.requested)||
 typeof v.expired!=='boolean'||v.confirmed!==false||v.orderCreated!==false)return null;
 const p=v.proposal;
 if(p!==null&&(!obj(p)||!span(p)||!positive(p.version)||!['proposed','selected','cancelled'].includes(String(p.status))))return null;
 const expected=p===null?v.ownerDecision:
 p.status==='cancelled'?'negotiation_cancelled':p.status==='selected'?'performer_selected':'awaiting_performer';
 if(expected!==v.state||(p!==null&&v.ownerDecision!=='owner_allowed'))return null;
 // Whitelist the public shape; do not retain unexpected response fields.
 return {id:v.id,vehicle:{id:v.vehicle.id,brand:v.vehicle.brand,model:v.vehicle.model as string|null},
 service:v.service,version:v.version as number,state:v.state as PlannedState,ownerDecision:v.ownerDecision as PlannedIntentView['ownerDecision'],
 requested:{startsAt:v.requested.startsAt,endsAt:v.requested.endsAt},
 proposal:p===null?null:{status:p.status as 'proposed'|'selected'|'cancelled',version:p.version as number,startsAt:p.startsAt as string,endsAt:p.endsAt as string},
 expired:v.expired,confirmed:false,orderCreated:false};
}
export function parsePlannedList(v:unknown,from:string,to:string):PlannedList|null{
 if(!obj(v)||v.timezone!=='Europe/Moscow'||v.from!==from||v.to!==to||typeof v.truncated!=='boolean'||!Array.isArray(v.items)||v.items.length>100)return null;
 const items:PlannedIntentView[]=[],seen=new Set<string>();
 for(const raw of v.items){const x=parsePlannedIntent(raw);if(!x||seen.has(x.id))return null;seen.add(x.id);items.push(x);}
 return {timezone:'Europe/Moscow',from,to,items,truncated:v.truncated};
}
export function plannedStatus(v:PlannedIntentView){
 return states[v.state]+(v.expired&&v.state!=='rejected'&&v.state!=='negotiation_cancelled'?' · время истекло':'');
}
export function plannedSpanLabel(v:PlannedSpan){
 const fmt=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'});
 return fmt.format(new Date(v.startsAt))+' — '+fmt.format(new Date(v.endsAt))+' (МСК)';
}
