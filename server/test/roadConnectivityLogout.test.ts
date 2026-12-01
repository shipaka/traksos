import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareRoadLogout,ROAD_LOGOUT_WARNING,type LogoutAttempt} from '../../web/src/roadConnectivityLogout.ts';
import {deriveRoadLocalSession,type RoadLocalSession} from '../../web/src/roadConnectivitySession.ts';
const accountId='11111111-1111-4111-8111-111111111111';
const otherAccount='44444444-4444-4444-8444-444444444444';
const attempt:LogoutAttempt={accountId,bearer:'synthetic-session-bearer-0123456789abcdef',epoch:'epoch-1'};
const next:LogoutAttempt={accountId,bearer:'synthetic-other-session-0123456789abcdef',epoch:'epoch-2'};
const ack={kind:'confirmed' as const,accountId,epoch:attempt.epoch,reply:{ok:true}};
test('confirmed exact attempt clears only old session and only once',async()=>{
  let live=attempt;
  const purged:RoadLocalSession[]=[];
  const prep=await prepareRoadLogout(attempt,{
    isCurrent:a=>a.epoch===live.epoch&&a.bearer===live.bearer&&a.accountId===live.accountId,
    confirmLocalLoss:warning=>warning===ROAD_LOGOUT_WARNING,
    purge:async s=>{purged.push(s);return 2;}
  });
  assert.ok(prep);
  live=next;
  assert.deepEqual(await prep.finish(ack),{state:'cleared',removed:2});
  assert.deepEqual(purged,[await deriveRoadLocalSession(attempt.bearer,accountId)]);
  assert.notDeepEqual(purged[0],await deriveRoadLocalSession(next.bearer,accountId));
  assert.deepEqual(await prep.finish(ack),{state:'skipped',reason:'already_used'});
  assert.equal(purged.length,1);
});
test('local-only, uncertain and rejected logout never purge',async()=>{
  for(const kind of ['local_only','uncertain','rejected'] as const){
    const prep=await prepareRoadLogout(attempt,{isCurrent:()=>true,confirmLocalLoss:()=>true,purge:async()=>assert.fail('unexpected purge')});
    assert.ok(prep);
    assert.deepEqual(await prep.finish({kind}),{state:'skipped',reason:'not_confirmed'});
    assert.deepEqual(await prep.finish(ack),{state:'skipped',reason:'already_used'});
  }
});
test('wrong account or epoch cannot authorize an old cleanup',async()=>{
  for(const bad of [{...ack,accountId:otherAccount},{...ack,epoch:next.epoch}]){
    const prep=await prepareRoadLogout(attempt,{isCurrent:()=>true,confirmLocalLoss:()=>true,purge:async()=>assert.fail('unexpected purge')});
    assert.ok(prep);
    assert.deepEqual(await prep.finish(bad),{state:'skipped',reason:'different_attempt'});
  }
});
test('HTTP success without exact logout acknowledgement does not authorize purge',async()=>{
  for(const reply of [null,undefined,{},false,{ok:false},{ok:'true'},[{ok:true}]]){
    const prep=await prepareRoadLogout(attempt,{isCurrent:()=>true,confirmLocalLoss:()=>true,purge:async()=>assert.fail('unexpected purge')});
    assert.ok(prep);
    assert.deepEqual(await prep.finish({...ack,reply}),{state:'skipped',reason:'not_confirmed'});
  }
});
test('declined consent and changed epoch during consent deny preparation',async()=>{
  assert.equal(await prepareRoadLogout(attempt,{isCurrent:()=>true,confirmLocalLoss:()=>false}),null);
  let live=true;
  assert.equal(await prepareRoadLogout(attempt,{isCurrent:()=>live,confirmLocalLoss:()=>{live=false;return true;}}),null);
});
test('invalid identity and changed epoch during async preparation fail closed',async()=>{
  assert.equal(await prepareRoadLogout({...attempt,epoch:''},{isCurrent:()=>true,confirmLocalLoss:()=>assert.fail('warning')}),null);
  assert.equal(await prepareRoadLogout({...attempt,accountId:'invalid'},{isCurrent:()=>true,confirmLocalLoss:()=>assert.fail('warning')}),null);
  let checks=0;
  assert.equal(await prepareRoadLogout(attempt,{isCurrent:()=>++checks===1,confirmLocalLoss:()=>assert.fail('warning')}),null);
});
test('storage failure or invalid cleanup count is never reported as cleared',async()=>{
  for(const purge of [async()=>{throw Error('storage error');},async()=>-1,async()=>NaN]){
    const prep=await prepareRoadLogout(attempt,{isCurrent:()=>true,confirmLocalLoss:()=>true,purge});
    assert.ok(prep);
    assert.deepEqual(await prep.finish(ack),{state:'failed',reason:'local_cleanup_unconfirmed'});
  }
});
