import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectReconciledMaterialValuation} from '../src/domain/fleetRepairMaterialValuation.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={organizationId:id(1),vehicleId:id(2),repairId:id(3)};
function fixture(){
  const lines=[{lineId:id(4),skuId:id(5),issueId:id(6),quantity:2},{lineId:id(7),skuId:id(8),issueId:id(9),quantity:1}];
  const context={scope,repairVersion:4,asOfMs:20,sourceRevision:'reconciled-1',policyRevision:'approved-1'};
  const physical={scope,repairVersion:4,confirmedAtMs:10,lines,valuation:'not_calculated',
    financialCoverage:'unavailable',roadworthinessAssessed:false};
  const finance={...context,confirmedAtMs:10,coverage:'complete',
    lines:lines.map((l,i)=>({...l,canonicalLineId:'allocation-'+i,netKopecks:i?'12345678901234567890':'125000',currency:'RUB',reconciledAtMs:15}))};
  return {context,physical,finance,read:()=>projectReconciledMaterialValuation(context,physical,finance)};
}
test('exact canonical net allocations match P12-08 without rounding or generating IDs',()=>{
  const f=fixture(),r=f.read();
  assert.equal(r.totalNetKopecks,'12345678901234692890');
  assert.deepEqual(r.cost,{coverage:'complete',lineIds:['allocation-0','allocation-1']});
  assert.deepEqual(r.lines[0],{canonicalLineId:'allocation-0',...scope,mode:'internal',kind:'materials',
    currency:'RUB',netKopecks:'125000',reconciledAtMs:15});
});
test('partial and unavailable coverage never produce a complete cost or implicit zero',()=>{
  const f=fixture();f.finance.coverage='partial';f.finance.lines.pop();
  assert.deepEqual(f.read(),{cost:{coverage:'partial',lineIds:[]},lines:[],totalNetKopecks:null});
  f.finance.coverage='unavailable';assert.throws(f.read);
  f.finance.lines=[];assert.equal(f.read().totalNetKopecks,null);
});
test('zero is allowed only with explicit complete independent coverage',()=>{
  const f=fixture();f.finance.lines.forEach(l=>{l.netKopecks='0';});assert.equal(f.read().totalNetKopecks,'0');
  f.finance.lines=[];assert.throws(f.read);
  f.physical.lines=[];assert.equal(f.read().totalNetKopecks,'0');
  f.finance.coverage='partial';assert.equal(f.read().totalNetKopecks,null);
});
test('missing, duplicate, foreign or mismatched physical allocations fail closed',()=>{
  const f=fixture(),original=structuredClone(f.finance.lines);
  for(const lines of [[original[0]],[original[0],original[0]],
    [original[0],{...original[1],canonicalLineId:original[0].canonicalLineId}],
    [{...original[0],quantity:1},original[1]],[{...original[0],issueId:id(99)},original[1]],
    [{...original[0],skuId:id(99)},original[1]]]){
    f.finance.lines=lines;assert.throws(f.read);
  }
  f.finance.lines=original;f.physical.lines.push({...f.physical.lines[0],lineId:id(99)});assert.throws(f.read);
});
test('foreign scope, stale revision, evidence dates and invalid monetary values are rejected',()=>{
  const f=fixture(),original=structuredClone(f.finance);
  for(const patch of [{scope:{...scope,vehicleId:id(99)}},{repairVersion:3},{policyRevision:'old'},
    {sourceRevision:'old'},{confirmedAtMs:9},{asOfMs:21}]){
    Object.assign(f.finance,original,patch);assert.throws(f.read);
  }
  Object.assign(f.finance,original);
  for(const patch of [{reconciledAtMs:9},{reconciledAtMs:21},{currency:'USD'},{netKopecks:'-1'},{netKopecks:'01'},{netKopecks:'1e2'}]){
    f.finance.lines=[{...original.lines[0],...patch},original.lines[1]];assert.throws(f.read);
  }
});
