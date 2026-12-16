import test from 'node:test';
import assert from 'node:assert/strict';
import {warrantyEventFor,normalizeHandoffCode,remedyState,remedyClientAction,inspectionRecordedTime} from '../../web/src/screens/warrantyCourierQa20261210.ts';
test('warranty events are scoped to order or known claim',()=>{
  assert.equal(warrantyEventFor({type:'warranty',orderId:'b'},'a'),false);
  assert.equal(warrantyEventFor({type:'warranty',orderId:'a'},'a'),true);
  assert.equal(warrantyEventFor({type:'warranty',claimId:'c'},'a','c'),true);
  assert.equal(warrantyEventFor({type:'connection_restored'},'a'),true);
});
test('courier normalizes digits before limiting length',()=>{
  assert.equal(normalizeHandoffCode('123 456'),'123456');
  assert.equal(normalizeHandoffCode(' 12-34-56 '),'123456');
  assert.equal(normalizeHandoffCode('1234567'),'123456');
});
test('inspection distinguishes journal evidence, record update and official inspection date',()=>{
  assert.match(inspectionRecordedTime({status:'completed',updated_at:'2026-12-10T02:12:34Z'},v=>v),/Последнее обновление записи/);
  assert.equal(inspectionRecordedTime({status:'sent_to_partner',updated_at:'2026-12-10T02:12:34Z'},v=>v),'');
  assert.match(inspectionRecordedTime({status:'completed'},v=>v),/нет подтверждённого времени/);
  const event=inspectionRecordedTime({status:'rejected',result_at:'2026-12-10T02:12:34Z',updated_at:'2026-12-11T02:12:34Z'},v=>v);
  assert.match(event,/Первое событие текущего результата в журнале TrakSOS: 2026-12-10T02:12:34Z/);
  assert.match(event,/не дата выдачи диагностической карты/);
  assert.doesNotMatch(event,/2026-12-11/);
});
test('warranty approval requires matching claim owner, current decision and zero charge',()=>{
  const claim={id:'c',orderId:'o',clientId:'u',status:'decision_recorded',decision:'repair_by_alternative'};
  const job={claimId:'c',sourceOrderId:'o',clientId:'u',status:'offered',clientChargeKopecks:0,fundingSource:'platform'};
  assert.equal(remedyClientAction(job,claim,'u'),'approve');
  assert.equal(remedyClientAction({...job,fundingSource:'performer_in_kind'},{...claim,decision:'repair_by_original'},'u'),'approve');
  assert.equal(remedyClientAction({...job,clientApprovedAt:'now'},claim,'u'),null);
  assert.equal(remedyClientAction({...job,status:'reported_done'},claim,'u'),'confirm');
  assert.equal(remedyClientAction(job,{...claim,status:'appealed'},'u'),null);
  assert.equal(remedyClientAction(job,claim,'other'),null);
  assert.equal(remedyClientAction({...job,clientChargeKopecks:10},claim,'u'),null);
  assert.equal(remedyClientAction({...job,sourceOrderId:'other'},claim,'u'),null);
  assert.match(remedyState(job),/Предложено/);
});
