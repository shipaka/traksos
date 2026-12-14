export interface FieldCandidate {
  id:string; category:'special-equipment'; subcategory:'hdd'; make:string; model:string;
  year:number; observedBuildMonth:string; engine:string; status:'editorial-pending';
  sourceIssue:number; sourceDate:string; scopeNote:string; title:string;
  aliases:string[]; cardPath:string; figurePath:string;
}
export function searchFieldCandidates(input?: {
  query?:string; category?:string; make?:string; model?:string; year?:number|null;
}): FieldCandidate[];
