import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,parse,type Router,type AuthedCtx} from './router.ts';
import {readExpenseAllocationHistory,writeExpenseAllocation,recoverExpenseAllocation} from '../services/performerExpenseAllocationStore.ts';

import {performerExpenseReconciliation} from '../services/performerExpenseReconciliation.ts';

import {performerExpenseReimbursementEvidence} from '../services/performerExpenseReimbursementEvidence.ts';

import {allocationPilotEnabled,withAllocationPilot,type AllocationPilot} from '../services/performerExpenseAllocationAccess.ts';
import {isProd} from '../config.ts';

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
export function registerPerformerExpenseAllocationStoreRoutes(r:Router,db:Db,baseEnabled=false,pilot?:AllocationPilot){
  if(!pilot||!allocationPilotEnabled(db,baseEnabled,isProd,pilot))return false;
  r.get('/api/performer/expenses/allocation-capability',['master','tow'],(c:AuthedCtx)=>{
    query(c,[]);
    return withAllocationPilot(db,pilot,c,'capability',async()=>({enabled:true,version:1,mode:'versioned_allocation',reimbursementConfirmed:false}));
  });
  r.get('/api/performer/expenses/allocated-reconciliation',['master','tow'],(c:AuthedCtx)=>{
    const q=query(c,['fromDate','untilDate','afterOrderId','limit']);
    if(!q.fromDate||!q.untilDate)throw bad('bad_finance_period','Укажите обе границы периода');
    const period={fromDate:q.fromDate,untilDate:q.untilDate};
    const after=q.afterOrderId===undefined?null:parse(id,q.afterOrderId),limit=positive(q.limit,50)??30;
    return withAllocationPilot(db,pilot,c,'reconciliation',bound=>performerExpenseReconciliation(bound,c.user.id,period,after,limit,true));
  });
  r.get('/api/performer/expenses/reimbursement-evidence',['master','tow'],(c:AuthedCtx)=>{
    const q=query(c,['expenseId']),expenseId=parse(id,q.expenseId);
    return withAllocationPilot(db,pilot,c,'reimbursement',bound=>performerExpenseReimbursementEvidence(bound,c.user.id,expenseId));
  });
  r.post('/api/performer/expenses/allocation-recovery',['master','tow'],(c:AuthedCtx)=>{
    query(c,[]);
    const input=parse(command,c.body);
    return withAllocationPilot(db,pilot,c,'recovery',bound=>recoverExpenseAllocation(bound,c.user.id,input));
  });
  const path='/api/performer/expenses/allocation-versions';
  r.get(path,['master','tow'],(c:AuthedCtx)=>{
    const q=query(c,['expenseId','beforeRevision','limit']),expenseId=parse(id,q.expenseId);
    const before=positive(q.beforeRevision,2147483647),limit=positive(q.limit,50)??20;
    return withAllocationPilot(db,pilot,c,'history',bound=>readExpenseAllocationHistory(bound,c.user.id,expenseId,before,limit));
  });
  r.post(path,['master','tow'],(c:AuthedCtx)=>{
    query(c,[]);
    const input=parse(command,c.body);
    return withAllocationPilot(db,pilot,c,'write',bound=>writeExpenseAllocation(bound,c.user.id,input));
  });
  return true;
}
