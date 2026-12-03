import { readFileSync, statSync } from 'node:fs';
import { buildDeferredSitrakWorkbench, deferredSitrakDraftForm } from '../domain/deferredSitrakWorkbench.ts';

function readJson(path:string|URL):unknown{
  if(statSync(path).size>100_000_000)throw Error('Input file exceeds 100 MB');
  return JSON.parse(readFileSync(path,'utf8'));
}
try{
  const args=process.argv.slice(2);
  const mode=args.shift();
  if(mode!=='queue'&&mode!=='draft')throw Error('Usage: tsx src/ops/deferredSitrakWorkbench.ts queue [--evidence file] [--snapshot file] | draft <sourceRow> [--evidence file]');
  const sourceRow=mode==='draft'?Number(args.shift()):null;
  if(mode==='draft'&&(!Number.isSafeInteger(sourceRow)||Number(sourceRow)<=0))throw Error('Positive source row required');
  const flags=new Map<string,string>();
  while(args.length){
    const flag=args.shift()!,value=args.shift();
    if(!['--evidence','--snapshot'].includes(flag)||!value||value.startsWith('--')||flags.has(flag)||mode==='draft'&&flag==='--snapshot')throw Error('Invalid or duplicate option '+flag);
    flags.set(flag,value);
  }
  const source=readFileSync(new URL('../../data/dtc-candidates/sitrak/unresolved.json',import.meta.url));
  const registry=readFileSync(new URL('../../../docs/dtc-review/SITRAK_DEFERRED_R4_20261202.json',import.meta.url));
  const evidence=readJson(flags.get('--evidence')??new URL('../../../docs/dtc-review/SITRAK_DEFERRED_EVIDENCE_R6_20261202.json',import.meta.url));
  const snapshotPath=flags.get('--snapshot');
  const result=mode==='queue'
    ?buildDeferredSitrakWorkbench(source,registry,evidence,snapshotPath?readJson(snapshotPath):undefined)
    :deferredSitrakDraftForm(source,registry,evidence,sourceRow!);
  console.log(JSON.stringify(result,null,2));
}catch(error){
  console.error(error instanceof Error?error.message:String(error));process.exitCode=1;
}
