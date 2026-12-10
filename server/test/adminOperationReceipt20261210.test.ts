import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {adminIntentHash,readAdminReceipt,writeAdminReceipt,lookupAdminReceipt} from '../src/services/adminOperationReceipt20261210.ts';
function fixture(){
 const rows=new Map<string,{intent_hash:string;response:unknown}>();const calls:string[]=[];
 const q={query:async(sql:string,p:unknown[])=>{calls.push(sql);if(sql.startsWith('insert into admin_operation_receipts'))rows.set(JSON.stringify(p.slice(0,3)),{intent_hash:String(p[3]),response:p[4]});return [];},one:async(sql:string,p:unknown[])=>{calls.push(sql);return rows.get(JSON.stringify(p))??null;}} as unknown as Queryable;
 return {q,rows,calls};
}
test('same actor, operation and intent replays receipt, different intent rejects',async()=>{
 const {q}=fixture(),hash=adminIntentHash(['user',100,'test']);
 assert.equal(await readAdminReceipt(q,'actor','bonus','key',hash),null);
 await writeAdminReceipt(q,'actor','bonus','key',hash,{ok:true,balance:100});
 assert.deepEqual(await readAdminReceipt(q,'actor','bonus','key',hash),{ok:true,balance:100});
 await assert.rejects(readAdminReceipt(q,'actor','bonus','key',adminIntentHash(['user',200,'test'])));
 assert.equal(await readAdminReceipt(q,'other','bonus','key',hash),null);
 assert.equal(await readAdminReceipt(q,'actor','developer_report','key',hash),null);
 assert.deepEqual(await lookupAdminReceipt(q,'actor','bonus','key'),{receipt:{ok:true,balance:100}});
 assert.deepEqual(await lookupAdminReceipt(q,'other','bonus','key'),{receipt:null});
 assert.deepEqual(await lookupAdminReceipt(q,'actor','developer_report','key'),{receipt:null});
});
test('legacy callers without a request key do not create receipts',async()=>{
 const {q,calls}=fixture(),hash=adminIntentHash(['legacy']);
 assert.equal(await readAdminReceipt(q,'actor','bonus',undefined,hash),null);
 await writeAdminReceipt(q,'actor','bonus',undefined,hash,{ok:true});
 assert.equal(calls.length,0);
});
