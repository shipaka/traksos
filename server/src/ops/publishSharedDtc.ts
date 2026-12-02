// First publication operator tool. No production writes until integration review.
import { readFile,stat } from 'node:fs/promises';
import { createDb } from '../db/index.ts';
import { config } from '../config.ts';
import { publishCandidate } from '../domain/sharedDtcPublish.ts';
async function main(){
  const args=process.argv.slice(2),apply=args[1]==='--apply';
  if(!args[0]||args.length>(apply?2:1)||args[0].startsWith('-'))throw Error('Usage: tsx src/ops/publishSharedDtc.ts decision.json [--apply]');
  if(apply&&config.env==='production')throw Error('Publication disabled in production pending integration review');
  if((await stat(args[0])).size>2_000_000)throw Error('Decision file too large');
  const input=JSON.parse(await readFile(args[0],'utf8'));
  const db=await createDb(config.databaseUrl);
  try{console.log(JSON.stringify(await publishCandidate(db,input,apply),null,2));}finally{await db.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
