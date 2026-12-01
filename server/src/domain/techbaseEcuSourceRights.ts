import { createHash } from 'node:crypto';
import type { EcuSnapshot,EcuSnapshotRow } from './techbaseEcuIndex.ts';
import { projectEcuSnapshot } from './techbaseEcuIndex.ts';
import type { EcuIndex } from './techbaseEcuLookup.ts';

export type SourceReview={rowDigest:string;revision:number;action:'grant'|'revoke';
  reviewedOn:string|null;validUntil:string|null};
export type RightsProjection={index:EcuIndex;counts:{eligible:number;missing:number;expired:number;revoked:number;invalid:number}};
export function ecuRowDigest(row:EcuSnapshotRow):string{
  // Explicit field order and domain separation; exact evidence locator,
  // rights reference, aliases and catalogue revision are all bound.
  return createHash('sha256').update(JSON.stringify(['traksos-ecu-source-v1',row.documentId,row.documentDigest,
    row.manufacturer,row.partNumber,row.revision,row.aliases,row.sourceLocator,row.rightsReference,row.reviewedOn])).digest('hex');
}
export function validDay(v:unknown):v is string{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
/** Only latest exact-row rights evidence may qualify an identifier.
 * A new catalogue revision, source locator or alias requires a new review. */
export function projectReviewedEcuRows(snapshot:EcuSnapshot,reviews:readonly SourceReview[],today:string):RightsProjection{
  if(!validDay(today))throw new RangeError('invalid_review_date');
  const counts={eligible:0,missing:0,expired:0,revoked:0,invalid:0};
  const byRow=new Map<string,SourceReview>(),duplicates=new Set<string>();
  for(const review of reviews){
    if(byRow.has(review.rowDigest))duplicates.add(review.rowDigest);
    byRow.set(review.rowDigest,review);
  }
  const eligible:EcuSnapshotRow[]=[];
  for(const row of snapshot.rows){
    const key=ecuRowDigest(row),review=byRow.get(key);
    if(!review){counts.missing++;continue;}
    if(duplicates.has(key)||!Number.isSafeInteger(review.revision)||review.revision<1){counts.invalid++;continue;}
    if(review.action==='revoke'){counts.revoked++;continue;}
    if(review.action!=='grant'||!validDay(review.reviewedOn)||!validDay(review.validUntil)||
       review.reviewedOn<row.reviewedOn||review.reviewedOn>today||review.validUntil<=review.reviewedOn){
      counts.invalid++;continue;
    }
    // Exclusive upper bound: an expired review is never extended implicitly.
    if(today>=review.validUntil){counts.expired++;continue;}
    eligible.push(row);counts.eligible++;
  }
  const index=eligible.length?projectEcuSnapshot({version:1,rows:eligible}):{coverage:'unavailable' as const,references:[]};
  return {index,counts};
}
