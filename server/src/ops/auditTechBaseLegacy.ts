// Read-only by default. Local, explicitly isolated staging only; never publishes.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { auditLegacySources, sourceKind, candidateAdmission, type LegacySource } from '../domain/techBaseLegacyInventory.ts';
import { stageIntake } from '../domain/sharedDtcIntake.ts';

async function main(){
  const args=process.argv.slice(2);
  if(args.length!==2&&args.length!==4 || args[0]!=='--out' || !args[1] ||
      (args.length===4&&(args[2]!=='--sandbox-stage'||! /^[a-f0-9]{64}$/.test(args[3]))))
    throw Error('Usage: tsx src/ops/auditTechBaseLegacy.ts --out <new-local-directory> [--sandbox-stage <inventorySha256>]');
  const root=execFileSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'}).trim();
  const revision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  const paths=execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8',maxBuffer:20_000_000}).split('\0').filter(p=>p&&sourceKind(p));
  const sources:LegacySource[]=[];
  for(const path of paths)sources.push({path,bytes:await readFile(resolve(root,path))});
  const result=auditLegacySources(sources);
  const {rows,...report}=result;
  const out=resolve(args[1]);
  // New directory only: do not silently overwrite an earlier archival report.
  await mkdir(out,{mode:0o700});
  await writeFile(resolve(out,'inventory.json'),JSON.stringify({revision,...report},null,2),{flag:'wx',mode:0o600});
  await writeFile(resolve(out,'occurrences.ndjson'),rows.map(r=>JSON.stringify(r)).join('\n')+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify({revision,inventorySha256:result.inventorySha256,...result.summary},null,2));
  if(args.length===2)return;
  if(args[3]!==result.inventorySha256)throw Error('Inventory changed; inspect the new dry-run before staging');
  const {config}=await import('../config.ts');
  if(config.env==='production'||!config.sandboxInstance||!process.env.DATABASE_URL)
    throw Error('Staging requires explicit isolated non-production database');
  const target=new URL(config.databaseUrl);
  if(!['localhost','127.0.0.1','[::1]'].includes(target.hostname))
    throw Error('Only local isolated PostgreSQL is permitted by this operator');
  const {createDb}=await import('../db/index.ts');
  const ready=new Set(result.files.filter(f=>f.state==='candidate_ready').map(f=>f.path));
  // Validate admission of all planned packages before the first DB mutation.
  const selected=sources.filter(s=>ready.has(s.path));
  for(const s of selected)if(candidateAdmission(s)!=='candidate')throw Error('Invalid stage plan');
  const db=await createDb(config.databaseUrl);
  try{
    // One transaction per existing package; the underlying importer batches rows
    // and is idempotent. Persist receipts as we go so interruption is recoverable.
    for(const s of selected){
      const receipt=await stageIntake(db,s.bytes.toString('utf8'));
      await writeFile(resolve(out,'stage-receipts.ndjson'),JSON.stringify({path:s.path,...receipt})+'\n',{flag:'a',mode:0o600});
    }
  }finally{await db.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
