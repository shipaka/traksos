import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateAdvertisingChannelMetrics as calculate} from '../src/domain/advertisingChannelMetrics.ts';

const campaign = '3b241101-e2bb-4255-8caf-4136c566a962';
const other = '8a241101-e2bb-4255-8caf-4136c566a962';
const row = {
  bucket: campaign, visits: 100, registrations: 20, submittedOrders: 8, paidOrders: 3,
  netCommissionKopecks: '12500', adCostKopecks: '5000',
};
test('separate funnel milestones, net commission and advertising expense', () => {
  const [result] = calculate([row], [campaign]);
  assert.deepEqual(result, {...row, netCommissionToAdSpend: '2.5000'});
  assert.equal(calculate([{...row, paidOrders: 12}], [campaign])[0].paidOrders, 12);
});
test('unknown evidence, measured zero, and no data remain different', () => {
  const [result] = calculate([{...row, visits: null, paidOrders: 0,
    netCommissionKopecks: null, adCostKopecks: '0'}], [campaign]);
  assert.equal(result.visits, null);
  assert.equal(result.paidOrders, 0);
  assert.equal(result.netCommissionToAdSpend, null);
  assert.equal(calculate([{...row, netCommissionKopecks: '0'}], [campaign])[0].netCommissionToAdSpend, '0.0000');
  assert.equal(calculate([{...row, adCostKopecks: '0'}], [campaign])[0].netCommissionToAdSpend, null);
  assert.equal(calculate([{...row, adCostKopecks: null}], [campaign])[0].netCommissionToAdSpend, null);
  assert.deepEqual(calculate([], [campaign]), []);
});
test('signed commission corrections and exact large integer arithmetic', () => {
  const get = (netCommissionKopecks: string, adCostKopecks: string) =>
    calculate([{...row, netCommissionKopecks, adCostKopecks}], [campaign])[0].netCommissionToAdSpend;
  assert.equal(get('-1','6'), '-0.1667');
  assert.equal(get('1','32'), '0.0313');
  assert.equal(get('-1','32'), '-0.0313');
  assert.equal(get('-1','100000'), '0.0000');
  assert.equal(get('999999999999999999','1'), '999999999999999999.0000');
});
test('direct and unknown remain separate, no campaign guesses or double rows', () => {
  assert.deepEqual(calculate([{...row,bucket:'unknown'},row,{...row,bucket:'direct'}], [campaign])
    .map(r => r.bucket), [campaign,'direct','unknown']);
  assert.throws(() => calculate([row,row], [campaign]), /Duplicate/);
  assert.throws(() => calculate([row], [campaign,campaign]), /Duplicate/);
  assert.throws(() => calculate([{...row,bucket:other}], [campaign]), /Unregistered/);
});
test('reject extra sensitive fields, noninteger counts and ambiguous money', () => {
  for (const bad of [
    {...row, email:'private@example.invalid'}, {...row,bucket:'https://example.invalid/?token=private'},
    {...row, visits:-1}, {...row, visits:1.5}, {...row, paidOrders:Number.MAX_SAFE_INTEGER+1},
    {...row, adCostKopecks:'-1'}, {...row, netCommissionKopecks:12500},
    {...row, netCommissionKopecks:'1e3'}, {...row, netCommissionKopecks:'00'},
    {...row, adCostKopecks:'1.20'}, {...row, visits:undefined}, null,
  ]) assert.throws(() => calculate([bad], [campaign]), /Invalid advertising aggregate/);
  assert.throws(() => calculate(null, [campaign]), /Invalid/);
  assert.throws(() => calculate([row], ['unregistered-label']), /Invalid/);
});
