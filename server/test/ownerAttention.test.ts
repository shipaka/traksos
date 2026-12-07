import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attentionSources,projectOwnerAttention,type AttentionRecord,type AttentionSnapshot} from '../src/domain/ownerAttention.ts';
const row=(id:string,change:Partial<AttentionRecord>={}):AttentionRecord=>({id,state:'open',priority:'normal',appearedAt:10,updatedAt:20,dueAt:null,...change});
const snapshot=(source:AttentionSnapshot['source'],records:AttentionRecord[],coverage:AttentionSnapshot['coverage']='complete'):AttentionSnapshot=>({source,records,coverage});
test('missing, partial and complete empty sources are distinct',()=>{
  const r=projectOwnerAttention([snapshot('disputes',[]),snapshot('order_sla',[],'partial')],100);
  assert.equal(r.complete,false);
  assert.deepEqual(r.sources[0].observed,{open:0,deferred:0,overdue:0});
  assert.equal(r.sources[1].coverage,'partial');
  assert.equal(r.sources[2].observed,null);
  assert.equal(projectOwnerAttention(attentionSources.map(s=>snapshot(s,[])),100).complete,true);
});
test('same source identity deduplicates; resolved latest revision removes item',()=>{
  const r=projectOwnerAttention([snapshot('disputes',[row('a'),row('a'),row('b'),row('b',{state:'resolved',updatedAt:30})]),snapshot('order_sla',[row('a')])],100);
  assert.equal(r.items.length,2);
  assert.deepEqual(r.items.map(x=>[x.source,x.id]),[['disputes','a'],['order_sla','a']]);
});
test('same revision conflict is not falsely reported as resolved or open',()=>{
  const r=projectOwnerAttention([snapshot('disputes',[row('a'),row('a',{state:'resolved'}),row('b')])],100);
  assert.equal(r.sources[0].coverage,'partial');
  assert.deepEqual(r.items.map(x=>x.id),['b']);
});
test('upstream priority, deadline and stable identity determine order; deferred is not resolved',()=>{
  const r=projectOwnerAttention([snapshot('disputes',[row('z',{priority:'critical'}),row('a',{dueAt:90}),row('b',{dueAt:100}),row('d',{state:'deferred',priority:'critical',dueAt:80}),row('c')])],100);
  assert.deepEqual(r.items.map(x=>x.id),['z','a','b','c','d']);
  assert.deepEqual(r.sources[0].observed,{open:4,deferred:1,overdue:2});
});
test('invalid or future evidence reduces coverage; raw upstream extras are not projected',()=>{
  const extra={...row('valid'),privatePayload:'do-not-project'};
  const r=projectOwnerAttention([snapshot('disputes',[extra,row('future',{updatedAt:101}),row('invalid',{dueAt:NaN})]),snapshot('order_sla',[row('hidden')],'unavailable')],100);
  assert.equal(r.sources[0].coverage,'partial');
  assert.equal(r.sources[1].observed,null);
  assert.deepEqual(r.items.map(x=>x.id),['valid']);
  assert.equal(JSON.stringify(r).includes('do-not-project'),false);
});
test('duplicate source snapshots and invalid evaluation clock are rejected',()=>{
  assert.throws(()=>projectOwnerAttention([snapshot('disputes',[]),snapshot('disputes',[])],100),/duplicate/);
  assert.throws(()=>projectOwnerAttention([],NaN),/clock/);
});
