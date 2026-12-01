// Operator-only candidate intake; dry run is default. No publication or automatic approval.
import { readFile, stat } from 'node:fs/promises';
import { inspectIntake, stageIntake } from '../domain/sharedDtcIntake.ts';
import { createDb } from '../db/index.ts';
import { config } from '../config.ts';
async function main(){
  const args=process.argv.slice(2);
  const apply=args.includes('--apply');
  const paths=args.filter(a=>a!=='--apply');
  if(paths.length!==1 || paths[0].startsWith('-')) throw new Error('Usage: tsx src/ops/importSharedDtc.ts <package.json> [--apply]');
  const path=paths[0];
  if((await stat(path)).size>50_000_000) throw new Error('Package too large');
  const raw=await readFile(path,'utf8');
  const {unique,...report}=inspectIntake(raw);
  if(!apply){console.log(JSON.stringify({...report,uniqueRows:unique.length,mode:'dry-run'},null,2));return;}
  if(config.env==='production' && process.env.SHARED_DTC_INTAKE_SHA256!==report.batchSha256) throw new Error('Production intake requires audited SHA-256');
  const db=await createDb(config.databaseUrl);
  try{console.log(JSON.stringify(await stageIntake(db,raw),null,2));}
  finally{await db.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
