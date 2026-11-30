import type {DebtSnapshot,DebtClass,DebtDirection} from './debtObligations.ts';
import {projectBankReconciledObligations,type BankDebtSnapshot} from './debtBankReconciliation.ts';

type CalendarBucket={date:string|null;funds:DebtClass;direction:DebtDirection;count:number;amount:bigint};
const keyOf=(date:string|null,funds:DebtClass,direction:DebtDirection)=>JSON.stringify([date,funds,direction]);
/** Contractual due dates, NOT predicted bank receipt dates. Preserve overdue
 * dates and null deadlines instead of fabricating a payment schedule. */
export function projectDebtCalendar(debt:DebtSnapshot,bank:BankDebtSnapshot){
  const r=projectBankReconciledObligations(debt,bank);
  if(r.status!=='complete')return {status:'unknown' as const,reason:r.reason,items:[]};
  const buckets=new Map<string,CalendarBucket>();
  for(const item of r.items){
    const amount=BigInt(item.outstandingMinor);
    if(!item.includedInConfirmedTotals||amount===0n)continue;
    const k=keyOf(item.dueDay,item.funds,item.direction);
    let b=buckets.get(k);
    if(!b){b={date:item.dueDay,funds:item.funds,direction:item.direction,count:0,amount:0n};buckets.set(k,b);}
    b.count++;b.amount+=amount;
  }
  return {status:'complete' as const,asOfDay:r.scope.asOfDay,timezone:'Europe/Moscow' as const,
    items:[...buckets.values()].sort((a,b)=>{
      const x=a.date??'9999-99-99',y=b.date??'9999-99-99';
      return x<y?-1:x>y?1:a.funds.localeCompare(b.funds)||a.direction.localeCompare(b.direction);
    }).map(b=>({dueDay:b.date,funds:b.funds,direction:b.direction,obligationCount:b.count,
      outstandingMinor:b.amount.toString(),timing:b.date===null?'unknown_due':b.date<r.scope.asOfDay?'overdue':
        b.date===r.scope.asOfDay?'due_on_cutoff':'future'})),
    uncertainObligationCount:r.uncertainCount,actualPaymentSchedule:false as const};
}
