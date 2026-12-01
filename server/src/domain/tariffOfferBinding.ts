import {createHash} from 'node:crypto';
import type {EconomicAudience} from './offerEconomicsAudit.ts';

export const ECONOMIC_AUDIENCES=['client','performer','insurer','inspection'] as const;
export type OfferBinding={audience:EconomicAudience;id:string;version:string;effectiveAt:string;documentSha256:string};
export type StoredOffer={id:unknown;audience:unknown;version:unknown;effective_at:unknown;published_at:unknown;body:unknown;url:unknown;summary:unknown};
const instant=(x:unknown):string|null=>{
  if(!(x instanceof Date)&&typeof x!=='string')return null;
  const d=new Date(x);
  return Number.isFinite(d.getTime())?d.toISOString():null;
};
const stringOrNull=(x:unknown)=>x===null||typeof x==='string';
export function offerDocumentBinding(row:StoredOffer|null):OfferBinding|null{
  if(!row||!ECONOMIC_AUDIENCES.includes(row.audience as EconomicAudience)||
    typeof row.id!=='string'||!row.id||row.id.length>128||
    typeof row.version!=='string'||!row.version.trim()||row.version.length>100||
    typeof row.body!=='string'||!row.body.trim()||!stringOrNull(row.url)||!stringOrNull(row.summary))return null;
  const effectiveAt=instant(row.effective_at),publishedAt=instant(row.published_at);
  if(!effectiveAt||!publishedAt)return null;
  const audience=row.audience as EconomicAudience;
  // Exact stored content and metadata, not remote URL contents.
  const bytes=JSON.stringify(['traksos-stored-offer-v1',row.id,audience,row.version,effectiveAt,publishedAt,row.body,row.url,row.summary]);
  return {audience,id:row.id,version:row.version,effectiveAt,documentSha256:createHash('sha256').update(bytes).digest('hex')};
}
export function decodeOfferBindings(value:unknown):OfferBinding[]|null{
  if(!Array.isArray(value)||value.length===0||value.length>ECONOMIC_AUDIENCES.length)return null;
  const out:OfferBinding[]=[];
  for(const raw of value){
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
    const r=raw as Record<string,unknown>;
    if(Object.keys(r).length!==5||!['audience','id','version','effectiveAt','documentSha256'].every(k=>Object.hasOwn(r,k))||
      !ECONOMIC_AUDIENCES.includes(r.audience as EconomicAudience)||
      typeof r.id!=='string'||!r.id||r.id.length>128||
      typeof r.version!=='string'||!r.version.trim()||r.version.length>100||
      typeof r.effectiveAt!=='string'||instant(r.effectiveAt)!==r.effectiveAt||
      typeof r.documentSha256!=='string'||!/^[a-f0-9]{64}$/.test(r.documentSha256)||
      out.some(x=>x.audience===r.audience))return null;
    out.push({audience:r.audience as EconomicAudience,id:r.id,version:r.version,effectiveAt:r.effectiveAt,documentSha256:r.documentSha256});
  }
  return out;
}
export function compareOfferBinding(audience:EconomicAudience,row:StoredOffer|null,expected:OfferBinding|undefined){
  const actual=offerDocumentBinding(row);
  const status=!row?'current_missing':!expected?'reference_unbound':
    !actual||actual.audience!==audience?'current_unverifiable':
    /черновик|draft/i.test(actual.version)?'current_draft':
    expected.audience!==audience||actual.id!==expected.id||actual.version!==expected.version||
    actual.effectiveAt!==expected.effectiveAt||actual.documentSha256!==expected.documentSha256?'different':'matching_stored_record';
  return {audience,status,version:actual?.version??null,
    // URLs remain references; this never verifies content fetched from a URL.
    externalContent:row?.url?'not_checked':'not_referenced'};
}
