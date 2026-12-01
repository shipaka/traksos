import { readFile,stat } from 'node:fs/promises';
import { inspectSpnReference,stageSpnReference } from '../domain/sharedSpnReferenceIntake.ts';
import { createDb } from '../db/index.ts';
import { config } from '../config.ts';
async function main(){
  const args=process.argv.slice(2),apply=args[1]==='--apply';
  if(!args[0]||args.length!==(apply?2:1)||args[0].startsWith('-'))throw Error('Usage: tsx src/ops/importSharedSpnReference.ts reference.json [--apply]');
  if((await stat(args[0])).size>50_000_000)throw Error('File too large');
  const raw=await readFile(args[0],'utf8');
  const {records,...report}=inspectSpnReference(raw);
  if(!apply){console.log(JSON.stringify({...report,uniqueRows:records.length,mode:'dry-run'},null,2));return;}
  if(config.env==='production')throw Error('SPN reference intake disabled in production pending review');
  const db=await createDb(config.databaseUrl);
  try{console.log(JSON.stringify(await stageSpnReference(db,raw),null,2));}finally{await db.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
