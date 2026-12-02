import { readFileSync } from 'node:fs';
import { auditDeferredSitrak } from '../domain/deferredSitrakAudit.ts';

try {
  const source=readFileSync(new URL('../../data/dtc-candidates/sitrak/unresolved.json',import.meta.url));
  const registry=JSON.parse(readFileSync(new URL('../../../docs/dtc-review/SITRAK_DEFERRED_R4_20261202.json',import.meta.url),'utf8'));
  const report=auditDeferredSitrak(source,registry);
  console.log(JSON.stringify(report,null,2));
  if(!report.ok) process.exitCode=1;
} catch(error) {
  console.error(error instanceof Error?error.message:String(error));
  process.exitCode=1;
}
