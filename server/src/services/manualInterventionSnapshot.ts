import {summarizeManualInterventions as summarize,type InterventionMetrics,type OperationObservation,type InterventionObservation} from '../domain/manualInterventionMetrics.ts';

type Coverage='complete'|'partial'|'unavailable';
export interface SnapshotScope {scopeId:string; fromMs:number; toMs:number}
interface Manifest {scope:SnapshotScope; revision:string; sources:readonly string[]}
export interface SnapshotPage {
  scope:SnapshotScope; revision:string; source:string; cursor:string|null; nextCursor:string|null;
  operationCoverage:Coverage; eventCoverage:Coverage;
  operations:readonly OperationObservation[]; interventions:readonly InterventionObservation[];
}
// This capability must be constructed by a trusted server adapter, never request JSON.
// It pins all canonical sources to a coherent authorized snapshot and resolves cross-source aliases.
export interface AuthorizedInterventionReader {
  open(scope:SnapshotScope):Promise<Manifest|null>;
  page(input:{scope:SnapshotScope;revision:string;source:string;cursor:string|null}):Promise<SnapshotPage>;
  stillAuthorized(input:{scope:SnapshotScope;revision:string}):Promise<boolean>;
}
const MAX_SOURCES=16,MAX_PAGES=64,MAX_PAGE_ROWS=500,MAX_TOTAL_ROWS=20_000;
const token=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v);
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8_640_000_000_000_000;
const same=(a:SnapshotScope|undefined,b:SnapshotScope)=>!!a&&a.scopeId===b.scopeId&&a.fromMs===b.fromMs&&a.toMs===b.toMs;
const validCoverage=(v:unknown):v is Coverage=>v==='complete'||v==='partial'||v==='unavailable';
const combine=(a:Coverage,b:Coverage):Coverage=>a==='unavailable'||b==='unavailable'?'unavailable':a==='partial'||b==='partial'?'partial':'complete';
function hidden(scope:SnapshotScope,invalid=false):InterventionMetrics{
  return summarize({fromMs:scope.fromMs,toMs:scope.toMs,operationCoverage:'unavailable',eventCoverage:'unavailable',
    operations:[],interventions:[],...(invalid?{fromMs:-1}:{})});
}
export async function readManualInterventionMetrics(scope:SnapshotScope,reader:AuthorizedInterventionReader):Promise<InterventionMetrics>{
  if(!scope||!token(scope.scopeId)||!time(scope.fromMs)||!time(scope.toMs)||scope.fromMs>=scope.toMs)
    return hidden({scopeId:'invalid',fromMs:0,toMs:1},true);
  const requested={...scope};
  try{
    const manifest=await reader.open({...requested});
    if(!manifest)return hidden(requested);
    if(!same(manifest.scope,requested)||!token(manifest.revision)||!Array.isArray(manifest.sources)||
      manifest.sources.length===0||manifest.sources.length>MAX_SOURCES||
      !manifest.sources.every(token)||new Set(manifest.sources).size!==manifest.sources.length)return hidden(requested,true);
    const revision=manifest.revision,sources=[...manifest.sources];
    const operations:OperationObservation[]=[],interventions:InterventionObservation[]=[];
    let opCoverage:Coverage='complete',eventCoverage:Coverage='complete',pages=0;
    for(const source of sources){
      let cursor:string|null=null;
      const seen=new Set<string>();
      do{
        if(++pages>MAX_PAGES)return hidden(requested);
        const p=await reader.page({scope:{...requested},revision,source,cursor});
        if(!p||!same(p.scope,requested)||p.revision!==revision||p.source!==source||p.cursor!==cursor||
          !(p.nextCursor===null||token(p.nextCursor))||!validCoverage(p.operationCoverage)||!validCoverage(p.eventCoverage)||
          !Array.isArray(p.operations)||!Array.isArray(p.interventions)||
          p.operations.length+p.interventions.length>MAX_PAGE_ROWS||
          p.operations.some(o=>!o||o.source!==source)||p.interventions.some(e=>!e||e.source!==source))
          return hidden(requested,true);
        if(operations.length+interventions.length+p.operations.length+p.interventions.length>MAX_TOTAL_ROWS)return hidden(requested);
        if(p.nextCursor!==null){
          if(seen.has(p.nextCursor)||p.nextCursor===cursor)return hidden(requested,true);
          seen.add(p.nextCursor);
        }
        // Copy only the typed projection; discard arbitrary provider metadata.
        for(const o of p.operations)operations.push({source:o.source,operationId:o.operationId,kind:o.kind,startedAtMs:o.startedAtMs});
        for(const e of p.interventions)interventions.push({source:e.source,operationId:e.operationId,eventId:e.eventId,
          occurredAtMs:e.occurredAtMs,reason:e.reason,result:e.result,measuredMinutes:e.measuredMinutes});
        opCoverage=combine(opCoverage,p.operationCoverage);
        eventCoverage=combine(eventCoverage,p.eventCoverage);
        cursor=p.nextCursor;
      }while(cursor!==null);
    }
    const report=summarize({fromMs:requested.fromMs,toMs:requested.toMs,operationCoverage:opCoverage,
      eventCoverage,operations,interventions});
    if(await reader.stillAuthorized({scope:{...requested},revision})!==true)return hidden(requested);
    return report;
  }catch{
    // Do not leak provider errors, identities or partial counts after an authorization/transport failure.
    return hidden(requested);
  }
}
