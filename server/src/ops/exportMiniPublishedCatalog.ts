import { readFile,writeFile,rename,rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createDb } from '../db/index.ts';
import { config } from '../config.ts';
import { readPublishedDtc } from '../domain/sharedDtcCatalog.ts';
import { encodeMiniPublishedCatalog } from '../domain/miniPublishedCatalog.ts';

async function main(){
  const [destination,sequenceText,daysText,...extra]=process.argv.slice(2);
  if(!destination||!sequenceText||!daysText||extra.length||!/^\d+$/.test(sequenceText)||!/^[1-7]$/.test(daysText))
    throw Error('Usage: tsx src/ops/exportMiniPublishedCatalog.ts <destination.bin> <monotonic sequence> <valid days 1-7>');
  const keyPath=process.env.MINI_CATALOG_SIGNING_KEY_FILE;
  if(!keyPath)throw Error('Explicit catalogue signing key file required');
  const key=await readFile(keyPath,'utf8');
  const db=await createDb(config.databaseUrl);
  const temporary=destination+'.'+randomUUID()+'.tmp';
  try {
    const records=await readPublishedDtc(db,['driver'],{audience:'driver',protocol:'J1939'});
    const issued=Math.floor(Date.now()/1000);
    const result=encodeMiniPublishedCatalog(records,Number(sequenceText),issued,issued+Number(daysText)*86400,key);
    await writeFile(temporary,result.envelope,{flag:'wx',mode:0o600});
    await rename(temporary,destination);
    console.log(JSON.stringify({sequence:result.sequence,rows:result.rows,bytes:result.envelope.length}));
  }finally{await rm(temporary,{force:true});await db.close();}
}
main().catch(e=>{console.error(e instanceof Error?e.message:String(e));process.exitCode=1;});
