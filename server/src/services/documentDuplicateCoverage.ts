import {
  compareDocumentEvidence, documentFieldValues, validDocumentIdentity,
  DOCUMENT_REVIEW_MAX_PAIRS, type FinancialDocumentEvidence, type DocumentReviewPair,
} from '../domain/documentDuplicateReview.ts';

export const MAX_COVERAGE_RECORDS = 2000;
export const MAX_COVERAGE_PAGES = 20;
export const MAX_CANDIDATE_COMPARISONS = 100000;

// Pages must come from the same authorized, consistent server-side snapshot.
// The adapter, not a client, determines whether the source is exhausted.
export interface DocumentEvidencePage {
  snapshotId: string;
  scopeId: string;
  rows: readonly FinancialDocumentEvidence[];
  last: boolean;
}
type CoverageReason = 'source_not_exhausted' | 'missing_fields' | 'comparison_limit' | 'result_limit';
const key = (...fields: string[]) => JSON.stringify(fields);
const cmp = (a: string,b: string) => a < b ? -1 : a > b ? 1 : 0;

export function reviewDocumentPages(scopeId: string, pages: readonly DocumentEvidencePage[]) {
  if (!validDocumentIdentity(scopeId) || !pages.length || pages.length > MAX_COVERAGE_PAGES)
    throw new Error('Invalid document coverage input');
  const snapshotId = pages[0].snapshotId;
  if (!validDocumentIdentity(snapshotId)) throw new Error('Invalid snapshot identity');
  const byId = new Map<string,FinancialDocumentEvidence>();
  for (const [i,page] of pages.entries()) {
    if (page.snapshotId !== snapshotId || page.scopeId !== scopeId ||
      (page.last && i !== pages.length - 1) || page.rows.length > 250)
      throw new Error('Invalid page boundary or scope');
    for (const row of page.rows) {
      if (row.scopeId !== scopeId || !validDocumentIdentity(row.recordId) || byId.has(row.recordId))
        throw new Error('Invalid or repeated document identity across pages');
      byId.set(row.recordId,row);
      if (byId.size > MAX_COVERAGE_RECORDS) throw new Error('Document snapshot exceeds technical limit');
    }
  }
  const rows = [...byId.values()].sort((a,b)=>cmp(a.recordId,b.recordId));
  const groups = new Map<string,number[]>();
  const reverseRevision = new Map<string,number[]>();
  const positions = new Map(rows.map((r,i)=>[r.recordId,i]));
  function add(map:Map<string,number[]>,k:string,i:number) {
    const group=map.get(k);
    if(group) group.push(i); else map.set(k,[i]);
  }
  function keys(r:FinancialDocumentEvidence):string[] {
    const result:string[]=[];
    if(validDocumentIdentity(r.issuerId)&&validDocumentIdentity(r.number))
      result.push(key('business',r.issuerId,r.number));
    if(r.provider&&validDocumentIdentity(r.provider.namespace)&&validDocumentIdentity(r.provider.documentId))
      result.push(key('provider',r.provider.namespace,r.provider.documentId));
    return result;
  }
  for(const [i,row] of rows.entries()){
    for(const k of keys(row))add(groups,k,i);
    if(validDocumentIdentity(row.verifiedRevisionOf))add(reverseRevision,row.verifiedRevisionOf,i);
  }
  const pairs:DocumentReviewPair[]=[];
  let comparedPairs=0, matchedPairs=0, comparisonsLimited=false;
  outer: for(const [i,row] of rows.entries()){
    const candidates=new Set<number>();
    for(const k of keys(row))for(const j of groups.get(k)??[])if(j>i)candidates.add(j);
    for(const j of reverseRevision.get(row.recordId)??[])if(j>i)candidates.add(j);
    if(row.verifiedRevisionOf!==null){
      const j=positions.get(row.verifiedRevisionOf);
      if(j!==undefined&&j>i)candidates.add(j);
    }
    for(const j of [...candidates].sort((a,b)=>a-b)){
      if(comparedPairs>=MAX_CANDIDATE_COMPARISONS){comparisonsLimited=true;break outer;}
      comparedPairs++;
      const pair=compareDocumentEvidence(row,rows[j]);
      if(!pair)continue;
      matchedPairs++;
      if(pairs.length<DOCUMENT_REVIEW_MAX_PAIRS)pairs.push(pair);
    }
  }
  const incompleteRecords=rows.filter(r=>documentFieldValues(r).includes(null)).length;
  const reasons:CoverageReason[]=[];
  if(!pages[pages.length-1].last)reasons.push('source_not_exhausted');
  if(incompleteRecords)reasons.push('missing_fields');
  if(comparisonsLimited)reasons.push('comparison_limit');
  if(matchedPairs>pairs.length)reasons.push('result_limit');
  return {
    coverage:reasons.length?'partial' as const:'complete' as const,
    reasons, scannedRecords:rows.length,incompleteRecords,comparedPairs,
    // Observed only; with comparison limit this is not the final total.
    observedMatchedPairs:matchedPairs,pairs,
    automaticResolution:false as const,
  };
}
