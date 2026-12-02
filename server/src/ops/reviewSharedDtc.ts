// Restricted operator command, NOT a user-facing endpoint. Separate publication required.
import { readFile } from 'node:fs/promises';
import { createDb } from '../db/index.ts';
import { config } from '../config.ts';
import { reviewCandidate } from '../domain/sharedDtcReview.ts';
async function main(){
  const [path,flag]=process.argv.slice(2);
  if(!path||flag!=='--apply'||process.argv.length!==4)throw Error('Usage: tsx src/ops/reviewSharedDtc.ts decision.json --apply');
  if(config.env==='production')throw Error('Review command disabled in production pending integration review');
  const input=JSON.parse(await readFile(path,'utf8'));
  const db=await createDb(config.databaseUrl);
  try{console.log(JSON.stringify(await reviewCandidate(db,input),null,2));}finally{await db.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
