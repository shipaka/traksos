import { readFileSync } from 'node:fs';
import { inspectDeferredSitrakEvidence } from '../domain/deferredSitrakEvidence.ts';

try {
  const args=process.argv.slice(2);
  if(args.length>1||args.some(a=>a.startsWith('--')))throw Error('Usage: tsx src/ops/inspectDeferredSitrakEvidence.ts [evidence.json]');
  const source=readFileSync(new URL('../../data/dtc-candidates/sitrak/unresolved.json',import.meta.url));
  const registry=readFileSync(new URL('../../../docs/dtc-review/SITRAK_DEFERRED_R4_20261202.json',import.meta.url));
  const path=args[0]??new URL('../../../docs/dtc-review/SITRAK_DEFERRED_EVIDENCE_R6_20261202.json',import.meta.url);
  const input=JSON.parse(readFileSync(path,'utf8'));
  const report=inspectDeferredSitrakEvidence(source,registry,input);
  console.log(JSON.stringify(report,null,2));
} catch(error) {
  console.error(error instanceof Error?error.message:String(error));
  process.exitCode=1;
}
