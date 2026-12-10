import test from 'node:test';
import assert from 'node:assert/strict';
import {validFlaggedId,decodeGpsPoints,moscowGpsTime,flaggedPageCursor} from '../../web/src/screens/modGpsQa20261210.ts';
test('flagged message identifiers and next cursor are bounded',()=>{
 assert.equal(validFlaggedId('201'),201);assert.equal(validFlaggedId('0'),null);assert.equal(validFlaggedId('1.5'),null);assert.equal(validFlaggedId('2147483648'),null);
 assert.equal(flaggedPageCursor([{id:9},{id:8},{id:7}],2),8);assert.equal(flaggedPageCursor([{id:9}],2),null);
});
test('GPS empty and malformed payloads are distinct',()=>{
 assert.deepEqual(decodeGpsPoints([]),[]);assert.throws(()=>decodeGpsPoints(null));assert.throws(()=>decodeGpsPoints([{lat:null}]));
 const p={lat:59,lng:30,received_at:'2026-11-10T22:13:00Z',performer_id:'one'};
 assert.deepEqual(decodeGpsPoints([p]),[p]);assert.throws(()=>decodeGpsPoints([{...p,lng:181}]));
 assert.match(moscowGpsTime(p.received_at),/11.*01:13.*МСК/);
});
