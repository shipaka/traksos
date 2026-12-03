import { open,realpath } from 'node:fs/promises';
import { isAbsolute,resolve,relative } from 'node:path';
import { MINI_REFERENCE_MAX_BYTES } from '../domain/miniReferenceSnapshot.ts';
import { signRepairSnapshot } from '../domain/miniRepairSigning.ts';

// Run locally on a trusted signing host. No upload, database write or publication.
// Private key is never printed. Passphrase (if encrypted) is read from environment.
async function boundedFile(path:string,limit:number):Promise<Buffer>{
  const fd=await open(path,'r');
  try{
    const s=await fd.stat();
    if(!s.isFile()||s.size<1||s.size>limit)throw Error('Invalid input file size');
    const buf=Buffer.alloc(s.size+1);let offset=0;
    while(offset<buf.length){const {bytesRead}=await fd.read(buf,offset,buf.length-offset,null);if(!bytesRead)break;offset+=bytesRead;}
    if(offset!==s.size)throw Error('Input changed during read');
    return buf.subarray(0,offset);
  }finally{await fd.close();}
}
async function main(){
  const [snapshot,versionText,keyPath,...rest]=process.argv.slice(2);
  if(!snapshot||!versionText||!keyPath||rest.length||!/^[1-9][0-9]{0,9}$/.test(versionText)||!isAbsolute(keyPath))
    throw Error('Usage: npm -w server run sign:mini-repair -- <v2.json> <version> <absolute-private-key.pem>');
  const keyReal=await realpath(keyPath);
  const cwd=await realpath(process.cwd());
  const root=await realpath(resolve(cwd,'..'));
  const rel=relative(root,keyReal);
  if(rel===''||(!rel.startsWith('..'+requireSeparator())&&rel!=='..'&&!isAbsolute(rel)))throw Error('Keep private signing key outside repository');
  const snapshotPath=resolve(process.env.INIT_CWD || cwd,snapshot);
  const raw=await boundedFile(snapshotPath,MINI_REFERENCE_MAX_BYTES);
  const key=await boundedFile(keyReal,65536);
  try{
    const r=signRepairSnapshot(raw,Number(versionText),key,process.env.MINI_REPAIR_SIGNING_PASSPHRASE);
    console.log(JSON.stringify({publication:'research_only',rowCount:r.rowCount,repairRows:r.repairRows,
      manifest:r.manifest,publicSpki:r.publicSpki,enabled:false},null,2));
  }finally{key.fill(0);}
}
function requireSeparator(){return process.platform==='win32'?'\\':'/';}
main().catch(e=>{console.error(e instanceof Error?e.message:'Signing failed');process.exitCode=1;});
