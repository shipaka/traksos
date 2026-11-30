import type {Db} from '../db/index.ts';
import {bad,forbidden,type AuthUser} from '../http/router.ts';
import {evaluateDisputeSla,validateDisputeSlaPolicy,type DisputeSlaPolicy,type DisputeSlaInput} from '../domain/ownerDisputeSla.ts';

const LIMIT=200;
type Row={caseId:string;generation:string;priority:number;openedAt:Date;effectiveAssigneeId:string|null;asOf:Date};
/** Admin-only observation of the existing dispute register. No task mutation,
 * automatic notification, bank action, or additional role. Policy is injected
 * by trusted composition and not chosen by the HTTP caller. */
export async function readDisputeSla(db:Db,actor:AuthUser,policy?:DisputeSlaPolicy,limit=LIMIT){
  if(actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  if(db.driver!=='pg')throw bad('unsupported_driver','Контроль сроков доступен только в PostgreSQL');
  if(!Number.isInteger(limit)||limit<1||limit>LIMIT)throw bad('invalid_limit','Лимит от 1 до 200');
  return db.tx(async q=>{
    const live=await q.one("select id from users where id=$1 and status='active' and deleted_at is null and 'admin'=any(roles) and admin_preview_until is null for share",[actor.id]);
    if(!live)throw forbidden();
    if(!policy)return {coverage:'unavailable' as const,policyVersion:null,asOf:null,items:[],truncated:false,invalidRows:0};
    validateDisputeSlaPolicy(policy);
    const rows=await q.query<Row>(`
      select c.id::text as "caseId",coalesce(g.id::text,'0') as generation,c.priority,
        coalesce(g.created_at,c.created_at) as "openedAt",u.id::text as "effectiveAssigneeId",
        statement_timestamp() as "asOf"
      from mod_cases c
      left join lateral (select id,created_at from audit_log where action='mod.reopen' and target=c.id::text
        order by id desc limit 1) g on true
      left join lateral (select data->>'assigneeId' as assignee from audit_log
        where action='owner.dispute.assignment.v1' and target=c.id::text
          and data->>'generation'=coalesce(g.id::text,'0') order by id desc limit 1) a on true
      left join users u on u.id::text=a.assignee and u.status='active' and u.deleted_at is null
        and u.roles && array['admin','moderator']::text[] and u.admin_preview_until is null
      where c.kind='dispute' and c.status='open'
      order by coalesce(g.created_at,c.created_at),c.id limit $1`,[limit+1]);
    // Empty source still has a server clock; no false claim of external coverage.
    const clock=rows[0]?.asOf??(await q.one<{asOf:Date}>('select statement_timestamp() as "asOf"'))!.asOf;
    const asOf=new Date(clock).getTime(),items:ReturnType<typeof evaluateDisputeSla>[]=[];
    let invalidRows=0;
    for(const row of rows.slice(0,limit)){
      const input:DisputeSlaInput={caseId:row.caseId,generation:row.generation,priority:row.priority,
        openedAt:new Date(row.openedAt).getTime(),effectiveAssigneeId:row.effectiveAssigneeId};
      try{items.push(evaluateDisputeSla(input,policy,asOf));}catch{invalidRows++;}
    }
    const truncated=rows.length>limit;
    // Oldest bounded scan, not a global priority/deadline ranking.
    items.sort((a,b)=>Number(b.signals.some(s=>s.kind==='escalation'))-Number(a.signals.some(s=>s.kind==='escalation'))||
      a.dueAt-b.dueAt||a.priority-b.priority||a.caseId.localeCompare(b.caseId));
    return {coverage:truncated||invalidRows?'partial' as const:'registered_disputes_only' as const,
      policyVersion:policy.version,asOf,items,truncated,invalidRows};
  });
}
