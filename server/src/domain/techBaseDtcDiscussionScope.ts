import {createHash} from 'node:crypto';
import type {Queryable} from '../db/index.ts';
import {dtcIdentity,matchesVehicle,readPublishedDtc,type PublishedDtc,type VehicleFilter} from './sharedDtcCatalog.ts';

type Scope={
 audience:'driver'|'master'; code:string; recordId:string; revision:string;
 associationId:string; vehicle:VehicleFilter&{year:number;variant:string};
};

const text=(v:unknown,limit:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=limit&&!/[\u0000-\u001f\u007f]/.test(v);
const norm=(v:string)=>v.trim().toLowerCase();
function valid(q:Scope):boolean {
 const v=q?.vehicle;
 return !!v&&(q.audience==='driver'||q.audience==='master')&&text(q.code,120)&&text(q.associationId,150)&&
  typeof q.recordId==='string'&&q.recordId.length<=600&&/^\[[^]*\]$/.test(q.recordId)&&
  typeof q.revision==='string'&&/^[a-f0-9]{64}$/.test(q.revision)&&
  ['truck','trailer','component'].includes(v.kind)&&text(v.make,120)&&text(v.model,120)&&text(v.variant,120)&&
  (v.generation===undefined||text(v.generation,120))&&(v.system===undefined||text(v.system,120))&&
  Number.isInteger(v.year)&&v.year>=1900&&v.year<=2100;
}

// Feed only records provided by readPublishedDtc for this session.
// A search hit or a client-supplied hash is not permission to read/write a discussion.
export function matchPublishedDtcDiscussion(rows:readonly PublishedDtc[],q:Scope):string|null{
 if(!valid(q))return null;
 const matches=rows.filter(row=>row.audience===q.audience&&row.id===q.recordId&&
  row.id===dtcIdentity(row)&&row.revision===q.revision&&row.review_state==='approved'&&
  norm(row.code)===norm(q.code)&&text(row.ecu,120)&&text(row.protocol,40)&&text(row.make,120));
 if(matches.length!==1)return null;
 const row=matches[0];
 const scoped=row.applicability.filter(a=>text(a.id,150)&&text(a.component_variant,120)&&text(a.system_name,120)&&
  text(a.evidence_url,2000)&&matchesVehicle(a,q.vehicle));
 if(scoped.length!==1||scoped[0].id!==q.associationId)return null;
 const a=scoped[0];
 // Stable across editorial revisions, not across vehicles, ECUs, or formats.
 // No account, order, VIN or arbitrary input in the identifier.
 const key=[row.id,a.id,a.vehicle_kind,norm(a.vehicle_make),norm(a.vehicle_model),norm(a.generation),q.vehicle.year,
  norm(a.component_variant),norm(a.system_name)];
 return createHash('sha256').update(JSON.stringify(key)).digest('hex');
}
export async function resolveDtcDiscussion(db:Queryable,roles:string[],q:Scope):Promise<string|null>{
 if(!valid(q))return null;
 const rows=await readPublishedDtc(db,roles,{audience:q.audience,code:q.code,vehicle:q.vehicle});
 return matchPublishedDtcDiscussion(rows,q);
}
