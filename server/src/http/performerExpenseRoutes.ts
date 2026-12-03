import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { bad, forbidden, parse, type Router, type AuthedCtx } from './router.ts';
import { listPerformerExpenses, performerExpensePeriod, recordPerformerExpense,
  correctPerformerExpense, voidPerformerExpense, exportPerformerExpenses, listExpenseOrderOptions } from '../services/performerExpenses.ts';

import {performerExpenseReconciliation} from '../services/performerExpenseReconciliation.ts';

import {previewExpenseAllocation} from '../services/performerExpenseAllocation.ts';

const id=z.string().uuid();
const input=z.object({
  requestId:id,spentOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  category:z.enum(['fuel','materials','tolls','parking','other']),
  amountMinor:z.number().int().min(1).max(2147483647),
  orderId:id.nullable().optional()
}).strict();
const allocation=z.object({
  expenseId:id,expectedAmountMinor:z.number().int().min(1).max(2147483647),
  expectedSpentOn:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  purpose:z.enum(['tool','shared']),expectedReimbursementMinor:z.number().int().min(0).max(2147483647).nullable(),
  targets:z.array(z.object({orderId:id,weight:z.number().int().min(1).max(10000)}).strict()).min(2).max(20)
}).strict();
const empty=z.object({}).strict();
const path='/api/performer/expenses';

function query(c:AuthedCtx,allowed:readonly string[]) {
  const values:Record<string,string>=Object.create(null);
  c.query.forEach((value,key)=>{
    if(!allowed.includes(key)||Object.hasOwn(values,key))
      throw bad('bad_finance_period','Недопустимый или повторный параметр');
    values[key]=value;
  });
  return values;
}
function period(q:Record<string,string>) {
  if(!q.fromDate||!q.untilDate)throw bad('bad_finance_period','Укажите обе границы периода');
  return {fromDate:q.fromDate,untilDate:q.untilDate};
}
function visible(row:Awaited<ReturnType<typeof recordPerformerExpense>>) {
  const {requestId:_,...rest}=row;
  return rest;
}

// Isolated registrar: explicit dependency flag, no environment switch or app
// registration here. Do not enable until account/privacy lifecycle is reviewed.
export function registerPerformerExpenseRoutes(r:Router,db:Db,enabled=false) {
  if(enabled!==true||db.driver!=='pg')return;
  r.get(path+'/capability',['master','tow'],async(c:AuthedCtx)=>{
    query(c,[]);
    const actor=await db.one("select id from users where id=$1 and status='active' and deleted_at is null and delete_requested_at is null and admin_preview_until is null and ('master'=any(roles) or 'tow'=any(roles))",[c.user.id]);
    if(!actor)throw forbidden('Расходы доступны только действующему исполнителю');
    return {enabled:true,version:1};
  });
  r.get(path+'/period',['master','tow'],(c:AuthedCtx)=>{
    const p=period(query(c,['fromDate','untilDate']));
    return performerExpensePeriod(db,c.user.id,p.fromDate,p.untilDate);
  });
  r.get(path+'/orders',['master','tow'],(c:AuthedCtx)=>{
    const q=query(c,['fromDate','untilDate','afterDate','afterId','limit']);
    const p=period(q);
    if((q.afterDate===undefined)!==(q.afterId===undefined)||
      (q.limit!==undefined&&!/^[1-9][0-9]?$/.test(q.limit)))
      throw bad('bad_finance_period','Некорректная страница заявок');
    return listExpenseOrderOptions(db,c.user.id,p.fromDate,p.untilDate,
      q.afterDate===undefined?null:{createdOn:q.afterDate,id:q.afterId!},
      q.limit===undefined?30:Number(q.limit));
  });
  r.get(path+'/reconciliation',['master','tow'],(c:AuthedCtx)=>{
    const q=query(c,['fromDate','untilDate','afterOrderId','limit']);
    const p=period(q);
    if(q.limit!==undefined&&!/^[1-9][0-9]?$/.test(q.limit))
      throw bad('bad_finance_period','Некорректная страница сопоставления');
    return performerExpenseReconciliation(db,c.user.id,p,q.afterOrderId??null,
      q.limit===undefined?30:Number(q.limit));
  });
  r.get(path+'/export',['master','tow'],(c:AuthedCtx)=>{
    const p=period(query(c,['fromDate','untilDate']));
    return exportPerformerExpenses(db,c.user.id,p.fromDate,p.untilDate);
  });
  r.get(path,['master','tow'],(c:AuthedCtx)=>{
    const q=query(c,['fromDate','untilDate','afterDate','afterId','limit']);
    const p=period(q);
    if((q.afterDate===undefined)!==(q.afterId===undefined)||
      (q.limit!==undefined&&!/^[1-9][0-9]?$/.test(q.limit)))
      throw bad('bad_finance_period','Некорректная страница расходов');
    return listPerformerExpenses(db,c.user.id,p.fromDate,p.untilDate,
      q.afterDate===undefined?null:{spentOn:q.afterDate,id:q.afterId!},
      q.limit===undefined?30:Number(q.limit));
  });
  r.post(path+'/allocation-preview',['master','tow'],(c:AuthedCtx)=>{
    query(c,[]);
    return previewExpenseAllocation(db,c.user.id,parse(allocation,c.body));
  });
  r.post(path,['master','tow'],async(c:AuthedCtx)=>{
    query(c,[]);
    return visible(await recordPerformerExpense(db,c.user.id,parse(input,c.body)));
  });
  r.post(path+'/:id/correct',['master','tow'],async(c:AuthedCtx)=>{
    query(c,[]);
    return visible(await correctPerformerExpense(db,c.user.id,parse(id,c.params.id),parse(input,c.body)));
  });
  r.post(path+'/:id/void',['master','tow'],async(c:AuthedCtx)=>{
    query(c,[]);parse(empty,c.body);
    return visible(await voidPerformerExpense(db,c.user.id,parse(id,c.params.id)));
  });
}
