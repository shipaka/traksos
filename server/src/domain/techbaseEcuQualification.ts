export type QualificationEvent={
  reviewer_id:string;revision:number;event_id:string;action:'grant'|'revoke';evidence_id:string|null;
  valid_until:Date|string|null;
};
export type QualificationStatus='never_granted'|'active'|'expired'|'revoked'|'invalid';
export const QUALIFICATION_MAX_DAYS=90; // provisional, owner approval required
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function qualificationStatus(e:QualificationEvent|null,now:Date):QualificationStatus{
  if(!e)return 'never_granted';
  if(!uuid.test(e.event_id)||!uuid.test(e.reviewer_id)||!Number.isSafeInteger(e.revision)||e.revision<1)return 'invalid';
  if(e.action==='revoke')return e.valid_until===null&&e.evidence_id===null?'revoked':'invalid';
  if(e.action!=='grant'||typeof e.evidence_id!=='string'||!e.evidence_id||e.valid_until===null)return 'invalid';
  const time=new Date(e.valid_until).getTime(),current=now.getTime();
  if(!Number.isFinite(time)||!Number.isFinite(current))return 'invalid';
  return time>current?'active':'expired';
}
export function qualificationReference(e:QualificationEvent|null,reviewerId:string,now:Date){
  if(!e||e.reviewer_id!==reviewerId||qualificationStatus(e,now)!=='active'||e.valid_until===null)return null;
  return {reviewerId,reference:e.event_id,validUntil:new Date(e.valid_until)};
}
export function qualificationGrantDeadline(requested:Date,evidenceDeadline:Date,now:Date):boolean{
  const until=requested.getTime(),evidence=evidenceDeadline.getTime(),start=now.getTime();
  return Number.isFinite(until)&&Number.isFinite(evidence)&&Number.isFinite(start)&&
    until>start&&until<=evidence&&until<=start+QUALIFICATION_MAX_DAYS*86400000;
}
