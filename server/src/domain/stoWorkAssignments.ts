// P9-12: planned allocation of an existing account to an existing STO booking.
// No role, certification, attendance, payroll or permission is created here.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const workKinds=['electric','air','engine','gearbox','brakes','chassis','tires','hydraulics','ecu','heater','other'] as const;
export type WorkKind=typeof workKinds[number];
export type WorkScope={organizationId:string;centerId:string;periodId:string};
export type WorkPlan=WorkScope&{requestId:string;bookingId:string;workerId:string;kind:WorkKind;from:string;until:string};
export type WorkCancel=WorkScope&{assignmentId:string;reason:string};
const invalid=()=>{throw new Error('Invalid work assignment');};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const id=(x:unknown):string=>typeof x==='string'&&uuid.test(x)?x:invalid();
const iso=(x:unknown):string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x?x:invalid();
function scope(x:Record<string,unknown>):WorkScope{
  return {organizationId:id(x.organizationId),centerId:id(x.centerId),periodId:id(x.periodId)};
}
function exact(x:Record<string,unknown>,keys:string[]){
  if(Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))invalid();
}
export function parseWorkPlan(input:unknown):WorkPlan{
  if(!object(input))return invalid();
  exact(input,['organizationId','centerId','periodId','requestId','bookingId','workerId','kind','from','until']);
  const from=iso(input.from),until=iso(input.until);
  if(Date.parse(until)<=Date.parse(from)||Date.parse(until)-Date.parse(from)>24*3600000||
    typeof input.kind!=='string'||!workKinds.includes(input.kind as WorkKind))return invalid();
  return {...scope(input),requestId:id(input.requestId),bookingId:id(input.bookingId),
    workerId:id(input.workerId),kind:input.kind as WorkKind,from,until};
}
export function parseWorkCancel(input:unknown):WorkCancel{
  if(!object(input))return invalid();
  exact(input,['organizationId','centerId','periodId','assignmentId','reason']);
  if(typeof input.reason!=='string'||!input.reason.trim()||input.reason.trim().length>500)return invalid();
  return {...scope(input),assignmentId:id(input.assignmentId),reason:input.reason.trim()};
}
export type WorkerAuthority={organizationId:string;centerId:string;periodId:string;workerId:string;
  membershipId:string;from:Date;until:Date|null;kinds:readonly WorkKind[]};
export function coversWorkPlan(plan:WorkPlan,grant:WorkerAuthority):boolean{
  return grant.organizationId===plan.organizationId&&grant.centerId===plan.centerId&&grant.periodId===plan.periodId&&
    grant.workerId===plan.workerId&&uuid.test(grant.membershipId)&&grant.from instanceof Date&&
    Number.isFinite(grant.from.getTime())&&grant.from.getTime()<=Date.parse(plan.from)&&
    (grant.until===null||(grant.until instanceof Date&&Number.isFinite(grant.until.getTime())&&
      grant.until.getTime()>=Date.parse(plan.until)))&&Array.isArray(grant.kinds)&&grant.kinds.includes(plan.kind);
}
export function sameWorkPlan(a:WorkPlan,b:WorkPlan):boolean{
  return a.organizationId===b.organizationId&&a.centerId===b.centerId&&a.periodId===b.periodId&&
    a.requestId===b.requestId&&a.bookingId===b.bookingId&&a.workerId===b.workerId&&a.kind===b.kind&&
    a.from===b.from&&a.until===b.until;
}
