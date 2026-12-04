// P5-06: confirmed work performed by the fleet's own personnel.
// Never represents an external platform order or a waiver of commission.
export type InternalRepairScope={organizationId:string;vehicleId:string;repairId:string};
export type LaborLine={lineId:string;workerId:string;fromMs:number;toMs:number;description:string};
export type MaterialLine={lineId:string;skuId:string;issueId:string;quantity:number};
export type RepairReport={finishedAtMs:number;workSummary:string;labor:readonly LaborLine[];
  materials:readonly MaterialLine[];evidenceRef:string};
type Base={id:string;actorId:string;atMs:number};
export type InternalRepairEvent=Base&(
  |{kind:'opened';description:string;defectIds:readonly string[];plannedEndMs:number|null}
  |{kind:'started'}
  |{kind:'reported';report:RepairReport}
  |{kind:'returned_for_revision';reason:string}
  |{kind:'confirmed';basis:string;evidenceRef:string}
  |{kind:'cancelled';reason:string}
);
export type InternalRepairState='planned'|'in_progress'|'awaiting_confirmation'|'confirmed'|'cancelled';
export class InternalRepairError extends Error{constructor(public readonly code:string){super(code);}}
function fail(code:string):never{throw new InternalRepairError(code);}
const text=(v:unknown,n=200):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=n;
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const unique=(v:readonly string[])=>new Set(v).size===v.length;
function sum(a:number,b:number){const n=a+b;if(!uint(n))fail('repair_duration_overflow');return n;}
function validateReport(r:RepairReport,startedAtMs:number,now:number){
  if(!uint(r.finishedAtMs)||r.finishedAtMs<startedAtMs||r.finishedAtMs>now||
    !text(r.workSummary,4000)||!text(r.evidenceRef)||!r.labor.length||r.labor.length>200||r.materials.length>200)
    fail('invalid_internal_repair_report');
  if(!unique([...r.labor.map(l=>l.lineId),...r.materials.map(m=>m.lineId)])||
    !unique(r.materials.map(m=>JSON.stringify([m.skuId,m.issueId]))))fail('duplicate_repair_line');
  let laborMs=0;const byWorker=new Map<string,LaborLine[]>();
  for(const l of r.labor){
    if(!text(l.lineId)||!text(l.workerId)||!text(l.description,2000)||!uint(l.fromMs)||!uint(l.toMs)||
      l.fromMs<startedAtMs||l.toMs<=l.fromMs||l.toMs>r.finishedAtMs)fail('invalid_repair_labor');
    laborMs=sum(laborMs,l.toMs-l.fromMs);
    const list=byWorker.get(l.workerId)??[];list.push(l);byWorker.set(l.workerId,list);
  }
  for(const list of byWorker.values()){
    list.sort((a,b)=>a.fromMs-b.fromMs);
    for(let i=1;i<list.length;i++)if(list[i].fromMs<list[i-1].toMs)fail('overlapping_repair_labor');
  }
  for(const m of r.materials)if(!text(m.lineId)||!text(m.skuId)||!text(m.issueId)||
    !uint(m.quantity)||m.quantity<1||m.quantity>1000000)fail('invalid_repair_material');
  return laborMs;
}
export function projectFleetInternalRepair(s:InternalRepairScope,events:readonly InternalRepairEvent[],asOfMs:number){
  if(!text(s.organizationId)||!text(s.vehicleId)||!text(s.repairId)||!uint(asOfMs)||
    !events.length||events.length>1000||events[0].kind!=='opened')fail('invalid_internal_repair_history');
  let state:InternalRepairState='planned',description='',defectIds:string[]=[],plannedEndMs:number|null=null;
  let startedAtMs:number|null=null,report:RepairReport|null=null,laborMs:number|null=null,confirmedAtMs:number|null=null;
  let confirmationRef:string|null=null,confirmedBy:string|null=null,reportedBy:string|null=null,reason:string|null=null,previous=-1;
  const seen=new Set<string>();
  for(const [i,e] of events.entries()){
    if(!text(e.id)||seen.has(e.id)||!text(e.actorId)||!uint(e.atMs)||e.atMs<previous||e.atMs>asOfMs)fail('invalid_internal_repair_event');
    seen.add(e.id);previous=e.atMs;
    switch(e.kind){
      case 'opened':
        if(i!==0||!text(e.description,4000)||e.defectIds.length>100||!unique(e.defectIds)||e.defectIds.some(d=>!text(d))||
          (e.plannedEndMs!==null&&(!uint(e.plannedEndMs)||e.plannedEndMs<e.atMs)))fail('invalid_internal_repair_open');
        description=e.description;defectIds=[...e.defectIds];plannedEndMs=e.plannedEndMs;break;
      case 'started':
        if(state!=='planned')fail('invalid_internal_repair_transition');
        state='in_progress';startedAtMs=e.atMs;reason=null;break;
      case 'reported':
        if(state!=='in_progress'||startedAtMs===null)fail('invalid_internal_repair_transition');
        laborMs=validateReport(e.report,startedAtMs,e.atMs);
        report={...e.report,labor:e.report.labor.map(l=>({...l})),materials:e.report.materials.map(m=>({...m}))};
        state='awaiting_confirmation';reportedBy=e.actorId;reason=null;break;
      case 'returned_for_revision':
        if(state!=='awaiting_confirmation'||!text(e.reason,2000))fail('invalid_internal_repair_transition');
        state='in_progress';report=null;laborMs=null;reportedBy=null;reason=e.reason;break;
      case 'confirmed':
        if(state!=='awaiting_confirmation'||!report||!text(e.basis,2000)||!text(e.evidenceRef)||e.actorId===reportedBy)
          fail('internal_repair_confirmation_required');
        state='confirmed';confirmedAtMs=e.atMs;confirmationRef=e.evidenceRef;confirmedBy=e.actorId;reason=null;break;
      case 'cancelled':
        if(state!=='planned'||!text(e.reason,2000))fail('invalid_internal_repair_transition');
        state='cancelled';reason=e.reason;break;
      default:fail('invalid_internal_repair_event');
    }
  }
  return {...s,recordType:'internal_repair' as const,state,version:events.length,description,defectIds,plannedEndMs,startedAtMs,
    report,laborMs,confirmedAtMs,confirmedBy,confirmationRef,reportedBy,reason,lastEventAtMs:previous,
    overdue:(state==='planned'||state==='in_progress'||state==='awaiting_confirmation')&&plannedEndMs!==null&&asOfMs>plannedEndMs,
    platformOrderCreated:false as const,stockMovementCreated:false as const,financialOperationCreated:false as const,
    roadworthinessAssessed:false as const};
}
