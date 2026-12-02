/** P11-11: recommendations are observations/advice, not completed repairs. */
export type ReleaseUrgency='soon'|'planned'|'inspection_required';
export type ReleaseItem={
  id:string;description:string;urgency:ReleaseUrgency;
  unitRef:string|null;defectRef:string|null;
};
export type ReleaseBinding={
  bookingId:string;centerId:string;vehicleId:string;clientId:string;stationOwnerId:string;
};
export type ReleaseSnapshot=ReleaseBinding&{
  revision:number;items:ReleaseItem[];publishedAtMs:number;
  acknowledgedAtMs:number|null;publishedBy:string;
};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ref=/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/;
function requireValid(value:unknown,code:string):asserts value {
  if(!value)throw new Error(code);
}
export function normalizeReleaseItems(items:ReleaseItem[]):ReleaseItem[]{
  requireValid(Array.isArray(items)&&items.length>=1&&items.length<=20,'invalid_recommendations');
  const ids=new Set<string>();
  return items.map(x=>{
    requireValid(x&&typeof x==='object'&&Object.keys(x).sort().join(',')===
      'defectRef,description,id,unitRef,urgency','invalid_recommendation');
    requireValid(typeof x.id==='string'&&uuid.test(x.id)&&!ids.has(x.id),'invalid_item_id');
    ids.add(x.id);
    requireValid(typeof x.description==='string','invalid_description');
    const description=x.description.trim();
    requireValid(description.length>=5&&description.length<=1000&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(description),'invalid_description');
    requireValid(['soon','planned','inspection_required'].includes(x.urgency),'invalid_urgency');
    requireValid(x.unitRef===null||(typeof x.unitRef==='string'&&ref.test(x.unitRef)),'invalid_unit');
    requireValid(x.defectRef===null||(typeof x.defectRef==='string'&&uuid.test(x.defectRef)),'invalid_defect');
    return {id:x.id,description,urgency:x.urgency,unitRef:x.unitRef,defectRef:x.defectRef};
  });
}
export function sameReleaseBinding(a:ReleaseBinding,b:ReleaseBinding){
  return a.bookingId===b.bookingId&&a.centerId===b.centerId&&a.vehicleId===b.vehicleId&&
    a.clientId===b.clientId&&a.stationOwnerId===b.stationOwnerId;
}
function revision(prior:ReleaseSnapshot|null,expected:number,now:number){
  requireValid(Number.isSafeInteger(expected)&&expected>=0&&expected<Number.MAX_SAFE_INTEGER&&
    expected===(prior?.revision??0),'revision_conflict');
  requireValid(Number.isSafeInteger(now)&&now>=0&&(!prior||
    now>=Math.max(prior.publishedAtMs,prior.acknowledgedAtMs??0)),'invalid_clock');
  return expected+1;
}
export function publishRelease(live:ReleaseBinding,prior:ReleaseSnapshot|null,expected:number,
  items:ReleaseItem[],now:number):ReleaseSnapshot{
  requireValid(Object.values(live).every(x=>typeof x==='string'&&uuid.test(x)),'invalid_binding');
  requireValid(!prior||sameReleaseBinding(prior,live),'binding_conflict');
  return {...live,revision:revision(prior,expected,now),items:normalizeReleaseItems(items),
    publishedAtMs:now,acknowledgedAtMs:null,publishedBy:live.stationOwnerId};
}
export function acknowledgeRelease(live:ReleaseBinding,prior:ReleaseSnapshot,expected:number,now:number):ReleaseSnapshot{
  requireValid(sameReleaseBinding(prior,live),'binding_conflict');
  requireValid(prior.acknowledgedAtMs===null,'already_acknowledged');
  return {...prior,revision:revision(prior,expected,now),acknowledgedAtMs:now};
}
