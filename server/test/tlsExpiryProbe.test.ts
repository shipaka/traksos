import test from 'node:test';
import assert from 'node:assert/strict';
import { tlsExpiryTarget, tlsExpiryFromError, tlsExpiryFromPeer, probeTlsExpiry } from '../src/ops/tlsExpiryProbe.ts';
test('operator origin has a DNS host and explicit TLS port, no URL secrets or paths',()=>{
  assert.deepEqual(tlsExpiryTarget('https://example.com'),{host:'example.com',port:443});
  assert.deepEqual(tlsExpiryTarget('https://example.com:8443/'),{host:'example.com',port:8443});
  for(const x of ['http://example.com','https://user:pass@example.com','https://example.com/path','https://example.com/?token=x','https://127.0.0.1','https://[::1]','https://localhost'])
    assert.throws(()=>tlsExpiryTarget(x));
});
test('only allowlisted certificate evidence and dates are returned',()=>{
  assert.deepEqual(tlsExpiryFromPeer('Dec 31 12:00:00 2026 GMT',10),{status:'observed',atMs:10,expiresAtMs:Date.UTC(2026,11,31,12)});
  assert.deepEqual(tlsExpiryFromPeer('invalid',10),{status:'unavailable',atMs:10});
  assert.deepEqual(tlsExpiryFromError('CERT_HAS_EXPIRED',10),{status:'expired_certificate',atMs:10});
  assert.deepEqual(tlsExpiryFromError('raw error with secret',10),{status:'unavailable',atMs:10});
});
test('invalid deadline fails before network connection',async()=>{
  await assert.rejects(probeTlsExpiry('https://example.com',0),RangeError);
});
