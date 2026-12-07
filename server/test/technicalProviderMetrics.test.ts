import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TechnicalProviderMetrics, type ProviderOperation, type ProviderOutcome } from '../src/services/technicalProviderMetrics.ts';

const policy={bucketMs:1000,windowBuckets:2,minCalls:2,durationBoundsMs:[10,100]};
function fixture(){
  let now=0;
  const metrics=new TechnicalProviderMetrics(policy,()=>now);
  return {metrics,set:(n:number)=>{now=n;}};
}
test('provider outcome categories remain distinct and duplicate completion is ignored',()=>{
  const {metrics,set}=fixture();
  set(1000);const a=metrics.begin('sms_send');
  set(1005);a('completed');a('rejected');
  const b=metrics.begin('sms_send');
  set(1200);b('timeout');
  const c=metrics.begin('sms_send');
  set(1210);c('rejected');
  const d=metrics.begin('sms_send');
  set(1220);d('ambiguous');
  set(3000);
  const s=metrics.snapshot('sms_send');
  assert.equal(s.calls,4);assert.equal(s.counts.completed,1);
  assert.equal(s.counts.rejected,1);assert.equal(s.counts.timeout,1);
  assert.equal(s.rejectedRate,0.25);assert.equal(s.ambiguousRate,0.5);
  assert.equal(s.timeoutRate,0.25);assert.equal(s.p99.state,'overflow');
});
test('operations are isolated; a no-recipient batch is not a provider call',()=>{
  const {metrics,set}=fixture();
  set(1000);metrics.begin('push_batch')('no_recipient');
  metrics.begin('payment_lookup')('completed');
  set(2000);metrics.begin('payment_lookup')('completed');
  set(3000);
  const push=metrics.snapshot('push_batch');
  assert.equal(push.calls,0);assert.equal(push.counts.no_recipient,1);
  assert.equal(push.timeoutRate,null);
  const payment=metrics.snapshot('payment_lookup');
  assert.equal(payment.calls,2);assert.equal(payment.p95.upperBoundMs,10);
  assert.equal(metrics.snapshot('refund_lookup').timeoutRate,null);
});
test('partial windows, invalid outcomes and clock discontinuities cannot fabricate healthy rates',()=>{
  const {metrics,set}=fixture();
  set(1000);
  const pending=metrics.begin('invoice_lookup');
  metrics.begin('invoice_lookup')('completed');
  assert.equal(metrics.snapshot('invoice_lookup').completeWindow,false);
  set(2000);metrics.begin('invoice_lookup')('invalid' as ProviderOutcome);
  set(3000);assert.equal(metrics.snapshot('invoice_lookup').p95.state,'invalid');
  set(1000);assert.equal(metrics.snapshot('invoice_lookup').completeWindow,false);
  set(2000);pending('completed');
  set(4000);assert.equal(metrics.snapshot('invoice_lookup').calls,0);
  assert.equal(metrics.snapshot('invoice_lookup').timeoutRate,null);
});
test('only bounded closed windows and fixed operation labels are accepted',()=>{
  const {metrics,set}=fixture();
  set(1000);metrics.begin('push_batch')('completed');metrics.begin('push_batch')('completed');
  set(3000);assert.equal(metrics.snapshot('push_batch').calls,2);
  set(5000);assert.equal(metrics.snapshot('push_batch').calls,0);
  assert.throws(()=>metrics.begin('arbitrary' as ProviderOperation),RangeError);
  assert.throws(()=>new TechnicalProviderMetrics({...policy,windowBuckets:121}),RangeError);
});
