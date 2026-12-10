import {test} from 'node:test';
import assert from 'node:assert/strict';
import {additionalNoticeDestination,legacyNoticeDestination,mayRetainNotificationSnapshot,noticeReadLabel,allReadResult,type HistoryNotice} from '../../web/src/screens/notificationReadPresentation20261209.ts';
const notice=(data:HistoryNotice['data']={},body='Номер 101'):HistoryNotice=>({id:1,title:'Заявка обновлена',body,kind:'general',created_at:'2026-12-09T00:00:00Z',read_at:null,data});
test('staff case has priority over order, without granting customer staff access',()=>{
  const n=notice({caseId:'case-1',orderId:'order-1'});
  for(const role of ['admin','moderator'])assert.equal(additionalNoticeDestination(n,[role]).path,'admin/case/case-1');
  assert.equal(additionalNoticeDestination(n,['client']).path,null);
  assert.equal(legacyNoticeDestination(n),'order/order-1');
  assert.match(additionalNoticeDestination(notice({caseId:'case-1'}),['client']).unavailable??'',/недоступно/);
});
test('ECU handoff uses exact existing route; malformed IDs cannot inject a route',()=>{
  assert.equal(additionalNoticeDestination(notice({handoffId:'handoff-1'}),['client']).path,'ecu-handoff/handoff-1');
  assert.equal(additionalNoticeDestination(notice({caseId:'../admin',handoffId:'https://example.com'}),['admin']).path,null);
  assert.equal(legacyNoticeDestination(notice({claimId:'claim-1',orderId:'order-1'})),'warranty/claim-1');
});
test('only explicit transient transport failures keep the same-session snapshot',()=>{
  for(const [status,code] of [[0,'network'],[429,'limit'],[503,'service_unavailable']] as const)assert.equal(mayRetainNotificationSnapshot(status,code),true);
  for(const [status,code] of [[401,'auth'],[403,'forbidden'],[409,'session_changed'],[0,'unknown'],[404,'not_found']] as const)assert.equal(mayRetainNotificationSnapshot(status,code),false);
});
test('read state and body distinguish identical titles and bulk result does not assume success',()=>{
  assert.notEqual(noticeReadLabel(notice({},'Номер 101')),noticeReadLabel(notice({},'Номер 102')));
  assert.match(noticeReadLabel(notice()),/Не прочитано/);
  assert.match(noticeReadLabel({...notice(),read_at:'2026-12-09'}),/Прочитано/);
  assert.match(allReadResult(null),/Не удалось подтвердить/);
  assert.match(allReadResult(0),/нет/);
  assert.match(allReadResult(3),/3/);
});
