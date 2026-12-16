import test from 'node:test';
import assert from 'node:assert/strict';
import {COURIER_PICKUP_REASONS,canReportCourierPickupIssue,courierPickupHelpHref,readCourierPickupReason} from '../../web/src/screens/courierPickupSupport20261216.ts';

test('known pickup reasons create only a delivery-linked support draft',()=>{
  const id='11111111-2222-4333-8444-555555555555';
  for(const reason of COURIER_PICKUP_REASONS){
    const href=courierPickupHelpHref(id,reason.id);
    assert.ok(href.startsWith('#/support/new?'));
    const query=new URLSearchParams(href.split('?')[1]);
    assert.deepEqual([...query.keys()],['delivery','pickupIssue']);
    assert.equal(query.get('delivery'),id);
    assert.equal(readCourierPickupReason(query.get('pickupIssue')),reason);
    assert.match(reason.draft,/^Не удалось забрать отправление/);
  }
  for(const value of [null,'','__proto__','missing&order=fake','received','other\n']) assert.equal(readCourierPickupReason(value),undefined);
});

test('pickup failure is available only on a fresh assigned delivery',()=>{
  assert.equal(canReportCourierPickupIssue('assigned',true),true);
  assert.equal(canReportCourierPickupIssue('assigned',false),false);
  for(const value of ['picked_up','en_route','arrived','code_verified','received','cancelled',null,undefined]) assert.equal(canReportCourierPickupIssue(value,true),false);
});
