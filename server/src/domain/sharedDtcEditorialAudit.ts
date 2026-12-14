import {prepareEditorialPacket} from './sharedDtcEditorial.ts';

type Candidate=ReturnType<typeof prepareEditorialPacket>[number];
type DiagramBinding={recordId:string;recordRevision:string;applicabilityId:string;id:string;version:string};
const fields=['location','measurements','wiring','illustrations'] as const;
const unavailable=/^(нет данных|данных нет|нет подтвержд[её]нных данных|не подтвержден[аоы]?|неизвестно|no confirmed data|not available|unknown)[.!]?$/iu;
const linksOnly=/^(?:https?:\/\/[^\s]+\s*)+$/iu;
const missing=(s:string|null)=>s===null||unavailable.test(s.trim())||linksOnly.test(s.trim());
const uniqueSort=(arr:string[])=>[...new Set(arr)].sort();
const scopeKey=(c:Candidate)=>JSON.stringify([c.scope.protocol,c.scope.make,c.scope.ecu,c.scope.variant]);
type Group={make:string;ecu:string;variant:string;protocol:string;rows:number;uniqueCodes:number;
 sourceReview:number;missingChecks:number;location:number;measurements:number;wiring:number;illustrations:number;
 withoutCatalogDiagram:number;duplicates:number;conflicts:number};
const gapLabels=['проверки','расположение','измерения','проводка','описание иллюстрации'];
type ReviewSelection={make:string;ecu:string;variant?:string;protocol?:string;code?:string};
type ReviewTask={scope:Candidate['scope'];reason:'conflicting_rows'|'source_review'|'fill_verified_gaps';
 gaps:Array<'checks'|(typeof fields)[number]>;packetCopies:number;
 sources:{package:string;locator:string;evidence:Candidate['inputEvidence']}[];
 matchingDiagramRecordId:boolean;diagramApplicability:'not_verified';};
const priority={conflicting_rows:0,source_review:1,fill_verified_gaps:2} as const;
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;

/** Offline planning report. Never publishes or claims a candidate is confirmed. */
export function auditEditorialCatalog(packets:ReadonlyMap<string,unknown>,packages:ReadonlyMap<string,string>,bindings:readonly DiagramBinding[]=[], selection?:ReviewSelection){
 if(selection?.code!==undefined&&(!selection.code.trim()||!selection.variant?.trim()||!selection.protocol?.trim()))
  throw Error('A code query requires an exact protocol and ECU variant');
 const byId=new Map<string,{cards:Candidate[];packets:string[]}>();
 const invalidPackets:{packet:string;error:string}[]=[];
 const packetSummary:{packet:string;rows:number}[]=[];
 for(const packet of [...packets.keys()].sort()){
  try{
   const cards=prepareEditorialPacket(packets.get(packet),packages);
   packetSummary.push({packet,rows:cards.length});
   for(const c of cards){
    const same=byId.get(c.canonicalId)??{cards:[],packets:[]};
    same.cards.push(c);same.packets.push(packet);byId.set(c.canonicalId,same);
   }
  }catch(e){invalidPackets.push({packet,error:e instanceof Error?e.message:'Unknown preparation error'});}
 }
 const byBinding=new Map<string,Set<string>>();
 for(const b of bindings){
  if(!b.recordId||!/^[a-f0-9]{64}$/.test(b.recordRevision)||!b.applicabilityId||!b.id||!b.version)continue;
  const refs=byBinding.get(b.recordId)??new Set<string>();
  refs.add(JSON.stringify([b.id,b.version,b.recordRevision,b.applicabilityId]));byBinding.set(b.recordId,refs);
 }
 const groups=new Map<string,Group>(), overlaps:{kind:'copy'|'needs_compare';scope:Candidate['scope'];packets:string[]}[]=[];
 const selected:ReviewTask[]=[];
 for(const [id,item] of byId){
  const first=item.cards[0];
  const {code:_,...scope}=first.scope;
  const key=scopeKey(first);
  const g=groups.get(key)??{...scope,rows:0,uniqueCodes:0,sourceReview:0,missingChecks:0,
   location:0,measurements:0,wiring:0,illustrations:0,withoutCatalogDiagram:0,duplicates:0,conflicts:0};
  g.rows+=item.cards.length;g.uniqueCodes+=1;
  const differs=new Set(item.cards.map(c=>JSON.stringify([c.candidateId,c.reviewDraft.titleRu,c.reviewDraft.titleEn,c.reviewDraft.editorial]))).size>1;
  if(item.cards.length>1){
   if(differs)g.conflicts+=1;else g.duplicates+=1;
   overlaps.push({kind:differs?'needs_compare':'copy',scope:first.scope,packets:uniqueSort(item.packets)});
  }
  if(item.cards.some(c=>c.inputEvidence!=='verified'))g.sourceReview++;
  // Count an unresolved field once for this exact code. Alternatives cannot fill each other's gaps.
  if(item.cards.some(c=>missing(c.reviewDraft.editorial.ru.checks)))g.missingChecks++;
  for(const field of fields)if(item.cards.some(c=>missing(c.reviewDraft.editorial.ru[field])))g[field]++;
  if(!byBinding.has(id))g.withoutCatalogDiagram++;
  if(selection&&scope.make===selection.make&&scope.ecu===selection.ecu
     &&(!selection.variant||scope.variant===selection.variant)
     &&(!selection.protocol||scope.protocol===selection.protocol)
     &&(selection.code===undefined||first.scope.code===selection.code)){
   const gaps=(['checks',...fields] as const).filter(field=>item.cards.some(c=>missing(c.reviewDraft.editorial.ru[field])));
   const sources=[...new Map(item.cards.map(c=>{
    const ref={package:c.sourcePackage,locator:c.sourceLocator,evidence:c.inputEvidence};
    return [JSON.stringify(ref),ref] as const;
   })).entries()].sort(([a],[b])=>compare(a,b)).map(([,ref])=>ref);
   selected.push({scope:first.scope,reason:differs?'conflicting_rows':
    item.cards.some(c=>c.inputEvidence!=='verified')?'source_review':'fill_verified_gaps',
    gaps,packetCopies:item.cards.length,sources,matchingDiagramRecordId:byBinding.has(id),diagramApplicability:'not_verified'});
  }
  groups.set(key,g);
 }
 const sorted=[...groups.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,g])=>g);
 const reviewOrder=sorted.filter(g=>g.conflicts||g.sourceReview||g.missingChecks).sort((a,b)=>b.conflicts-a.conflicts||b.missingChecks-a.missingChecks||b.sourceReview-a.sourceReview);
 return {publication:'none' as const,manualRightsAndApplicabilityReview:true as const,
  packets:packets.size,checkedPackets:packetSummary.length,checkedRows:packetSummary.reduce((n,p)=>n+p.rows,0),
  distinctExactCodes:byId.size,invalidPackets,groups:sorted,overlaps,reviewOrder,gapLabels,
  diagramCountsAreRecordIdHintsOnly:true as const,
  ...(selection?{selection,selected:selected.sort((a,b)=>priority[a.reason]-priority[b.reason]
   ||Number(b.gaps.includes('checks'))-Number(a.gaps.includes('checks'))
   ||compare(JSON.stringify(a.scope),JSON.stringify(b.scope)))}:{})};
}
