import test from 'node:test';
import assert from 'node:assert/strict';
import {pointsLimitMinor,questionTextValid,invoiceMoscowDay,findLedgerTicket,financeRefreshEvent} from '../../web/src/screens/financeQa20261210.ts';
import {ledgerOperationMatches} from '../../web/src/screens/slaFinancePresentation20261209.ts';
test('point limit preserves decimal separator and refuses malformed values',()=>{
  assert.equal(pointsLimitMinor('32,50'),3250);assert.equal(pointsLimitMinor('32.5'),3250);
  assert.equal(pointsLimitMinor(''),null);assert.equal(pointsLimitMinor('3,250'),undefined);
  assert.equal(pointsLimitMinor('-1'),undefined);assert.equal(pointsLimitMinor('1 000'),undefined);
  assert.equal(pointsLimitMinor('0'),0);
});
test('question length matches server boundary without truncating draft',()=>{
  assert.equal(questionTextValid('a'.repeat(2000)),true);
  assert.equal(questionTextValid('a'.repeat(2001)),false);
  assert.equal(questionTextValid('  a '),false);
});
test('question readback is restricted to the requested ledger entry',()=>{
  assert.equal(findLedgerTicket([{id:1,ticket_id:'a'},{id:2,ticket_id:'b'}],2),'b');
  assert.equal(findLedgerTicket([{id:1,ticket_id:'a'}],2),null);
  assert.equal(findLedgerTicket(null,2),null);
});
test('finance refresh includes websocket recovery',()=>{
  assert.equal(financeRefreshEvent({type:'connection_restored'}),true);
  assert.equal(financeRefreshEvent({type:'balance'}),true);
  assert.equal(financeRefreshEvent({type:'chat'}),false);
});
test('invoice date is Moscow date and rejects ambiguous timestamps',()=>{
  assert.equal(invoiceMoscowDay('2026-11-30T21:30:00Z'),'1 декабря МСК');
  assert.equal(invoiceMoscowDay('2026-11-30T20:30:00Z'),'30 ноября МСК');
  assert.equal(invoiceMoscowDay('2026-11-30T21:30:00'),'Дата уточняется');
});
test('ledger lookup matches copied visible label and displayed date',()=>{
  const row={id:123,order_number:84931,created_at:'2026-11-30T21:30:00Z'};
  assert.equal(ledgerOperationMatches(row,'заявка №84931','1 дек., 00:30'),true);
  assert.equal(ledgerOperationMatches(row,'1 дек., 00:30','1 дек., 00:30'),true);
  assert.equal(ledgerOperationMatches(row,'операция №123','1 дек., 00:30'),true);
  assert.equal(ledgerOperationMatches(row,'999','1 дек., 00:30'),false);
});
