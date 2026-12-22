import test from 'node:test';
import assert from 'node:assert/strict';
import {sameProposedWorkResult} from '../src/domain/workAmountReplay20261214.ts';

const extras=[{name:'Провод',amount:200},{name:'Реле',amount:500}];
const current={status:'awaiting_confirmation',amount_proposed_at:'2026-12-14T09:00:00Z',result:'solved',result_note:'готово',bill:{extras,end:'2026-12-14T09:00:00Z'}};
test('identical current proposal is a replay',()=>assert.equal(sameProposedWorkResult(current,extras,'solved','готово'),true));
test('omitted result and note retain existing values',()=>assert.equal(sameProposedWorkResult(current,extras),true));
test('changed result is a correction',()=>assert.equal(sameProposedWorkResult(current,extras,'not_found','готово'),false));
test('changed note is a correction',()=>assert.equal(sameProposedWorkResult(current,extras,'solved','другое'),false));
test('explicit empty note is not omitted',()=>assert.equal(sameProposedWorkResult(current,extras,'solved',''),false));
test('changed expense name or amount is a correction',()=>{for(const x of [{name:'Кабель',amount:200},{name:'Провод',amount:201}])assert.equal(sameProposedWorkResult(current,[x,extras[1]]),false);});
test('removed or added expense is a correction',()=>{for(const x of [extras.slice(1),[...extras,{name:'Ещё',amount:100}]])assert.equal(sameProposedWorkResult(current,x),false);});
test('changed row order is not silently discarded',()=>assert.equal(sameProposedWorkResult(current,[...extras].reverse()),false));
test('working and terminal stages are not replays',()=>{for(const status of ['working','completed','cancelled'])assert.equal(sameProposedWorkResult({...current,status},extras),false);});
test('disputed bill may be resubmitted',()=>assert.equal(sameProposedWorkResult({...current,bill:{...current.bill,disputed:true}},extras),false));
test('historic missing proposal or frozen end is not a replay',()=>{assert.equal(sameProposedWorkResult({...current,amount_proposed_at:null},extras),false);assert.equal(sameProposedWorkResult({...current,bill:{extras}},extras),false);});
test('malformed stored expenses do not authorize a no-op',()=>{for(const rows of [null,'bad',[null,null],[{name:'Провод',amount:'200'},extras[1]]])assert.equal(sameProposedWorkResult({...current,bill:{...current.bill,extras:rows}},extras),false);});
test('explicit empty expense list can be replayed',()=>assert.equal(sameProposedWorkResult({...current,bill:{...current.bill,extras:[]}},[]),true));
