import {test} from 'node:test';
import assert from 'node:assert/strict';
import {partnerPcSelected,partnerPcPolicyExpiry} from '../../web/src/screens/partnerPcQueuePresentation20261211.ts';
test('explicit selection is not replaced when a case moves or access ends',()=>{
  const first={id:'a'},second={id:'b'};
  assert.equal(partnerPcSelected([first,second],''),first);
  assert.equal(partnerPcSelected([first,second],'b'),second);
  assert.equal(partnerPcSelected([first],'b'),undefined);
  assert.equal(partnerPcSelected([],'b'),undefined);
  assert.equal(partnerPcSelected([second,first],'a'),first);
});
test('policy expiry is a civil date, never a visit time or timezone conversion',()=>{
  assert.equal(partnerPcPolicyExpiry('2027-12-10'),'10.12.2027');
  assert.equal(partnerPcPolicyExpiry('2027-12-10T00:00:00.000Z'),'10.12.2027');
  assert.equal(partnerPcPolicyExpiry('2027-02-29'),null);
  assert.equal(partnerPcPolicyExpiry(null),null);
  assert.equal(partnerPcPolicyExpiry('bad'),null);
});
