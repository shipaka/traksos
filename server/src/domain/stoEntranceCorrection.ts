import { createHash } from 'node:crypto';

export type Point = {lat:number;lng:number};
export type ReportSource = 'site_visit' | 'public_map' | 'center_information' | 'other';
export type ReviewSource = 'official_registry' | 'site_visit' | 'verified_document';
export type EntranceProposal = { point:Point|null; landmark:string|null; source:ReportSource; reference:string };
export type EntranceDecision = { decision:'approve'; point:Point; source:ReviewSource; reference:string; note:string; confirmed:true }
  | { decision:'reject'; note:string };
export type CenterSnapshot = {id:string;owner_id:string;name:string;address:string;lat:number|null;lng:number|null;verification:string;paused:boolean};

const plain = (value:unknown):value is Record<string,unknown> =>
  !!value && typeof value==='object' && !Array.isArray(value);
const own = (row:Record<string,unknown>,keys:readonly string[]) => Object.keys(row).every(k=>keys.includes(k));
function clean(value:unknown,min:number,max:number):string|null {
  if(typeof value!=='string')return null;
  const text=value.trim();
  return text.length>=min && text.length<=max && !/[\u0000-\u001f\u007f]/.test(text)?text:null;
}
export function normalizeEntrancePoint(value:unknown):Point|null {
  if(!plain(value)||!own(value,['lat','lng'])||typeof value.lat!=='number'||typeof value.lng!=='number'||
      !Number.isFinite(value.lat)||!Number.isFinite(value.lng)||Math.abs(value.lat)>90||Math.abs(value.lng)>180||
      (value.lat===0&&value.lng===0))return null;
  return {lat:value.lat===0?0:value.lat,lng:value.lng===0?0:value.lng};
}
export function normalizeEntranceProposal(value:unknown):EntranceProposal|null {
  if(!plain(value)||!own(value,['point','landmark','source','reference']))return null;
  const point=value.point==null?null:normalizeEntrancePoint(value.point);
  if(value.point!=null&&!point)return null;
  const landmark=value.landmark==null?null:clean(value.landmark,3,300);
  if(value.landmark!=null&&!landmark)return null;
  const reference=clean(value.reference,5,500);
  if((!point&&!landmark)||!reference||!['site_visit','public_map','center_information','other'].includes(String(value.source)))return null;
  if(typeof value.source!=='string')return null;
  return {point,landmark,source:value.source as ReportSource,reference};
}
export function normalizeEntranceDecision(value:unknown):EntranceDecision|null {
  if(!plain(value))return null;
  const note=clean(value.note,10,500);
  if(!note)return null;
  if(value.decision==='reject'&&own(value,['decision','note']))return {decision:'reject',note};
  if(value.decision!=='approve'||!own(value,['decision','point','source','reference','note','confirmed'])||
     value.confirmed!==true||typeof value.source!=='string'||
     !['official_registry','site_visit','verified_document'].includes(value.source))return null;
  const point=normalizeEntrancePoint(value.point), reference=clean(value.reference,8,500);
  if(!point||!reference)return null;
  return {decision:'approve',point,source:value.source as ReviewSource,reference,note,confirmed:true};
}
export function centerLocationFingerprint(c:CenterSnapshot):string {
  // Any change to the actual catalog identity/location/eligibility makes a
  // previously reviewed snapshot stale. Unrelated hours/price edits do not.
  return createHash('sha256').update(JSON.stringify([
    c.id,c.owner_id,c.name,c.address,c.lat,c.lng,c.verification,c.paused,
  ])).digest('hex');
}
export function sameEntrancePoint(a:Point|null,b:Point|null):boolean {
  return a===null||b===null?a===b:a.lat===b.lat&&a.lng===b.lng;
}
export function entranceRequestHash(centerId:string,proposal:EntranceProposal):string {
  return createHash('sha256').update(JSON.stringify([centerId,proposal])).digest('hex');
}
export const isEntranceUuid = (v:unknown):v is string =>
  typeof v==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
