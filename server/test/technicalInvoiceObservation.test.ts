import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TochkaInvoiceClient } from '../src/payments/tochkaInvoices.ts';
import type { ProviderObserver } from '../src/services/technicalProviderObserver.ts';
import type { ProviderOutcome } from '../src/services/technicalProviderMetrics.ts';

test('invoice lookup observation preserves the existing result and uses only the injected synthetic transport',async()=>{
  const outcomes:ProviderOutcome[]=[];
  const observer:ProviderObserver={begin(operation){
    assert.equal(operation,'invoice_lookup');
    return outcome=>{outcomes.push(outcome);};
  }};
  let calls=0;
  const transport:typeof fetch=async(_input,init)=>{
    calls++;
    assert.equal(init?.method,'GET');
    return Response.json({Data:{paymentStatus:'payment_paid'}});
  };
  const client=new TochkaInvoiceClient('synthetic','000000000','00000000000000000000/000000000',transport,observer);
  assert.equal(await client.getPaymentStatus('synthetic-document'),'payment_paid');
  assert.equal(calls,1);
  assert.deepEqual(outcomes,['completed']);
});
test('malformed status and transport timeout remain failures without retry',async()=>{
  const outcomes:ProviderOutcome[]=[];
  const observer:ProviderObserver={begin(){return outcome=>{outcomes.push(outcome);};}};
  let calls=0;
  const timeout=Object.assign(new Error('synthetic'),{name:'TimeoutError'});
  const transport:typeof fetch=async()=>{
    calls++;
    if(calls===1)return Response.json({Data:{paymentStatus:'unexpected'}});
    throw timeout;
  };
  const client=new TochkaInvoiceClient('synthetic','000000000','00000000000000000000/000000000',transport,observer);
  await assert.rejects(client.getPaymentStatus('synthetic-document'),/Unexpected Tochka invoice status payload/);
  await assert.rejects(client.getPaymentStatus('synthetic-document'),e=>e===timeout);
  assert.equal(calls,2);
  assert.deepEqual(outcomes,['ambiguous','timeout']);
});
