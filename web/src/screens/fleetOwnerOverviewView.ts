import type {TechnicalRequest} from './fleetTechnicalWorkspaceView.ts';
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uint=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const money=(v:unknown):v is string=>typeof v==='string'&&/^(0|-?[1-9][0-9]{0,39})$/.test(v);
const label=(v:unknown,n=200):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=n;
export function decodeOwnerOverview(raw:unknown,req:TechnicalRequest,asOfMs:number,vehicleCount:number|null){
  if(req.audience!=='owner'||!obj(raw)||raw.organizationId!==req.organizationId||raw.asOfMs!==asOfMs||
    raw.roadworthinessAssessed!==false||raw.reliabilityAssessed!==false||raw.financialOperationCreated!==false||
    (req.period===null?raw.period!==null:(!obj(raw.period)||raw.period.fromMs!==req.period.fromMs||raw.period.toMs!==req.period.toMs)))return null;
  let repairs=null,downtime=null,financial=null;
  const r=raw.repairs;
  if(r!==null){
    if(!obj(r)||r.cohort!=='current_vehicles'||typeof r.complete!=='boolean'||!uint(r.planned)||!uint(r.inProgress)||
      !uint(r.awaitingConfirmation)||!uint(r.overdue)||!uint(r.affectedVehicles)||
      r.overdue>r.planned+r.inProgress+r.awaitingConfirmation||r.affectedVehicles>r.planned+r.inProgress+r.awaitingConfirmation||
      vehicleCount===null||r.affectedVehicles>vehicleCount||(req.period===null?r.confirmedInPeriod!==null:!uint(r.confirmedInPeriod)))return null;
    repairs={complete:r.complete,planned:r.planned,inProgress:r.inProgress,awaitingConfirmation:r.awaitingConfirmation,
      overdue:r.overdue,affectedVehicles:r.affectedVehicles,confirmedInPeriod:r.confirmedInPeriod as number|null};
  }
  const d=raw.downtime;
  if(d!==null){
    if(!req.period||!obj(d)||d.cohort!=='historical_membership'||!uint(d.confirmedDownMs)||!uint(d.attributedMs)||
      !uint(d.unclassifiedMs)||!uint(d.ambiguousMs)||d.attributedMs+d.unclassifiedMs+d.ambiguousMs!==d.confirmedDownMs||
      typeof d.causeCoverageComplete!=='boolean'||typeof d.more!=='boolean'||!Array.isArray(d.causes)||d.causes.length>10||
      (d.more&&d.causes.length!==10))return null;
    const causes:{causeKey:string;causeLabel:string;durationMs:number;affectedVehicles:number}[]=[],seen=new Set<string>();
    let sum=0;
    for(const c of d.causes){
      if(!obj(c)||!label(c.causeKey,120)||!label(c.causeLabel)||seen.has(c.causeKey)||!uint(c.durationMs)||c.durationMs===0||
        !uint(c.affectedVehicles)||c.affectedVehicles===0||(causes.length&&c.durationMs>causes[causes.length-1].durationMs))return null;
      seen.add(c.causeKey);sum+=c.durationMs;causes.push({causeKey:c.causeKey,causeLabel:c.causeLabel,durationMs:c.durationMs,affectedVehicles:c.affectedVehicles});
    }
    if(!uint(sum)||sum>d.attributedMs||(!d.more&&sum!==d.attributedMs))return null;
    downtime={confirmedDownMs:d.confirmedDownMs,attributedMs:d.attributedMs,unclassifiedMs:d.unclassifiedMs,
      ambiguousMs:d.ambiguousMs,causeCoverageComplete:d.causeCoverageComplete,causes,more:d.more};
  }
  const f=raw.financial;
  if(f!==null){
    if(!req.period||!obj(f)||f.cohort!=='current_vehicles'||f.basis!=='canonical_posted_client_movements'||
      (f.coverage!=='complete'&&f.coverage!=='partial'&&f.coverage!=='unavailable')||!uint(f.movementCount)||
      (f.observedKopecks!==null&&!money(f.observedKopecks))||
      (f.coverage==='complete'?(!money(f.totalKopecks)||f.totalKopecks!==f.observedKopecks):f.totalKopecks!==null)||
      (f.coverage==='unavailable'&&(f.movementCount!==0||f.observedKopecks!==null))||
      (f.coverage==='partial'&&f.movementCount===0&&f.observedKopecks!==null)||
      (f.movementCount>0&&f.observedKopecks===null)||(f.movementCount===0&&f.observedKopecks!==null&&f.observedKopecks!=='0'))return null;
    financial={coverage:f.coverage,observedKopecks:f.observedKopecks as string|null,totalKopecks:f.totalKopecks as string|null,movementCount:f.movementCount};
  }
  return {repairs,downtime,financial};
}
