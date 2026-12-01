// P11-03: strict client projection. No browser storage or network calls.
export const odometerUuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const instant=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x;
const bounded=(x:unknown,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=max;
export type OdometerUnit='km'|'mi';
export type OdometerContinuity='baseline'|'continuous'|'reset';
export type OdometerCapability={submit:boolean;review:boolean};
export type OdometerRow={id:string;observed_at:string;submitted_at:string;input_value:number;input_unit:OdometerUnit;
  status:'pending'|'confirmed'|'rejected';confirmed_km:number|null;continuity:OdometerContinuity|null;
  reviewed_at:string|null;review_note:string|null};
export type OdometerSubmission={requestKey:string;observedAt:string;value:number;unit:OdometerUnit;photo:string};
export type OdometerDecision={action:'reject';note:string}|{action:'confirm';note:string;value:number;unit:OdometerUnit;continuity:OdometerContinuity};
const unit=(x:unknown):x is OdometerUnit=>x==='km'||x==='mi';
const continuity=(x:unknown):x is OdometerContinuity=>x==='baseline'||x==='continuous'||x==='reset';
export function odometerPath(id:string){return odometerUuid(id)?'/api/vehicles/'+id+'/odometer':null;}
export function odometerScope(actor:string,owner:string,vehicle:string,roles:readonly string[]){
  if(!odometerUuid(actor)||!odometerUuid(owner)||!odometerUuid(vehicle))return null;
  return JSON.stringify([actor,owner,vehicle,[...roles].sort()]);
}
export function decodeOdometerCapability(raw:unknown,owner:boolean):OdometerCapability|null{
  if(!object(raw)||Object.keys(raw).length!==2||typeof raw.submit!=='boolean'||typeof raw.review!=='boolean'||
    (raw.review&&(!raw.submit||!owner)))return null;
  return {submit:raw.submit,review:raw.review};
}
export function parseOdometerValue(raw:string):number|null{
  if(!/^(?:0|[1-9][0-9]{0,8})$/.test(raw))return null;
  const n=Number(raw);return bounded(n,100000000)?n:null;
}
export function odometerLocalTime(now:Date){
  const local=new Date(now.getTime()-now.getTimezoneOffset()*60000);
  return local.toISOString().slice(0,19);
}
export function parseOdometerLocalTime(raw:string,now=Date.now()):string|null{
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(raw))return null;
  const t=new Date(raw.length===16?raw+':00':raw);
  if(!Number.isFinite(t.getTime())||t.getTime()>now||
    odometerLocalTime(t)!==(raw.length===16?raw+':00':raw))return null;
  return t.toISOString();
}
export function decodeOdometerRows(raw:unknown):OdometerRow[]|null{
  if(!Array.isArray(raw)||raw.length>100)return null;
  const out:OdometerRow[]=[],seen=new Set<string>();
  for(const row of raw){
    if(!object(row)||!odometerUuid(row.id)||seen.has(row.id)||!instant(row.observed_at)||!instant(row.submitted_at)||
      row.observed_at>row.submitted_at||!bounded(row.input_value,100000000)||!unit(row.input_unit)||
      (row.status!=='pending'&&row.status!=='confirmed'&&row.status!=='rejected'))return null;
    const pending=row.status==='pending',confirmed=row.status==='confirmed';
    if(pending?(row.reviewed_at!==null||row.review_note!==null):
      (!instant(row.reviewed_at)||row.reviewed_at<row.submitted_at||typeof row.review_note!=='string'||
        row.review_note.trim().length===0||row.review_note.length>500))return null;
    if(confirmed?(!bounded(row.confirmed_km,160934400)||!continuity(row.continuity)):
      (row.confirmed_km!==null||row.continuity!==null))return null;
    seen.add(row.id);
    out.push({id:row.id,observed_at:row.observed_at,submitted_at:row.submitted_at,input_value:row.input_value,
      input_unit:row.input_unit,status:row.status,confirmed_km:row.confirmed_km as number|null,
      continuity:row.continuity as OdometerContinuity|null,reviewed_at:row.reviewed_at as string|null,
      review_note:row.review_note as string|null});
  }
  return out;
}
export function decodeOdometerAck(raw:unknown,expectedId?:string,expectedStatus?:'confirmed'|'rejected'){
  if(!object(raw)||!odometerUuid(raw.id)||typeof raw.replayed!=='boolean'||
    (expectedId!==undefined&&raw.id!==expectedId)||(expectedStatus!==undefined&&raw.status!==expectedStatus))return null;
  return {id:raw.id,replayed:raw.replayed};
}
export function makeOdometerSubmission(key:string,at:string,value:string,u:OdometerUnit,photo:string):OdometerSubmission|null{
  const v=parseOdometerValue(value);
  if(!odometerUuid(key)||!instant(at)||v===null||!unit(u)||typeof photo!=='string'||
    !photo.startsWith('data:image/jpeg;base64,')||photo.length<1000||photo.length>1900100)return null;
  return {requestKey:key,observedAt:at,value:v,unit:u,photo};
}
