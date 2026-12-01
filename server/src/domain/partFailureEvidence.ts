import type { FailureCause, FailureMetric, InstallationObservation, PartIdentity } from './partFailureCohort.ts';

export interface MileageEvidence {
  km: number;
  /** Same verified odometer epoch; replacements/resets require a separate canonical mapping. */
  epochId: string;
  verified: boolean;
}
export interface PartHistoryEvent {
  id: string;
  on: string;
  kind: 'failure'|'functioning'|'removed'|'unknown';
  confirmed: boolean;
  mileage?: MileageEvidence | null;
  cause?: FailureCause | null;
  causeConfirmed?: boolean;
}
export interface InstalledPartHistory {
  installationId: string;
  vehicleId: string;
  part: PartIdentity;
  installedOn: string;
  installationConfirmed: boolean;
  mileage?: MileageEvidence | null;
  /** Explicit assurance from the authoritative reader, not inferred from array length. */
  historyCoverage: 'complete'|'partial'|'unavailable';
  events: readonly PartHistoryEvent[];
}
const validId=(x:unknown):x is string=>typeof x==='string' && x.length>0 && x.length<=160 && x.trim()===x && !/[\x00-\x1f\x7f]/.test(x);
export function validCalendarDate(x:unknown):x is string {
  if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x))return false;
  const t=Date.parse(x+'T00:00:00.000Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===x;
}
const validMileage=(m:MileageEvidence|null|undefined):m is MileageEvidence=>
  !!m&&m.verified===true&&validId(m.epochId)&&Number.isSafeInteger(m.km)&&m.km>=0;

/** Normalize a single installation's verified history as of the selected date.
 * Incomplete histories, uncertain possible earlier failure, contradictory same-day
 * events, or odometer discontinuities cannot establish a first failure or survival.
 * Removal is censoring, NOT proof of a functioning part.
 */
export function adaptPartHistory(row:InstalledPartHistory, asOf:string, metric:FailureMetric):InstallationObservation {
  if(!validId(row.installationId)||!validId(row.vehicleId)||!validCalendarDate(row.installedOn)||
    !validCalendarDate(asOf)||row.installedOn>asOf||!['days','km'].includes(metric))
    throw new Error('invalid_installation_history');
  const base:InstallationObservation={installationId:row.installationId,part:row.part,
    installedOn:row.installedOn,installationConfirmed:row.installationConfirmed===true,
    installedKm:validMileage(row.mileage)?row.mileage.km:null,observation:null};
  if(!base.installationConfirmed||row.historyCoverage!=='complete')return base;
  if(!Array.isArray(row.events)||row.events.length>10_000)throw new Error('invalid_history_size');
  const seen=new Set<string>();
  for(const e of row.events){
    if(!e||!validId(e.id)||seen.has(e.id)||!validCalendarDate(e.on)||e.on<row.installedOn||
      !['failure','functioning','removed','unknown'].includes(e.kind))return base;
    seen.add(e.id);
  }
  const events=[...row.events].filter(e=>e.on<=asOf).sort((a,b)=>a.on.localeCompare(b.on));
  let last:PartHistoryEvent|undefined;
  let previousKm=base.installedKm??null;
  const epoch=validMileage(row.mileage)?row.mileage.epochId:null;
  if(metric==='km'&&epoch===null)return base;
  for(let i=0;i<events.length;){
    const first=events[i];let j=i+1;
    while(j<events.length&&events[j].on===first.on)j++;
    // A calendar day alone cannot establish event order or resolve conflicting evidence.
    if(j-i!==1)return base;
    i=j;
    if(first.confirmed!==true||first.kind==='unknown')return base;
    if(first.kind==='removed')break;
    if(metric==='km'){
      if(!validMileage(first.mileage)||first.mileage.epochId!==epoch||
        previousKm===null||first.mileage.km<previousKm)return base;
      previousKm=first.mileage.km;
    }
    last=first;
    if(first.kind==='failure')break;
  }
  if(last&&(last.kind==='failure'||last.kind==='functioning')){
    base.observation={kind:last.kind,confirmed:true,on:last.on,
      km:validMileage(last.mileage)?last.mileage.km:null,
      cause:last.kind==='failure'?last.cause:null,
      causeConfirmed:last.kind==='failure'&&last.causeConfirmed===true};
  }
  return base;
}
