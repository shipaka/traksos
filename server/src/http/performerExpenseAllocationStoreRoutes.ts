import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,parse,type Router,type AuthedCtx} from './router.ts';
import {readExpenseAllocationHistory,writeExpenseAllocation} from '../services/performerExpenseAllocationStore.ts';

import {performerExpenseReconciliation} from '../services/performerExpenseReconciliation.ts';

import {performerExpenseReimbursementEvidence} from '../services/performerExpenseReimbursementEvidence.ts';

const id=z.string().uuid();
const revision=z.number().int().min(0).max(2147483646);
const command=z.discriminatedUnion('action',[
  z.object({action:z.literal('save'),expenseId:id,requestId:id,expectedRevision:revision,
    expectedAmountMinor:z.number().int().min(1).max(2147483647),
    expectedSpentOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    purpose:z.enum(['tool','shared']),expectedReimbursementMinor:z.number().int().min(0).max(2147483647).nullable(),
    targets:z.array(z.object({orderId:id,weight:z.number().int().min(1).max(10000)}).strict()).min(2).max(20)}).strict(),
  z.object({action:z.literal('cancel'),expenseId:id,requestId:id,expectedRevision:revision.min(1)}).strict()
]);
function query(c:AuthedCtx,allowed:readonly string[]){
  const q:Record<string,string>=Object.create(null);
  c.query.forEach((v,k)=>{
    if(!allowed.includes(k)||Object.hasOwn(q,k))throw bad('bad_expense_allocation','Недопустимый параметр');
    q[k]=v;
  });
  return q;
}
function positive(raw:string|undefined,max:number):number|null{
  if(raw===undefined)return null;
  if(!/^[1-9][0-9]{0,9}$/.test(raw)||Number(raw)>max)
    throw bad('bad_expense_allocation','Некорректная страница истории');
  return Number(raw);
}

// Separate candidate registrar. Never mounted by the existing expense preview
// switch. Candidate schema, session checks and policy acceptance are prerequisites.
export function registerPerformerExpenseAllocationStoreRoutes(r:Router,db:Db,enabled=false){
  if(enabled!==true||db.driver!=='pg')return;
  r.get('/api/performer/expenses/allocation-capability',['master','tow'],async(c:AuthedCtx)=>{
    query(c,[]);
    const row=await db.one<{ready:boolean}>(`select to_regclass('performer_expense_allocation_versions') is not null ready
      from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null
      and admin_preview_until is null and ('master'=any(roles) or 'tow'=any(roles))`,[c.user.id]);
    if(!row||row.ready!==true)throw forbidden('Сохранение распределений недоступно');
    return {enabled:true,version:1,mode:'versioned_allocation',reimbursementConfirmed:false};
  });
  r.get('/api/performer/expenses/allocated-reconciliation',['master','tow'],(c:AuthedCtx)=>{
    const q=query(c,['fromDate','untilDate','afterOrderId','limit']);
    if(!q.fromDate||!q.untilDate)throw bad('bad_finance_period','Укажите обе границы периода');
    return performerExpenseReconciliation(db,c.user.id,{fromDate:q.fromDate,untilDate:q.untilDate},
      q.afterOrderId===undefined?null:parse(id,q.afterOrderId),positive(q.limit,50)??30,true);
  });
  r.get('/api/performer/expenses/reimbursement-evidence',['master','tow'],(c:AuthedCtx)=>{
    const q=query(c,['expenseId']);
    return performerExpenseReimbursementEvidence(db,c.user.id,parse(id,q.expenseId));
  });
  const path='/api/performer/expenses/allocation-versions';
  r.get(path,['master','tow'],(c:AuthedCtx)=>{
    const q=query(c,['expenseId','beforeRevision','limit']);
    return readExpenseAllocationHistory(db,c.user.id,parse(id,q.expenseId),
      positive(q.beforeRevision,2147483647),positive(q.limit,50)??20);
  });
  r.post(path,['master','tow'],(c:AuthedCtx)=>{
    query(c,[]);
    return writeExpenseAllocation(db,c.user.id,parse(command,c.body));
  });
}
