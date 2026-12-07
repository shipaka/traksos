import { open } from 'node:fs/promises';
import { MINI_MANUAL_MAX_BYTES,parseMiniManualFacts,createMiniManualFactsIndex } from '../domain/miniManualFacts.ts';

async function main(){
  const [path,checksum,...rest]=process.argv.slice(2);
  if(!path||!checksum||rest.length)throw Error('Usage: checkMiniManualFacts <snapshot> <sha256>');
  const fd=await open(path,'r');
  try{
    const stat=await fd.stat();
    if(!stat.isFile()||stat.size<1||stat.size>MINI_MANUAL_MAX_BYTES)throw Error('Invalid snapshot file size');
    const raw=Buffer.alloc(stat.size+1);
    let offset=0;
    while(offset<raw.length){
      const {bytesRead}=await fd.read(raw,offset,raw.length-offset,null);
      if(!bytesRead)break;
      offset+=bytesRead;
    }
    if(offset!==stat.size)throw Error('Snapshot changed during read');
    const s=parseMiniManualFacts(raw.subarray(0,offset),checksum);
    const index=createMiniManualFactsIndex(s);
    console.log(JSON.stringify({publication:s.publication,recordType:s.recordType,rowCount:s.rowCount,groups:index.groupIds.length,
      circuits:s.rows.filter(r=>r.kind==='circuit').length,conflicts:s.rows.filter(r=>r.kind==='conflict').length,sha256:s.sha256},null,2));
  }finally{await fd.close();}
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Validation failed');process.exitCode=1;});
