// P9-12: physical repair bays, not service_center.staff specializations.
// Inputs are trusted, same-snapshot records from a future authorized adapter.
export type BranchPeriod = { organizationId:string; centerId:string; periodId:string; since:number };
export type Bay = { id:string; centerId:string; periodId:string; label:string; active:boolean };
export type Observation = { id:string; centerId:string; periodId:string; bayId:string; at:number;
  state:'free'|'occupied'|'unavailable'; bookingId:string|null };
export type Reservation = { id:string; centerId:string; periodId:string; bayId:string; bookingId:string;
  from:number; until:number; state:'planned'|'cancelled' };
export type Booking = { id:string; centerId:string; createdAt:number };
export type CapacitySource = { inventoryComplete:boolean; observationsComplete:boolean; plansComplete:boolean;
  bays:readonly Bay[]; observations:readonly Observation[]; reservations:readonly Reservation[]; bookings:readonly Booking[] };
export type CapacityState='free_observed'|'occupied_observed'|'unavailable_observed'|'unknown'|'conflict';
const finiteTime=(v:number)=>Number.isSafeInteger(v)&&v>=0;
const validId=(s:string)=>typeof s==='string'&&s.length>0&&s.length<=128;
const unique=<T extends {id:string}>(xs:readonly T[])=>new Set(xs.map(x=>x.id)).size===xs.length&&xs.every(x=>validId(x.id));
const scopeMatches=(p:BranchPeriod,x:{centerId:string;periodId:string})=>x.centerId===p.centerId&&x.periodId===p.periodId;
const overlaps=(a:Reservation,b:Reservation)=>a.from<b.until&&b.from<a.until;

export function projectStoBranchCapacity(period:BranchPeriod,asOf:number,maxObservationAgeMs:number,source:CapacitySource){
  if(!finiteTime(asOf)||!finiteTime(period.since)||period.since>asOf||
     !Number.isSafeInteger(maxObservationAgeMs)||maxObservationAgeMs<1||
     !validId(period.organizationId)||!validId(period.centerId)||!validId(period.periodId))
    throw new Error('Invalid branch capacity scope');
  if(source.bays.length>500||source.observations.length>20000||source.reservations.length>10000||source.bookings.length>20000)
    throw new Error('Capacity source exceeds bounds');
  if(!unique(source.bays)||!unique(source.observations)||!unique(source.reservations)||!unique(source.bookings))
    throw new Error('Duplicate resource evidence');
  const bayMap=new Map(source.bays.map(b=>[b.id,b]));
  const bookings=new Map(source.bookings.map(b=>[b.id,b]));
  const validBooking=(id:string)=>{const b=bookings.get(id);return !!b&&b.centerId===period.centerId&&
    finiteTime(b.createdAt)&&b.createdAt>=period.since&&b.createdAt<=asOf;};
  for(const b of source.bays){
    if(!scopeMatches(period,b)||typeof b.label!=='string'||!b.label.trim()||b.label.length>120||typeof b.active!=='boolean')
      throw new Error('Invalid bay scope');
  }
  for(const b of source.bookings)if(!validBooking(b.id))throw new Error('Invalid booking scope');
  const latest=new Map<string,Observation[]>();
  for(const o of source.observations){
    if(!scopeMatches(period,o)||!bayMap.has(o.bayId)||!finiteTime(o.at)||o.at<period.since||o.at>asOf||
       !['free','occupied','unavailable'].includes(o.state)||
       (o.state==='occupied'?(o.bookingId!==null&&(!validBooking(o.bookingId)||bookings.get(o.bookingId)!.createdAt>o.at)):o.bookingId!==null))
      throw new Error('Invalid occupation evidence');
    const previous=latest.get(o.bayId);
    if(!previous||o.at>previous[0].at)latest.set(o.bayId,[o]);
    else if(o.at===previous[0].at)previous.push(o);
  }
  const plans=new Map<string,Reservation[]>();
  const byBooking=new Map<string,Reservation[]>();
  for(const p of source.reservations){
    if(!scopeMatches(period,p)||!bayMap.has(p.bayId)||!validBooking(p.bookingId)||
      !finiteTime(p.from)||!finiteTime(p.until)||p.from<period.since||p.from<bookings.get(p.bookingId)!.createdAt||
      p.from>=p.until||!['planned','cancelled'].includes(p.state))throw new Error('Invalid reservation evidence');
    if(p.state==='cancelled'||p.until<=asOf)continue;
    const rows=plans.get(p.bayId)??[];rows.push(p);plans.set(p.bayId,rows);
    const jobs=byBooking.get(p.bookingId)??[];jobs.push(p);byBooking.set(p.bookingId,jobs);
  }
  const planConflicts=new Set<string>();
  // For each resource/booking, mark all overlapping intervals, using a sweep
  // with the maximum prior end. Adjacent half-open intervals are permitted.
  for(const rows of [...plans.values(),...byBooking.values()]){
    const sorted=[...rows].sort((a,b)=>a.from-b.from||a.until-b.until);
    let farthest:Reservation|undefined;
    for(const row of sorted){
      if(farthest&&overlaps(farthest,row)){planConflicts.add(farthest.bayId);planConflicts.add(row.bayId);}
      if(!farthest||row.until>farthest.until)farthest=row;
    }
  }
  const currentBookingBays=new Map<string,Set<string>>();
  const rows=source.bays.filter(b=>b.active).map(b=>{
    const candidates=latest.get(b.id)??[];
    const o=candidates[0];
    let state:CapacityState='unknown';
    if(source.observationsComplete&&o&&asOf-o.at<=maxObservationAgeMs){
      if(candidates.some(x=>x.state!==o.state||x.bookingId!==o.bookingId))state='conflict';
      else state=o.state==='free'?'free_observed':o.state==='occupied'?'occupied_observed':'unavailable_observed';
    }
    if(state==='occupied_observed'&&o?.bookingId){
      const ids=currentBookingBays.get(o.bookingId)??new Set<string>();ids.add(b.id);currentBookingBays.set(o.bookingId,ids);
    }
    const p=plans.get(b.id)??[];
    return {bayId:b.id,label:b.label,state,observedAt:o?.at??null,
      plan:(!source.plansComplete?'unknown':planConflicts.has(b.id)?'conflict':
        p.some(x=>x.from<=asOf&&asOf<x.until)?'reserved_now':p.length?'future_reservations':'none_recorded') as
        'unknown'|'conflict'|'reserved_now'|'future_reservations'|'none_recorded'};
  });
  const conflicts=new Set([...currentBookingBays.values()].filter(x=>x.size>1).flatMap(x=>[...x]));
  for(const row of rows)if(conflicts.has(row.bayId))row.state='conflict';
  const counts:Record<CapacityState,number>={free_observed:0,occupied_observed:0,unavailable_observed:0,unknown:0,conflict:0};
  for(const row of rows)counts[row.state]++;
  return {organizationId:period.organizationId,centerId:period.centerId,asOf,
    inventoryCoverage:source.inventoryComplete?'complete' as const:'partial' as const,
    observationCoverage:source.observationsComplete?'complete' as const:'partial' as const,
    planCoverage:source.plansComplete?'complete' as const:'partial' as const,
    knownActiveBays:rows.length,counts,bays:rows.sort((a,b)=>a.bayId.localeCompare(b.bayId)),
    // Observed physical state and planning are not a promise of availability.
    canAutoBook:false as const};
}
