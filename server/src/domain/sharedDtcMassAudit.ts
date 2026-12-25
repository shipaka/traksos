// A read-only batch preflight over the existing intake and editorial validators.
// A source candidate, a checked editorial draft and a published code are distinct.
import { inspectIntake, type IntakeRow } from './sharedDtcIntake.ts';
import { prepareEditorialPacket } from './sharedDtcEditorial.ts';
const key=(r:IntakeRow)=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code]);
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
export function auditSharedDtcMass(candidatePacks:ReadonlyMap<string,string>, editorialPacks:ReadonlyMap<string,string>){
  const parsedPacks=new Map<string,string>();
  const rows=new Map<string,{row:IntakeRow;packages:Set<string>}>();
  const identities=new Map<string,Set<string>>();
  const packets:{file:string;received:number;uniqueRows:number;conflicts:number;sha256:string}[]=[];
  const candidateFailures:{file:string;reason:string}[]=[];
  const nonIntakeFiles:{file:string;reason:string}[]=[];
  for(const [file,raw] of [...candidatePacks].sort(([a],[b])=>compare(a,b))){
    try{
      const input:unknown=JSON.parse(raw);
      // Explicit project-side evidence packages and adapter metadata are not DTC intake.
      const kind=input && typeof input==='object' && !Array.isArray(input) && 'kind' in input ? input.kind : null;
      if(kind==='measurement_reference_staging'||kind==='monitor_and_field_evidence_staging'||
          file==='sitrak/manifest.json'||file==='sitrak/unresolved.json'){
        nonIntakeFiles.push({file,reason:'Source evidence or unresolved adapter metadata; not a DTC intake packet'});continue;
      }
      const p=inspectIntake(raw); parsedPacks.set(file,raw);
      packets.push({file,received:p.received,uniqueRows:p.unique.length,conflicts:p.conflictingIdentities.length,sha256:p.batchSha256});
      for(const [id,row] of p.unique){
        const existing=rows.get(id)??{row,packages:new Set<string>()};existing.packages.add(file);rows.set(id,existing);
        const k=key(row);const descriptions=identities.get(k)??new Set<string>();descriptions.add(row.description);identities.set(k,descriptions);
      }
    }catch(e){candidateFailures.push({file,reason:message(e)});}
  }
  const conflicts=new Set([...identities].filter(([,v])=>v.size>1).map(([k])=>k));
  const editorialReports:{file:string;count:number}[]=[];
  const editorialFailures:{file:string;reason:string}[]=[];
  const editorialByCandidate=new Map<string,Set<string>>();
  const canonicalById=new Map<string,Set<string>>();
  for(const [file,raw] of [...editorialPacks].sort(([a],[b])=>compare(a,b))){
    try{
      const prepared=prepareEditorialPacket(JSON.parse(raw),parsedPacks);
      editorialReports.push({file,count:prepared.length});
      for(const card of prepared){
        const a=editorialByCandidate.get(card.candidateId)??new Set<string>();a.add(file);editorialByCandidate.set(card.candidateId,a);
        const b=canonicalById.get(card.canonicalId)??new Set<string>();b.add(card.candidateId);canonicalById.set(card.canonicalId,b);
      }
    }catch(e){editorialFailures.push({file,reason:message(e)});}
  }
  const byProtocol:Record<string,number>={};
  const queue=[...rows].sort(([a],[b])=>compare(a,b)).map(([id,{row,packages}])=>{
    byProtocol[row.protocol]=(byProtocol[row.protocol]??0)+1;
    const hasEditorial=editorialByCandidate.has(id);
    const conflict=conflicts.has(key(row));
    // A licence string in a locator is only an intake claim; a reviewer still
    // must verify the upstream permission, applicability and publication revision.
    const licenceHint=/CC BY 4\.0|creativecommons\.org\/licenses\/by\/4\.0/i.test(row.locator)?'CC_BY_4_0_CLAIM':'UNESTABLISHED';
    return {id,protocol:row.protocol,make:row.make,ecu:row.ecu,variant:row.variant,code:row.code,
      source:row.source,locator:row.locator,sourcePackages:[...packages].sort(compare),
      hasEditorial,licenceHint,conflict,status:conflict?'HOLD_CONFLICT':hasEditorial?'EDITORIAL_RIGHTS_REVIEW':'CANDIDATE_ONLY',publicationReady:false as const};
  });
  const rawRows=packets.reduce((n,p)=>n+p.received,0);
  return {summary:{candidateFiles:packets.length,rawRows,uniqueRows:rows.size,uniqueIdentities:identities.size,
    duplicateRows:rawRows-rows.size,conflictingIdentities:conflicts.size,byProtocol,
    licenceClaims:queue.filter(r=>r.licenceHint==='CC_BY_4_0_CLAIM').length,
    editorialFiles:editorialReports.length,editorialRows:editorialReports.reduce((n,r)=>n+r.count,0),
    editorialUniqueCandidateIds:editorialByCandidate.size,editorialUniqueCanonicalIds:canonicalById.size,
    duplicateEditorialCandidates:[...editorialByCandidate.values()].filter(v=>v.size>1).length,
    editorialCanonicalConflicts:[...canonicalById.values()].filter(v=>v.size>1).length,
    readyForPublication:0},packets,candidateFailures,nonIntakeFiles,editorialReports,editorialFailures,queue};
}
