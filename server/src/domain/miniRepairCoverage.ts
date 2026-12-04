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
