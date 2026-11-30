import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parsePlannedIntent,parsePlannedList,plannedStatus,plannedSpanLabel} from '../../web/src/plannedIntentView.ts';

const id='11111111-1111-4111-8111-111111111111';
const requested={startsAt:'2026-12-03T08:00:00.000Z',endsAt:'2026-12-03T10:00:00.000Z'};
const draft={id,vehicle:{id:'22222222-2222-4222-8222-222222222222',brand:'DAF',model:'XF'},service:'electric',
 version:1,ownerDecision:'awaiting_owner',state:'awaiting_owner',requested,proposal:null,expired:false,confirmed:false,orderCreated:false};
const envelope={timezone:'Europe/Moscow',from:'2026-12-03',to:'2026-12-04',truncated:false};
test('parse pending intent without leaking unexpected response fields',()=>{
 const x=parsePlannedIntent({...draft,privateContact:'not for rendering'})!;
 assert.ok(x);
 assert.equal(Object.hasOwn(x,'privateContact'),false);
 assert.equal(plannedStatus(x),'Ожидает решения владельца');
 assert.match(plannedSpanLabel(x.requested),/11:00.*13:00/);
});
test('proposal is distinct from original time and never a confirmed booking',()=>{
 const proposal={status:'selected',version:2,startsAt:'2026-12-04T08:00:00.000Z',endsAt:'2026-12-04T10:00:00.000Z'};
 const x=parsePlannedIntent({...draft,state:'performer_selected',ownerDecision:'owner_allowed',proposal,expired:true})!;
 assert.ok(x);assert.equal(x.confirmed,false);assert.equal(x.requested.startsAt,requested.startsAt);
 assert.match(plannedStatus(x),/время истекло/);
 for(const invalid of [{confirmed:true},{orderCreated:true},{ownerDecision:'awaiting_owner'},{state:'awaiting_owner'}])
  assert.equal(parsePlannedIntent({...draft,state:'performer_selected',ownerDecision:'owner_allowed',proposal,...invalid}),null);
});
test('mismatched range, duplicate ids, bad time and unsupported states fail closed',()=>{
 assert.ok(parsePlannedList({...envelope,items:[draft]},envelope.from,envelope.to));
 assert.equal(parsePlannedList({...envelope,items:[draft,draft]},envelope.from,envelope.to),null);
 assert.equal(parsePlannedList({...envelope,items:[draft]},'2026-12-02',envelope.to),null);
 assert.equal(parsePlannedIntent({...draft,requested:{...requested,startsAt:'2026-02-30T08:00:00.000Z'}}),null);
 assert.equal(parsePlannedIntent({...draft,state:'confirmed'}),null);
});
