import { open,readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseMiniResearchExport,MINI_REFERENCE_MAX_BYTES,MINI_RESEARCH_EXPORT_MAX_BYTES } from '../domain/miniReferenceSnapshot.ts';
import { checkMiniRepairExportParity } from '../domain/miniRepairExportParity.ts';

async function read(dir:string,version:number){
  const path=join(dir,'mini-reference-v'+version+'.json');
  const fd=await open(path,'r');
  try{
    const stat=await fd.stat();
    const maxBytes=version===2?MINI_RESEARCH_EXPORT_MAX_BYTES:MINI_REFERENCE_MAX_BYTES;
    if(!stat.isFile()||stat.size<1||stat.size>maxBytes)throw Error('Invalid snapshot size');
    const buf=Buffer.alloc(stat.size+1);
    let offset=0;
    while(offset<buf.length){
      const {bytesRead}=await fd.read(buf,offset,buf.length-offset,null);
      if(!bytesRead)break;offset+=bytesRead;
    }
    if(offset!==stat.size)throw Error('Snapshot changed');
    const checksum=await readFile(path+'.sha256','utf8');
    if(!/^[a-f0-9]{64}\n?$/.test(checksum))throw Error('Invalid checksum file');
    return parseMiniResearchExport(buf.subarray(0,offset),checksum.trim());
  }finally{await fd.close();}
}
async function main(){
  if(process.argv.length!==3)throw Error('Usage: checkMiniRepairExportParity.ts <export-directory>');
  const dir=process.argv[2];
  const a=await read(dir,1),b=await read(dir,2);
  console.log(JSON.stringify(checkMiniRepairExportParity(a,b),null,2));
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Parity check failed');process.exitCode=1;});
