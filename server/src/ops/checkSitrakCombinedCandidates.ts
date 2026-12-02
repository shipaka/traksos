import { createHash } from 'node:crypto';
import { readFile,writeFile,mkdtemp,rm,readdir,stat } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createDb } from '../db/index.ts';
import { preflightSitrakEdition,type PreparedPackage } from '../domain/sitrakCombinedPreflight.ts';
import { compareSitrakWithDatabase } from '../services/sitrakDtcInventorySnapshot.ts';
import type { IntakeRow } from '../domain/sharedDtcIntake.ts';

const RAW='02fab48dde533fb1f66ad1a03ddae6fca790b7d7';
const AUDIT='5da6b87b7994c3112966f0be2c8fef8667fcb092';
const scripts=[
  ['buildSitrakCandidatePacks.mjs','d3b1047fc7406c1d0c9b310e12456ba16427fecf'],
  ['buildSitrakReviewedCandidates.mjs','8a8db5fb187c39d62403441c26006a789300099b'],
  ['buildSitrakPrimaryOnlyCandidates.mjs','630cac3e364c6ce24be413a4e7abba4b4e73698b'],
] as const;
const MAX=8_000_000;
const root=fileURLToPath(new URL('../../',import.meta.url));
export type Options={mode:'--offline'|'--postgres-read-only';baseline:string;additional:string};
export function parseArgs(args:readonly string[]):Options{
  if(args.length!==3||!['--offline','--postgres-read-only'].includes(args[0])||
    args.slice(1).some(x=>!x.trim()||x.startsWith('-')))throw Error('Usage: --offline|--postgres-read-only baseline-dir additional-dir');
  if(resolve(args[1])===resolve(args[2]))throw Error('Separate package directories required');
  return {mode:args[0] as Options['mode'],baseline:resolve(args[1]),additional:resolve(args[2])};
}
export function readOnlyDsn(env:NodeJS.ProcessEnv):string{
  const value=env.SITRAK_PREFLIGHT_READONLY_DATABASE_URL;
  if(!value)throw Error('Explicit read-only database URL required');
  let u:URL;
  try{u=new URL(value);}catch{throw Error('Invalid read-only database URL');}
  // Do not fall back to DATABASE_URL, default local DB, or implicit user.
  if(!['postgres:','postgresql:'].includes(u.protocol)||!u.hostname||!u.username||
     !u.pathname||u.pathname==='/'||u.hash)throw Error('Invalid read-only database URL');
  return value;
}
export function verifyBlob(raw:Buffer,expected:string){
  const actual=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
  if(actual!==expected)throw Error('Pinned input mismatch');
}
async function bounded(path:string){
  const info=await stat(path);
  if(!info.isFile()||info.size>MAX)throw Error('Invalid or oversized local input');
  const bytes=await readFile(path);
  if(bytes.length>MAX)throw Error('Oversized local input');
  return bytes;
}
export function packageNames(lane:PreparedPackage['lane']):string[]{
  if(lane!=='baseline'&&lane!=='additional')throw Error('Invalid lane');
  return Array.from({length:lane==='baseline'?4:3},(_,i)=>'part-'+String(i+1).padStart(2,'0')+'.json');
}
async function readLane(directory:string,lane:PreparedPackage['lane']):Promise<PreparedPackage[]>{
  const names=packageNames(lane);
  const actual=(await readdir(directory)).filter(x=>/^part-.*\.json$/i.test(x)).sort();
  if(JSON.stringify(actual)!==JSON.stringify(names))throw Error('Unexpected package file set');
  return Promise.all(names.map(async name=>({lane,raw:(await bounded(join(directory,name))).toString('utf8')})));
}
async function regenerate(){
  const temp=await mkdtemp(join(tmpdir(),'sitrak-preflight-'));
  try{
    // Private copies prevent checking one source revision and executing another.
    const source=join(temp,'source.json'),audit=join(temp,'audit.json');
    const raw=await bounded(join(root,'data/dtc-upstream/sitrak/error-codes.json'));
    const qa=await bounded(join(root,'data/dtc-audit/sitrak-qa-v1.json'));
    verifyBlob(raw,RAW);verifyBlob(qa,AUDIT);
    await writeFile(source,raw,{flag:'wx',mode:0o600});
    await writeFile(audit,qa,{flag:'wx',mode:0o600});
    for(const [name,sha] of scripts){
      const bytes=await bounded(join(root,'scripts',name));
      verifyBlob(bytes,sha);await writeFile(join(temp,name),bytes,{flag:'wx',mode:0o600});
    }
    const baseline=join(temp,'baseline'),additional=join(temp,'additional');
    const run=(name:string,args:string[])=>execFileSync(process.execPath,[join(temp,name),...args],
      {stdio:'ignore',timeout:120_000,env:{TMPDIR:temp,LANG:'C.UTF-8'}});
    run(scripts[1][0],[source,audit,baseline]);
    run(scripts[2][0],['--prepare-candidates',source,audit,additional]);
    const rows=(packs:PreparedPackage[]):IntakeRow[]=>packs.flatMap(p=>JSON.parse(p.raw).records as IntakeRow[]);
    return {baseline:rows(await readLane(baseline,'baseline')),additional:rows(await readLane(additional,'additional'))};
  }finally{await rm(temp,{recursive:true,force:true});}
}
export async function checkPrepared(options:Options,env:NodeJS.ProcessEnv){
  const packages=[...await readLane(options.baseline,'baseline'),...await readLane(options.additional,'additional')];
  const expected=await regenerate();
  const offline=preflightSitrakEdition(packages,expected,null);
  if(options.mode==='--offline')return offline;
  if(options.mode!=='--postgres-read-only')throw Error('Unknown mode');
  const dsn=readOnlyDsn(env);
  // Do not permit createDb's fallback to an offline store if pg is absent.
  await import('pg');
  const db=await createDb(dsn);
  try{return await compareSitrakWithDatabase(db,packages,expected);}
  finally{await db.close();}
}
async function main(){
  const options=parseArgs(process.argv.slice(2));
  if(options.mode==='--postgres-read-only')readOnlyDsn(process.env);
  const report=await checkPrepared(options,process.env);
  console.log(JSON.stringify(report,null,2));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  main().catch(()=>{
    // Do not print connection strings, SQL error details or source payloads.
    console.error('SITRAK preflight failed. Check mode, pinned files, package set and read-only database access. No import performed.');
    process.exitCode=1;
  });
}
