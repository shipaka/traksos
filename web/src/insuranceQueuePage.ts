import { insuranceQueueGroup } from './insurancePresentation.ts';
export type QueueFilter='action'|'active'|'all'|'closed';
export type InsuranceQueueItem={id:string;kind:'insurance';status:string;insurance_stage:string|null;brand:string|null;model:string|null;plate:string|null;comment:string|null;staff_note:string|null;policy_expires_on:string|null;created_at:string;updated_at:string};
export type InsuranceQueuePage={active:number;history:number;action:number;working:number;newRequests:number;issued:number;stages:Record<string,number>;items:InsuranceQueueItem[];page:number;pageSize:number};
const isCount=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const nullableText=(v:unknown):v is string|null=>v===null||typeof v==='string';
const statuses=['submitted','in_review','need_documents','sent_to_partner','completed','rejected','cancelled'];
export function insuranceQueuePath(filter:QueueFilter,page:number,search:string):string {
  const view=filter==='active'?'working':filter==='closed'?'history':filter;
  return '/api/insurer/requests/page?'+new URLSearchParams({view,page:String(page),q:search.trim()}).toString();
}
export function queueCount(data:InsuranceQueuePage,filter:QueueFilter):number {
  return filter==='action'?data.action:filter==='active'?data.working:filter==='closed'?data.history:data.active+data.history;
}
export function decodeInsuranceQueuePage(value:unknown,filter:QueueFilter,page:number):InsuranceQueuePage {
  const fail=()=>{throw new Error('Некорректный ответ страхового реестра');};
  if(!record(value))return fail();
  const {active,history,action,working,newRequests,issued,stages,items,pageSize}=value;
  if(!isCount(active)||!isCount(history)||!isCount(action)||!isCount(working)||!isCount(newRequests)||!isCount(issued)
    ||action+working!==active||newRequests>action||issued>active+history||value.page!==page||pageSize!==30
    ||!record(stages)||!Object.values(stages).every(isCount)||Object.values(stages).reduce<number>((sum,n)=>sum+Number(n),0)!==active
    ||!Array.isArray(items))return fail();
  const count=filter==='action'?action:filter==='active'?working:filter==='closed'?history:active+history;
  if(items.length!==Math.min(30,Math.max(0,count-(page-1)*30)))return fail();
  const seen=new Set<string>();
  for(const item of items){
    if(!record(item)||typeof item.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.id)
      ||seen.has(item.id)||item.kind!=='insurance'||typeof item.status!=='string'||!statuses.includes(item.status)
      ||!nullableText(item.insurance_stage)||!['brand','model','plate','comment','staff_note','policy_expires_on'].every(k=>nullableText(item[k]))
      ||typeof item.created_at!=='string'||!Number.isFinite(Date.parse(item.created_at))
      ||typeof item.updated_at!=='string'||!Number.isFinite(Date.parse(item.updated_at)))return fail();
    if(filter!=='all'&&insuranceQueueGroup(item.insurance_stage,item.status)!==filter)return fail();
    seen.add(item.id);
  }
  return value as unknown as InsuranceQueuePage;
}

export type VehicleServiceDirection='insurance'|'inspection';
export type AdminQueueView='active'|'history';
export type AdminVehicleQueueItem=Omit<InsuranceQueueItem,'kind'>&{kind:VehicleServiceDirection;assigned_to:string|null;has_partner_accrual:boolean};
export type AdminVehicleQueuePage={active:number;history:number;items:AdminVehicleQueueItem[];page:number;pageSize:number};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function adminVehicleQueuePath(kind:VehicleServiceDirection,view:AdminQueueView,page:number,search:string):string {
  return '/api/admin/vehicle-service-requests/page?'+new URLSearchParams({kind,view,page:String(page),q:search.trim()}).toString();
}
export function decodeAdminVehicleQueuePage(value:unknown,kind:VehicleServiceDirection,view:AdminQueueView,page:number):AdminVehicleQueuePage {
  const fail=()=>{throw new Error('Некорректный ответ реестра заявок');};
  if(!record(value))return fail();
  const {active,history,items,pageSize}=value;
  if(!isCount(active)||!isCount(history)||value.page!==page||pageSize!==30||!Array.isArray(items))return fail();
  const count=view==='active'?active:history;
  if(items.length!==Math.min(30,Math.max(0,count-(page-1)*30)))return fail();
  const seen=new Set<string>(), projected:AdminVehicleQueueItem[]=[];
  for(const item of items){
    if(!record(item)||!uuid(item.id)||seen.has(item.id)||item.kind!==kind||typeof item.status!=='string'||!statuses.includes(item.status)
      ||(insuranceQueueGroup(null,item.status)==='closed')!==(view==='history')
      ||!nullableText(item.insurance_stage)||!nullableText(item.brand)||!nullableText(item.model)||!nullableText(item.plate)
      ||!nullableText(item.comment)||!nullableText(item.staff_note)||!nullableText(item.policy_expires_on)
      ||(item.assigned_to!==null&&!uuid(item.assigned_to))||typeof item.has_partner_accrual!=='boolean'
      ||typeof item.created_at!=='string'||!Number.isFinite(Date.parse(item.created_at))
      ||typeof item.updated_at!=='string'||!Number.isFinite(Date.parse(item.updated_at)))return fail();
    seen.add(item.id);
    // Keep only fields consumed by the existing administrative cards.
    projected.push({id:item.id,kind,status:item.status,insurance_stage:item.insurance_stage,
      brand:item.brand,model:item.model,plate:item.plate,comment:item.comment,staff_note:item.staff_note,
      policy_expires_on:item.policy_expires_on,created_at:item.created_at,updated_at:item.updated_at,
      assigned_to:item.assigned_to,has_partner_accrual:item.has_partner_accrual});
  }
  return {active,history,items:projected,page,pageSize};
}
