import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validOrderFeedback,WORKS_TEXT_MAX,CONTEST_TEXT_MAX,findOpenOrderTicket,readOpenOrderTicket,hasApprovedTow,paymentDate} from '../../web/src/screens/orderRecoveryQa20261210.ts';
test('feedback length matches server maximum, whitespace alone is invalid',()=>{
  assert.equal(validOrderFeedback('x'.repeat(WORKS_TEXT_MAX),WORKS_TEXT_MAX),true);
  assert.equal(validOrderFeedback('x'.repeat(WORKS_TEXT_MAX+1),WORKS_TEXT_MAX),false);
  assert.equal(validOrderFeedback('x'.repeat(CONTEST_TEXT_MAX+1),CONTEST_TEXT_MAX),false);
  assert.equal(validOrderFeedback('     ',CONTEST_TEXT_MAX),false);
});
test('support read matches exact order ID, not ticket number or closed status',()=>{
  const rows=[{id:'other',order_id:'b',status:'open'},{id:'closed',order_id:'a',status:'closed'},{id:'correct',order_id:'a',status:'open'}];
  assert.equal(findOpenOrderTicket(rows,'a')?.id,'correct');
  assert.equal(findOpenOrderTicket(rows,'c'),null);
});
test('support reconciliation walks pages and stops at matching open ticket',async()=>{
  const pages:number[]=[];
  const ticket=await readOpenOrderTicket('a',123,async page=>{
    pages.push(page);
    return {page,status:'open',pageSize:30,total:31,items:page===1?Array.from({length:30},(_,i)=>({id:'ticket-'+i,order_id:'b',status:'open'})):[{id:'correct',order_id:'a',status:'open'}]};
  });
  assert.equal(ticket?.id,'correct');assert.deepEqual(pages,[1,2]);
});
test('unverified or failed support read does not become an empty result',async()=>{
  await assert.rejects(readOpenOrderTicket('a',123,async()=>({items:[]})));
  await assert.rejects(readOpenOrderTicket('a',123,async()=>{throw Error('offline');}));
});
test('approved tow recommendation supersedes generic tow entry',()=>{
  assert.equal(hasApprovedTow([{target_kind:'tow',status:'approved'}]),true);
  assert.equal(hasApprovedTow([{target_kind:'sto',status:'approved'},{target_kind:'tow',status:'pending'}]),false);
});
test('payment date is explicit Moscow time, invalid values do not fabricate timestamps',()=>{
  assert.match(paymentDate('2026-11-30T21:30:00Z')??'',/01\.12\.2026.*00:30.*МСК/);
  assert.equal(paymentDate(undefined),null);
  assert.equal(paymentDate('invalid'),null);
});

test('support recovery rejects truncated, duplicate and changing page snapshots',async()=>{
 const rows=Array.from({length:30},(_,i)=>({id:'ticket-'+i,order_id:null,status:'open'}));
 const result=(page:number,total:number,items:unknown[])=>({page,status:'open',pageSize:30,total,items});
 await assert.rejects(readOpenOrderTicket('a',123,async page=>result(page,1,[])));
 await assert.rejects(readOpenOrderTicket('a',123,async page=>result(page,0,[rows[0]])));
 await assert.rejects(readOpenOrderTicket('a',123,async page=>result(page,2,[rows[0],rows[0]])));
 await assert.rejects(readOpenOrderTicket('a',123,async page=>result(page,31,page===1?rows:[rows[0]])));
 await assert.rejects(readOpenOrderTicket('a',123,async page=>page===1?result(page,31,rows):result(page,30,[])));
 await assert.rejects(readOpenOrderTicket('a',123,async page=>result(page,1,[{...rows[0],status:'closed'}])));
 await assert.rejects(readOpenOrderTicket('a',123,async page=>result(page,1,[{id:'ticket',status:'open'}])));
 assert.equal(await readOpenOrderTicket('a',123,async page=>result(page,31,page===1?rows:[{...rows[0],id:'last'}])),null);
 assert.equal(await readOpenOrderTicket('a',123,async page=>result(page,0,[])),null);
});
