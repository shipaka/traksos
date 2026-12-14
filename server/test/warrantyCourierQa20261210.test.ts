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
test('inspection timestamp is a terminal event, never an official inspection date',()=>{
  const result='2026-12-10T02:12:34Z',updated='2026-12-11T03:12:34Z';
  for(const status of ['completed','rejected']){
    const label=inspectionRecordedTime({status,result_at:result,updated_at:updated},v=>v);
    assert.ok(label.includes(result)&&!label.includes(updated));
    assert.match(label,/не дата выдачи диагностической карты/);
    const legacy=inspectionRecordedTime({status,updated_at:updated},v=>v);
    assert.match(legacy,/Дата фиксации результата не подтверждена/);
    assert.ok(legacy.includes(updated));
  }
  assert.equal(inspectionRecordedTime({status:'sent_to_partner',result_at:result},v=>v),'');
  assert.match(inspectionRecordedTime({status:'completed',result_at:'invalid'},v=>v),/Дата фиксации результата не подтверждена/);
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
