type Scope='mine'|'admin_queue';
type Capability={enabled:false}|{enabled:true;admin:boolean;sla:boolean};
type QueueItem={caseId:string;number:number;priority:number;createdAt:string;generation:string;assignmentId:string|null;assignedAt:string|null};
export type StaffQueue={scope:Scope;coverage:'registered_disputes_only';items:QueueItem[];truncated:boolean};
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const event=(x:unknown):x is string=>typeof x==='string'&&/^(0|[1-9][0-9]{0,18})$/.test(x);
const instant=(x:unknown):x is string=>typeof x==='string'&&x.length<=40&&Number.isFinite(Date.parse(x));
const fail=():never=>{throw Error('Некорректная рабочая очередь');};
export function decodeStaffCapability(v:unknown):Capability{
  if(!obj(v))return fail();
  if(v.enabled===false&&Object.keys(v).length===1)return {enabled:false};
  if(v.enabled!==true||typeof v.admin!=='boolean'||typeof v.sla!=='boolean'||(!v.admin&&v.sla))return fail();
  return {enabled:true,admin:v.admin,sla:v.sla};
}
export function decodeStaffQueue(v:unknown,scope:Scope):StaffQueue{
  if(!obj(v)||v.scope!==scope||v.coverage!=='registered_disputes_only'||typeof v.truncated!=='boolean'||!Array.isArray(v.items)||v.items.length>100)return fail();
  const ids=new Set<string>(),items:QueueItem[]=[];
  for(const x of v.items){
    if(!obj(x)||!uuid(x.caseId)||ids.has(x.caseId)||typeof x.number!=='number'||!Number.isSafeInteger(x.number)||x.number<1||
      typeof x.priority!=='number'||![1,2,3].includes(x.priority)||!instant(x.createdAt)||!event(x.generation)||
      (x.assignmentId!==null&&(!event(x.assignmentId)||x.assignmentId==='0'))||
      (x.assignedAt!==null&&!instant(x.assignedAt))||(x.assignmentId===null)!==(x.assignedAt===null)||
      (scope==='mine'&&x.assignmentId===null))return fail();
    ids.add(x.caseId);
    items.push({caseId:x.caseId,number:x.number,priority:x.priority,createdAt:x.createdAt,generation:x.generation,
      assignmentId:x.assignmentId as string|null,assignedAt:x.assignedAt as string|null});
  }
  return {scope,coverage:'registered_disputes_only',items,truncated:v.truncated};
}
