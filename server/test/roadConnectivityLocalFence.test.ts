import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localCurrent,requireLocalCurrent,watchLocalFence} from '../../web/src/roadConnectivityLocalFence.ts';
import {readPending,savePending,clearConfirmed} from '../../web/src/roadConnectivityStore.ts';
import {deriveRoadNoteKey} from '../../web/src/roadConnectivityCipher.ts';
import {deriveRoadLocalSession} from '../../web/src/roadConnectivitySession.ts';
import {createNote} from '../../web/src/roadConnectivityNote.ts';
const scope={accountId:'11111111-1111-4111-8111-111111111111',orderId:'22222222-2222-4222-8222-222222222222'};
const note=createNote(scope,'weak','33333333-3333-4333-8333-333333333333','2026-11-30T12:00:00.000Z');
test('live session and explicit abort are independent fences',()=>{
  let current=true;
  const controller=new AbortController();
  const fence={signal:controller.signal,current:()=>current};
  assert.equal(localCurrent(fence),true);
  current=false;
  assert.throws(()=>requireLocalCurrent(fence),/context changed/);
  controller.abort();
  current=true;
  assert.equal(localCurrent(fence),false);
});
test('transaction watcher aborts once and completed transactions detach',()=>{
  const controller=new AbortController();
  let active=0,done=0;
  const fence={signal:controller.signal,current:()=>true};
  const stop=watchLocalFence(fence,()=>active++);
  const complete=watchLocalFence(fence,()=>done++);
  complete();controller.abort();controller.abort();stop();
  assert.equal(active,1);assert.equal(done,0);
});
test('already revoked and throwing authority are rejected',()=>{
  const controller=new AbortController();
  const fence={signal:controller.signal,current:()=>{throw Error('authority unavailable');}};
  let aborted=0;
  const stop=watchLocalFence(fence,()=>aborted++);
  assert.equal(localCurrent(fence),false);
  controller.abort();stop();assert.equal(aborted,1);
});
test('a late callback cannot reuse a previous generation after remount',()=>{
  const first=new AbortController();
  let epoch=1;
  const old={signal:first.signal,current:()=>epoch===1};
  first.abort();epoch=2;
  const second=new AbortController();
  const next={signal:second.signal,current:()=>epoch===2};
  assert.equal(localCurrent(old),false);assert.equal(localCurrent(next),true);
});
test('all store entrypoints reject revoked context before opening IndexedDB',async()=>{
  const controller=new AbortController();controller.abort();
  const storageKey=await deriveRoadNoteKey('synthetic-session-bearer-0123456789abcdef',scope);
  const session=await deriveRoadLocalSession('synthetic-session-bearer-0123456789abcdef',scope.accountId);
  const fence={signal:controller.signal,current:()=>true,storageKey,session};
  await assert.rejects(readPending(scope,fence),/context changed/);
  await assert.rejects(savePending(scope,note,fence),/Invalid local note or session/);
  await assert.rejects(clearConfirmed(scope,note,fence),/context changed/);
});
