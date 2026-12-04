import type { MiniReferenceSnapshot } from './miniReferenceSnapshot.ts';

// Schema 2 may enrich an existing row, never silently change its identity,
// original description, source or applicability. Changes to base data must
// enter both exports in the same source revision.
export function checkMiniRepairExportParity(v1:MiniReferenceSnapshot,v2:MiniReferenceSnapshot){
  if(v1.schema!==1||v2.schema!==2)throw Error('Expected snapshot schemas 1 and 2');
  if(v1.rowCount!==v2.rowCount)throw Error('Snapshot row counts differ');
  const fields=['family','format','code','description','source','scope'] as const;
  for(let i=0;i<v1.rowCount;i++){
    const a=v1.rows[i],b=v2.rows[i];
    for(const field of fields)if(a[field]!==b[field])throw Error('Snapshot base mismatch at row '+(i+1)+' field '+field);
  }
  return {publication:'research_only',rowCount:v1.rowCount,baseRecordsIdentical:true,
    repairRows:v2.rows.filter(r=>r.repair!=null).length,v1Sha256:v1.sha256,v2Sha256:v2.sha256};
}
