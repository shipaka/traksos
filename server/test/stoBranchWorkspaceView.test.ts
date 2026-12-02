import {test} from 'node:test';
import assert from 'node:assert/strict';
import {branchStatuses,decodeStoBranchWorkspace} from '../../web/src/screens/stoBranchWorkspaceView.ts';
const org='00000000-0000-4000-8000-000000000001',center='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003';
const asOf='2026-12-01T05:00:00.000Z',since='2026-11-01T00:00:00.000Z';
const counts=Object.fromEntries(branchStatuses.map(([k])=>[k,0]));
const base={organizationId:org,asOf,branches:[{centerId:center,name:'СТО',address:'Адрес'}],selected:null};
const selected={centerId:center,since,coverage:'current_legal_period_operational_only',counts};
test('decode list and selected scope without forwarding extra data',()=>{
  assert.equal(decodeStoBranchWorkspace(base,org,null).selected,null);
  const x=decodeStoBranchWorkspace({...base,selected:{...selected,amount:123}},org,center);
  assert.equal(x.selected?.counts.ready,0);
  assert.ok(!JSON.stringify(x).includes('amount'));
});
test('refuse wrong organization, branch, unexpected selection and duplicate branch',()=>{
  for(const raw of [{...base,organizationId:other},{...base,selected:{...selected,centerId:other}},
    {...base,branches:[base.branches[0],base.branches[0]],selected}]){
    assert.throws(()=>decodeStoBranchWorkspace(raw,org,center));
  }
  assert.throws(()=>decodeStoBranchWorkspace({...base,selected},org,null));
  assert.throws(()=>decodeStoBranchWorkspace({...base,selected},org,other));
});
test('refuse incomplete, negative, unsafe and extra counters and impossible dates',()=>{
  for(const invalid of [{...selected,counts:{}},{...selected,counts:{...counts,new:-1}},
    {...selected,counts:{...counts,new:Number.MAX_SAFE_INTEGER+1}},
    {...selected,counts:{...counts,closed:2}},{...selected,since:'2027-01-01T00:00:00.000Z'}]){
    assert.throws(()=>decodeStoBranchWorkspace({...base,selected:invalid},org,center));
  }
});
