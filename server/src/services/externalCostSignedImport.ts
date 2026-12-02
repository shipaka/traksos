import {createHash} from 'node:crypto';
import type {Db} from '../db/index.ts';
import {bad,forbidden,conflict,type AuthUser} from '../http/router.ts';
import {config} from '../config.ts';
import {verifyExpensePackage,type ExpenseExportTrust} from '../domain/externalCostSignedPackage.ts';
import {importExternalExpenseDay,confirmExternalExpenseDay} from './externalCostImport.ts';

/** Internal adapter for an approved accounting export, not a public upload.
 * Two recoverable transactions: import invalidates coverage on mutation;
 * confirmation compares signed manifest against exact current revision.
 * A retry returns historical results and never re-certifies a changed day.
 */
export async function ingestSignedExternalExpenseDay(
  db:Db,actor:AuthUser,bytes:Uint8Array,signature:Uint8Array,trust:ExpenseExportTrust,
  now=()=>new Date(),
){
  if(config.sandboxInstance||!actor||actor.status!=='active'||!actor.roles.includes('admin'))throw forbidden();
  const clock=now();
  const checked=verifyExpensePackage(bytes,signature,trust,clock.toISOString().slice(0,10));
  if(checked.status!=='verified')throw bad('invalid_signed_expense_package','Пакет первички не прошёл проверку.');
  const p=checked.payload;
  // Stable package identity across key rotation. Different signed content
  // with the same package ID conflicts via the existing batch request hash.
  const batch=createHash('sha256').update(JSON.stringify([p.sourceId,p.packageId,p.scope.accountingKey,p.scope.serviceKey,p.scope.currency])).digest('hex');
  const common={...p.scope,day:p.day,reason:'Проверенный бухгалтерский пакет SHA-256 '+checked.payloadDigest};
  const imported=p.postings.length===0?null:await importExternalExpenseDay(db,actor,{
    ...common,batchKey:'signed-import:'+batch,postings:p.postings,
  },()=>clock);
  const revision=imported===null?0:imported.revision;
  if(revision===null)throw conflict('expense_revision_missing','Не удалось определить ревизию импортированных расходов.');
  const confirmation=await confirmExternalExpenseDay(db,actor,{
    ...common,batchKey:'signed-confirm:'+batch,expectedRevision:revision,
    reconciliationRef:'signed-export:'+checked.payloadDigest,manifest:p.manifest,usage:p.usage,
  },()=>clock);
  // Historical receipts, not an assertion that the current day is still complete.
  return {packageDigest:checked.payloadDigest,importReceipt:imported,confirmationReceipt:confirmation};
}
