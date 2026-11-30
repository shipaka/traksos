import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeSupportDiagnosticDraft} from '../../web/src/screens/supportDiagnosticDraft.ts';
import {SupportDiagnosticSubmission} from '../../web/src/screens/supportDiagnosticSubmission.ts';
const ticket='12345678-1234-4123-8123-123456789abc';
const draft=()=>makeSupportDiagnosticDraft({screen:'orders',platform:'web',buildSha:'a'.repeat(40),
  capturedAt:'2026-11-30T04:00:00.000Z',category:'network'})!;

test('retry after lost response uses exact consented payload on the same existing ticket',async()=>{
  const session={},calls:unknown[]=[];
  const d=draft();
  const submission=new SupportDiagnosticSubmission(ticket,session,()=>session,async(path,payload,key)=>{
    calls.push({path,payload,key});
    if(calls.length===1)throw new Error('synthetic timeout');
    return {attached:true,replayed:true};
  });
  assert.equal(await submission.submit(d,null),'not_approved');
  assert.equal(calls.length,0);
  assert.equal(await submission.submit(d,d),'retry_required');
  assert.equal(await submission.retry(d,null),'not_approved');
  const changed=makeSupportDiagnosticDraft({...d,category:'timeout'})!;
  assert.equal(await submission.retry(changed,changed),'not_approved');
  assert.equal(calls.length,1);
  assert.equal(await submission.retry(d,d),'sent');
  assert.deepEqual(calls[0],calls[1]);
  assert.equal(await submission.submit(d,d),'already_sent');
  assert.equal(calls.length,2);
});

test('single flight and session generation guard suppress stale completion and retry',async()=>{
  const session={},replacement={};
  let current:object|null=session,calls=0;
  let finish!:(value:unknown)=>void;
  const promise=new Promise(resolve=>{finish=resolve;});
  const submission=new SupportDiagnosticSubmission(ticket,session,()=>current,async()=>{
    calls++;return promise;
  });
  const d=draft();
  const first=submission.submit(d,d);
  assert.equal(await submission.submit(d,d),'busy');
  current=replacement;
  finish({attached:true});
  assert.equal(await first,'stale');
  assert.equal(await submission.retry(d,d),'stale');
  current=session;
  submission.dispose();
  assert.equal(await submission.submit(d,d),'stale');
  assert.equal(calls,1);
});
