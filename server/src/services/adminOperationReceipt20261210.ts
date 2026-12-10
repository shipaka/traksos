import {createHash} from 'node:crypto';
import type {Queryable} from '../db/index.ts';
import {conflict} from '../http/router.ts';
type Operation='bonus'|'developer_report';
export const adminIntentHash=(intent:unknown)=>createHash('sha256').update(JSON.stringify(intent)).digest('hex');
export async function readAdminReceipt<T>(q:Queryable,actor:string,operation:Operation,requestId:string|undefined,hash:string):Promise<T|null>{
  if(!requestId)return null;
  await q.query('select pg_advisory_xact_lock(hashtext($1))',['admin-receipt:'+actor+':'+operation+':'+requestId]);
  const prior=await q.one<{intent_hash:string;response:T}>('select intent_hash,response from admin_operation_receipts where actor_id=$1 and operation=$2 and request_id=$3',[actor,operation,requestId]);
  if(prior&&prior.intent_hash!==hash)throw conflict('operation_intent_changed','Этот номер операции уже использован для других данных');
  return prior?.response??null;
}
export async function writeAdminReceipt(q:Queryable,actor:string,operation:Operation,requestId:string|undefined,hash:string,response:unknown){
  if(requestId)await q.query('insert into admin_operation_receipts(actor_id,operation,request_id,intent_hash,response) values ($1,$2,$3,$4,$5)',[actor,operation,requestId,hash,response]);
}

export async function lookupAdminReceipt(q:Queryable,actor:string,operation:Operation,requestId:string){
  const row=await q.one<{response:unknown}>('select response from admin_operation_receipts where actor_id=$1 and operation=$2 and request_id=$3',[actor,operation,requestId]);
  return {receipt:row?.response??null};
}
