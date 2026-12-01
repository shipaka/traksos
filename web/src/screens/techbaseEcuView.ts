export type EcuForm = { manufacturer:string; partNumber:string; revision:string };
export type EcuDisplayDocument = { id:string; title:string; audience:string; kind:string;
  componentMake:string|null; url:string; source:string; warning:string; access:string; language:string };
export type EcuDisplayCandidate = { document:EcuDisplayDocument; partNumber:string; revision:string;
  match:'exact'|'alias'; evidenceReference:string; reviewedOn:string };
export type EcuDisplayResult = { status:'unavailable'|'unknown'|'ambiguous'|'revision_required'|'identifier_match';
  candidates:EcuDisplayCandidate[] };
const statuses = ['unavailable','unknown','ambiguous','revision_required','identifier_match'] as const;
function record(v:unknown): v is Record<string,unknown> { return !!v && typeof v === 'object' && !Array.isArray(v); }
function identifier(v:unknown): string|null {
  if(typeof v !== 'string' || v.length > 80 || !/^[ A-Za-z0-9._/-]+$/.test(v)) return null;
  const n=v.trim().replace(/ +/g,' ').toUpperCase();
  return /[A-Z0-9]/.test(n) ? n : null;
}
export function ecuRequest(form:EcuForm) {
  const manufacturer=identifier(form.manufacturer), partNumber=identifier(form.partNumber);
  const revision=form.revision === '' ? undefined : identifier(form.revision);
  return manufacturer && partNumber && revision !== null ? { manufacturer,partNumber,...(revision ? {revision} : {}) } : null;
}
/** Use document metadata ONLY from the current authorized catalogue, not the
 * search response URL/title. Fail closed on incompatible or stale payloads. */
export function decodeEcuResult(value:unknown, form:EcuForm, docs:readonly EcuDisplayDocument[]):EcuDisplayResult|null {
  const q=ecuRequest(form);
  if(!q || !record(value) || !statuses.includes(value.status as typeof statuses[number]) ||
    value.compatibility !== 'unknown' || (value.coverage!=='partial' && value.coverage!=='unavailable') ||
    !Array.isArray(value.candidates) || value.candidates.length>50) return null;
  const status=value.status as EcuDisplayResult['status'];
  const positive=status==='identifier_match'||status==='revision_required';
  if(positive !== (value.candidates.length>0) ||
    (status==='unavailable') !== (value.coverage==='unavailable') ||
    (status==='identifier_match' && !q.revision) || (status==='revision_required' && !!q.revision)) return null;
  const result:EcuDisplayCandidate[]=[];
  const seen=new Set<string>();
  let identity:string|undefined;
  for(const item of value.candidates) {
    if(!record(item)||!record(item.document)||typeof item.document.id!=='string') return null;
    const docId=item.document.id;
    const doc=docs.find(d=>d.id===docId);
    const number=identifier(item.partNumber),rev=identifier(item.revision);
    if(!doc||seen.has(doc.id)||doc.audience!=='master'||doc.kind!=='component'||
      identifier(doc.componentMake)!==q.manufacturer||identifier(item.manufacturer)!==q.manufacturer||
      !number||!rev||(q.revision&&rev!==q.revision)||
      (item.match!=='exact'&&item.match!=='alias')||(item.match==='exact'&&number!==q.partNumber)||
      (item.match==='alias'&&number===q.partNumber)||
      typeof item.evidenceReference!=='string'||!item.evidenceReference.trim()||item.evidenceReference.length>240||
      typeof item.reviewedOn!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(item.reviewedOn)) return null;
    try { if(new URL(doc.url).protocol!=='https:')return null; } catch{return null;}
    const current=JSON.stringify([number,rev]);
    if(identity!==undefined&&identity!==current)return null;
    identity=current;seen.add(doc.id);
    result.push({document:doc,partNumber:number,revision:rev,match:item.match,evidenceReference:item.evidenceReference,reviewedOn:item.reviewedOn});
  }
  return {status,candidates:result};
}
