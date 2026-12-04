import type { MiniReferenceSnapshot,MiniReferenceRow } from './miniReferenceSnapshot.ts';

const PARTIAL=new Set(['spn_component_only','display_component_only','display_fault_type_only','display_reference_partial','observed_report_mid_code','observed_autocom_report_code']);
function incomplete(row:MiniReferenceRow){
  return PARTIAL.has(row.format)||row.family==='bulletin:MAN_FFR_DISPLAY_TYPE';
}
export function summarizeMiniRepairCoverage(snapshot:MiniReferenceSnapshot){
  function count(rows:readonly MiniReferenceRow[]){
    const eligible=rows.filter(r=>!incomplete(r));
    const withRepair=eligible.filter(r=>r.repair!=null);
    const measurements=withRepair.filter(r=>!!r.repair?.measurements.length).length;
    const wiring=withRepair.filter(r=>!!r.repair?.wiring).length;
    const reviewed=withRepair.filter(r=>!!r.repair?.originalPageReviewed).length;
    return {total:rows.length,partialOrObserved:rows.length-eligible.length,eligible:eligible.length,
      repair:withRepair.length,missingRepair:eligible.length-withRepair.length,measurements,
      wiring,reviewed,missingMeasurements:eligible.length-measurements,missingWiring:eligible.length-wiring,
      missingReview:eligible.length-reviewed};
  }
  const groups=new Map<string,MiniReferenceRow[]>();
  for(const row of snapshot.rows){
    const group=groups.get(row.family);
    if(group)group.push(row);else groups.set(row.family,[row]);
  }
  const families=[...groups].map(([family,rows])=>({family,...count(rows)}))
    .sort((a,b)=>b.missingRepair-a.missingRepair||b.missingMeasurements-a.missingMeasurements||a.family.localeCompare(b.family,'en'));
  return {schema:snapshot.schema,publication:snapshot.publication,sha256:snapshot.sha256,
    ...count(snapshot.rows),families};
}

/** Exact research queue, not proof every fault needs a measurement or wiring test.
 * Only v2 may be used: v1 has no repair field by design. */
export function listMiniRepairResearchGaps(snapshot:MiniReferenceSnapshot){
  if(snapshot.schema!==2)throw Error('Repair research gaps require schema 2');
  const rows=snapshot.rows.flatMap(row=>{
    const repair=row.repair;
    const flags:string[]=[];
    if(!repair)flags.push(incomplete(row)?'PARTIAL_OR_OBSERVED':'NO_REPAIR');
    else{
      if(repair.scope.includes('не заводская процедура ремонта'))flags.push('ORIENTATION_ONLY');
      if(!repair.originalPageReviewed)flags.push('PAGE_NOT_REVIEWED');
      if(!repair.measurements.length)flags.push('MEASUREMENTS_NOT_LISTED');
      if(!repair.wiring)flags.push('WIRING_NOT_LISTED');
    }
    if(!flags.length)return [];
    const priority=flags.some(f=>['PARTIAL_OR_OBSERVED','NO_REPAIR','ORIENTATION_ONLY'].includes(f))?'P1':'P2';
    return [{priority,family:row.family,format:row.format,code:row.code,description:row.description,
      flags,source:row.source,currentScope:repair?.scope??row.scope,currentChecks:repair?.checks??[]}];
  });
  const flagCounts:Record<string,number>={};
  for(const row of rows)for(const flag of row.flags)flagCounts[flag]=(flagCounts[flag]??0)+1;
  return {schema:2,publication:'research_only',sourceSha256:snapshot.sha256,
    sourceRowCount:snapshot.rowCount,rowCount:rows.length,flagCounts,rows};
}
