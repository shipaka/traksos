// Stage alias evidence only after primary candidates. No public lookup or automatic merge.
import { readFile,stat } from 'node:fs/promises';
import { inspectAliasIntake,stageAliasIntake } from '../domain/sharedDtcAliasIntake.ts';
import { createDb } from '../db/index.ts';
import { config } from '../config.ts';
async function main(){
  const args=process.argv.slice(2),apply=args[1]==='--apply';
  if(!args[0]||args.length!==(apply?2:1)||args[0].startsWith('-'))throw Error('Usage: tsx src/ops/importSharedDtcAliases.ts package.json [--apply]');
  if((await stat(args[0])).size>50_000_000)throw Error('Package too large');
  const raw=await readFile(args[0],'utf8');
  const {aliases,...report}=inspectAliasIntake(raw);
  if(!apply){console.log(JSON.stringify({...report,aliasRows:aliases.length,mode:'dry-run'},null,2));return;}
  if(config.env==='production')throw Error('Alias intake disabled in production pending review');
  const db=await createDb(config.databaseUrl);
  try{console.log(JSON.stringify(await stageAliasIntake(db,raw),null,2));}finally{await db.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
