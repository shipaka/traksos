import type {StaffRole} from './platformStaffDirectoryQuery.ts';

export const staffHistoryActions=['platform.staff_invited','platform.staff_accepted','platform.staff_ended','platform.staff_invitation_expired'] as const;
export type StaffHistoryEvent={type:'invited'|'accepted'|'ended'|'expired';actor:'owner'|'employee';at:string};
export type StaffHistoryAssignment={id:string;issuer_id:string;subject_id:string;staff_role:StaffRole;accepted_at:Date|null;ended_at:Date|null;ended_by:string|null};
export type StaffHistoryAuditRow={action:string;actor_id:string|null;role:string|null;subject_id:string|null;created_at:Date};
export const staffHistoryLimit=20;
export function projectStaffHistory(a:StaffHistoryAssignment,rows:readonly StaffHistoryAuditRow[]){
  const events:StaffHistoryEvent[]=[];
  let valid=rows.length<=staffHistoryLimit;
  const seen=new Set<string>();
  for(const row of rows.slice(0,staffHistoryLimit)){
    const actor=row.actor_id===a.issuer_id?'owner':row.actor_id===a.subject_id?'employee':null;
    let type:StaffHistoryEvent['type']|null=null;
    if(row.action==='platform.staff_invited'&&actor==='owner')type='invited';
    if(row.action==='platform.staff_accepted'&&actor==='employee'&&a.accepted_at)type='accepted';
    if(row.action==='platform.staff_ended'&&a.ended_at&&row.actor_id===a.ended_by&&actor)type='ended';
    if(row.action==='platform.staff_invitation_expired'&&actor==='owner'&&a.ended_at&&!a.accepted_at&&a.ended_by===a.issuer_id)type='expired';
    if(!type||!actor||row.role!==a.staff_role||row.subject_id!==a.subject_id||
      !(row.created_at instanceof Date)||!Number.isFinite(row.created_at.getTime())||seen.has(type)){
      valid=false;continue;
    }
    seen.add(type);events.push({type,actor,at:row.created_at.toISOString()});
  }
  const expected=['invited',...(a.accepted_at?['accepted']:[]),...(a.ended_at?['terminal']:[])];
  const actual=events.map(e=>e.type==='ended'||e.type==='expired'?'terminal':e.type);
  const complete=valid&&expected.length===actual.length&&expected.every((e,i)=>e===actual[i]);
  return {assignmentId:a.id,role:a.staff_role,coverage:complete?'complete' as const:'partial' as const,events};
}
