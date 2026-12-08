import { open,writeFile } from 'node:fs/promises';
import { MINI_RESEARCH_EXPORT_MAX_BYTES, parseMiniResearchExport } from '../domain/miniReferenceSnapshot.ts';
import { summarizeMiniRepairCoverage,listMiniRepairResearchGaps } from '../domain/miniRepairCoverage.ts';

// No network, database mutation, or automatic publication. Only validate a local staging export.
async function main() {
  const args=process.argv.slice(2);
  if(args.length<1 || args.length>3) throw new Error('Usage: npm -w server run check:mini-reference -- <snapshot.json> [sha256] [gap-output.json]');
  const fd=await open(args[0],'r');
  try {
    const info=await fd.stat();
    if(!info.isFile() || info.size<1 || info.size>MINI_RESEARCH_EXPORT_MAX_BYTES) throw new Error('Invalid snapshot file size');
    // Bound the read even if the file grows between stat and read.
    const raw=Buffer.alloc(info.size+1);
    let offset=0;
    while(offset<raw.length) {
      const {bytesRead}=await fd.read(raw,offset,raw.length-offset,null);
      if(!bytesRead) break;
      offset+=bytesRead;
    }
    if(offset!==info.size) throw new Error('Snapshot changed during read');
    const snapshot=parseMiniResearchExport(raw.subarray(0,offset),args[1]);
    const coverage=summarizeMiniRepairCoverage(snapshot);
    if(args[2])await writeFile(args[2],JSON.stringify(listMiniRepairResearchGaps(snapshot),null,2)+'\n',{flag:'wx'});
    const families=new Set(snapshot.rows.map(r=>r.family));
    const repairRows=snapshot.rows.filter(r=>r.repair);
    console.log(JSON.stringify({schema:snapshot.schema,publication:snapshot.publication,rowCount:snapshot.rowCount,
      families:families.size,repairRows:repairRows.length,reviewedPageRows:repairRows.filter(r=>r.repair?.originalPageReviewed).length,
      measurementRows:repairRows.filter(r=>r.repair?.measurements.length).length,
      wiringRows:repairRows.filter(r=>r.repair?.wiring).length,sha256:snapshot.sha256,
      coverage},null,2));
  } finally { await fd.close(); }
}
main().catch(error=>{console.error(error instanceof Error?error.message:'Validation failed'); process.exitCode=1;});
