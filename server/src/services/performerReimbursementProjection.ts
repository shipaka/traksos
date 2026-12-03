import type {Db,Queryable} from '../db/index.ts';
import {performerExpenseReimbursementEvidence} from './performerExpenseReimbursementEvidence.ts';
import {reconcilePerformerReimbursement,unknownReimbursement,type ReimbursementScope} from '../domain/performerReimbursementReconcile.ts';

// Internal dependency only. Adapter must read independently authenticated,
// complete canonical evidence from this transaction, never fetch live provider
// data or trust a performer request. No default positive evidence producer.
export type VerifiedReimbursementReader=(q:Queryable,scope:Readonly<ReimbursementScope>)=>Promise<unknown>;

export async function projectPerformerReimbursement(db:Db,actorId:string,expenseId:string,
  readVerified?:VerifiedReimbursementReader){
  if(db.driver!=='pg')throw new Error('Reimbursement projection requires PostgreSQL');
  return db.tx(async q=>{
    // Existing Db.tx begins a transaction before invoking this callback.
    // Scope and persisted independent evidence must share a read snapshot.
    await q.query('set transaction isolation level repeatable read read only');
    const context=await performerExpenseReimbursementEvidence(q,actorId,expenseId);
    let result=unknownReimbursement();
    // Incomplete target access cannot establish full coverage. Zero-value
    // shares remain in the exact target set if visible.
    if(readVerified&&context.basis!=='unlinked'&&context.unavailableMinor===0&&context.unlinkedMinor===0&&context.contexts.length>0){
      const count=context.basis==='allocated'?await q.one<{parts:number}>(`select jsonb_array_length(allocations) parts
        from performer_expense_allocation_versions where performer_id=$1 and expense_id=$2 and revision=$3 and action='save'`,
        [actorId,context.expenseId,context.revision]):{parts:1};
      const scope:ReimbursementScope={performerId:actorId,expenseId:context.expenseId,revision:context.revision,
        sourceAmountMinor:context.amountMinor,targets:context.contexts.map(c=>({orderId:c.orderId,costMinor:c.costMinor}))};
      // Separate clone prevents a producer from mutating the local scope used
      // to validate the response. No network effects in a retried DB callback.
      if(count?.parts===scope.targets.length){
        const evidence=await readVerified(q,structuredClone(scope));
        result=reconcilePerformerReimbursement(scope,evidence);
      }
    }
    return {version:1 as const,expenseId:context.expenseId,currency:'RUB' as const,
      sourceAmountMinor:context.amountMinor,revision:context.revision,
      evidenceBasis:'verified_client_payment_components' as const,...result,
      includeInLedgerTotals:false as const,includeInExpenseTotals:false as const};
  });
}
