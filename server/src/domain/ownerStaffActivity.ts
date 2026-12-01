// #338: observed historical staff activity, not a personnel score.
export type StaffActivityWindow={startMs:number;endMs:number};
export type ReplyEvidence={ticketId:string;actorId:string|null;openedAt:number;replyAt:number;
  firstMessageAt:number|null;deadlineAt:number|null;selfReply:boolean};
export type DecisionEvidence={eventId:string;caseId:string;actorId:string|null;kind:'dispute'|'appeal'|'review';
  openedAt:number;decidedAt:number;previous:'initial'|'reopen'|'decision';next:'reopen'|'decision'|null;nextAt:number|null};
export type StaffActivityEvidence={replies:readonly ReplyEvidence[];decisions:readonly DecisionEvidence[];
  repliesTruncated:boolean;decisionsTruncated:boolean};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const stamp=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=8640000000000000;
const LIMIT=10000;
export function validateStaffActivityWindow(w:StaffActivityWindow){
  if(!w||!stamp(w.startMs)||!stamp(w.endMs)||w.endMs<=w.startMs||w.endMs-w.startMs>93*86400000)
    throw Error('Invalid staff activity window');
}
function durationStats(values:number[]){
  if(!values.length)return {sampleCount:0,meanMs:null,medianMs:null,p90Ms:null};
  const sorted=[...values].sort((a,b)=>a-b);
  const sum=sorted.reduce((s,n)=>s+BigInt(n),0n);
  return {sampleCount:sorted.length,meanMs:Number(sum/BigInt(sorted.length)),
    medianMs:sorted[Math.ceil(sorted.length/2)-1],p90Ms:sorted[Math.ceil(sorted.length*0.9)-1]};
}
type Bucket={actorId:string;replies:number[];decisions:number[];deadlineKnown:number;replyLate:number;
  dispute:number;appeal:number;review:number;reopenedObserved:number};
function bucket(actorId:string):Bucket{return {actorId,replies:[],decisions:[],deadlineKnown:0,replyLate:0,
  dispute:0,appeal:0,review:0,reopenedObserved:0};}
export function projectStaffActivity(w:StaffActivityWindow,e:StaffActivityEvidence){
  validateStaffActivityWindow(w);
  if(!e||!Array.isArray(e.replies)||!Array.isArray(e.decisions)||e.replies.length>LIMIT||e.decisions.length>LIMIT||
    typeof e.repliesTruncated!=='boolean'||typeof e.decisionsTruncated!=='boolean')throw Error('Invalid activity evidence');
  const buckets=new Map<string,Bucket>(),tickets=new Set<string>(),events=new Set<string>();
  const byActor=(id:string)=>{let b=buckets.get(id);if(!b){b=bucket(id);buckets.set(id,b);}return b;};
  let invalidReplies=0,unattributedReplies=0,invalidDecisions=0,unattributedDecisions=0;
  let observedReopens=0;
  const inside=(x:number)=>x>=w.startMs&&x<w.endMs;
  for(const r of e.replies as readonly ReplyEvidence[]){
    if(!r||!uuid.test(r.ticketId)||tickets.has(r.ticketId))throw Error('Duplicate or invalid ticket identity');
    tickets.add(r.ticketId);
    if(!stamp(r.openedAt)||!stamp(r.replyAt)||!inside(r.replyAt)||r.replyAt<r.openedAt||
      (r.deadlineAt!==null&&(!stamp(r.deadlineAt)||r.deadlineAt<r.openedAt))||
      typeof r.selfReply!=='boolean'){invalidReplies++;continue;}
    // First-message author must be present in recorded staff message. App SLA
    // timestamp and DB message timestamp may differ; never invent an actor
    // from current assignee. If message evidence crosses cutoff, exclude.
    if(!r.actorId||!uuid.test(r.actorId)||r.selfReply||!stamp(r.firstMessageAt)||
      r.firstMessageAt<r.openedAt||r.firstMessageAt>=w.endMs){unattributedReplies++;continue;}
    const b=byActor(r.actorId);b.replies.push(r.replyAt-r.openedAt);
    if(r.deadlineAt!==null){b.deadlineKnown++;if(r.replyAt>r.deadlineAt)b.replyLate++;}
  }
  for(const r of e.decisions as readonly DecisionEvidence[]){
    if(!r||typeof r.eventId!=='string'||!/^[1-9][0-9]{0,18}$/.test(r.eventId)||events.has(r.eventId)||!uuid.test(r.caseId))
      throw Error('Duplicate or invalid decision identity');
    events.add(r.eventId);
    if(!['dispute','appeal','review'].includes(r.kind)||!['initial','reopen'].includes(r.previous)||
      !stamp(r.openedAt)||!stamp(r.decidedAt)||!inside(r.decidedAt)||r.decidedAt<r.openedAt||
      (r.next===null?r.nextAt!==null:r.next!=='reopen'||!stamp(r.nextAt)||r.nextAt<r.decidedAt||r.nextAt>=w.endMs)){
      invalidDecisions++;continue;
    }
    const reopened=r.next==='reopen';if(reopened)observedReopens++;
    if(!r.actorId||!uuid.test(r.actorId)){unattributedDecisions++;continue;}
    const b=byActor(r.actorId);b.decisions.push(r.decidedAt-r.openedAt);b[r.kind]++;
    if(reopened)b.reopenedObserved++;
  }
  return {window:w,coverage:'retained_events_only' as const,
    sources:{support:{coverage:e.repliesTruncated||invalidReplies||unattributedReplies?'partial':'observed',
      scanned:e.replies.length,invalid:invalidReplies,unattributed:unattributedReplies,truncated:e.repliesTruncated},
      moderation:{coverage:e.decisionsTruncated||invalidDecisions||unattributedDecisions?'partial':'observed',
      scanned:e.decisions.length,invalid:invalidDecisions,unattributed:unattributedDecisions,truncated:e.decisionsTruncated,observedReopens}},
    employees:[...buckets.values()].sort((a,b)=>a.actorId.localeCompare(b.actorId)).map(b=>({
      actorId:b.actorId,support:{firstReplies:durationStats(b.replies),deadlineKnown:b.deadlineKnown,replyLate:b.replyLate},
      moderation:{decisionCycles:durationStats(b.decisions),dispute:b.dispute,appeal:b.appeal,review:b.review,reopenedObserved:b.reopenedObserved}})),
    historicalRetentionConfirmed:false as const,qualityScore:null,individualSlaForDisputes:null,
    supportRepeatRequests:null,activeWorkingTime:null,followupCutoffMs:w.endMs};
}
