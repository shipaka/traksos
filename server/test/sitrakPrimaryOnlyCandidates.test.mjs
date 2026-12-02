import test from 'node:test';
import assert from 'node:assert/strict';
import { primaryOnlyCandidates } from '../scripts/buildSitrakPrimaryOnlyCandidates.mjs';

const source='https://github.com/STAS63-bit/sitrak-error-codes/blob/fdb0c0d9daf0643975b0ff62e0ff69ef9c07f742/error-codes.json';
const credit='МегаДата / https://megadata.pro / CC BY 4.0 / https://creativecommons.org/licenses/by/4.0/';
const make=(spn,dtc,system='Bosch')=>({system,spn:String(spn),fmi:'3',dtc,description_ru:'Сигнал '+spn});
const raw=[make(100,'P0100'),make(101,'P0100'),make(102,'P0100'),make(103,'P0103'),
  make(104,'P0104'),make(104,'P0105'),make(105,'P0100','KNORREBS'),make(106,'P0100','KNORREBS')];
const annotation=(row,flags,extra={})=>({row,system:raw[row-1].system,spn:raw[row-1].spn,fmi:raw[row-1].fmi,dtc:raw[row-1].dtc,flags,...extra});
const rows=[annotation(3,['ru_candidate'],{ruCandidate:'Другой текст',reviewStatus:'linguistic_candidate_not_oem_verified'})];
const qa={schema:1,sourceGitBlob:'02fab48dde533fb1f66ad1a03ddae6fca790b7d7',status:'audit_only_not_importable_not_oem_verified',inputRows:raw.length,flaggedRows:rows.length,counts:{ru_candidate:1},rows};
const rec=(n)=>{const x=raw[n-1];return {protocol:'J1939',make:'SITRAK',ecu:x.system.toUpperCase(),variant:'UNSPECIFIED',code:x.spn+':'+x.fmi,
  description:'RU: '+x.description_ru,source,locator:'Row '+n+'; SPN='+x.spn+'; FMI='+x.fmi+'; DTC='+x.dtc+'; '+credit,evidence:'candidate'};};
const pack={schema:1,records:raw.map((_,i)=>rec(i+1)),aliases:[{locator:'Row 1; source'}]};
const run=(p=pack,q=qa)=>primaryOnlyCandidates(raw,q,[p],[]);
test('adds only alias-only rows; never emits baseline or aliases',()=>{
  const r=run();assert.equal(r.manifest.baselineCandidateRows,1);assert.equal(r.manifest.additionalCandidateRows,2);
  assert.equal(r.manifest.remainingHeldRows,5);assert.deepEqual(r.packs[0].records,[rec(1),rec(2)]);
  assert.deepEqual(r.packs[0].aliases,[]);assert.deepEqual(r.blockedAliasGroups[0].sourceRows,[1,2,3]);
  assert.equal(r.manifest.publication,'not authorized');
});
test('retains primary collisions, independent language and protocol holds',()=>{
  const r=run();assert.deepEqual(r.remaining.map(x=>x.row),[3,5,6,7,8]);
  assert.equal(r.remaining[0].ruCandidate,'Другой текст');
  assert.ok(r.remaining.find(x=>x.row===7).reasons.includes('protocol_review'));
});
test('rejects altered primary identity or descriptions or provenance',()=>{
  for(const patch of [{code:'999:3'},{protocol:'OEM'},{description:'changed'},{source:'https://example.org'},{locator:'Row 1; forged'},{extra:true}]){
    assert.throws(()=>run({...pack,records:[{...rec(1),...patch},...pack.records.slice(1)]}),/Source record mismatch/);
  }
});
test('cannot bypass conservative validation by falsifying audit or evidence',()=>{
  assert.throws(()=>run(pack,{...qa,counts:{}}),/Audit counts/);
  assert.throws(()=>run({...pack,records:[{...rec(1),evidence:'verified'},...pack.records.slice(1)]}),/Unexpected generated row/);
});
test('new primary collision is never released even if alias also repeats',()=>{
  const p={...pack,records:[rec(1),{...rec(2),code:rec(1).code},...pack.records.slice(2)]};
  const r=run(p);assert.equal(r.manifest.additionalCandidateRows,0);
  assert.ok(r.remaining.some(x=>x.row===1));assert.ok(r.remaining.some(x=>x.row===2));
});
test('scope is ECU-specific, no cross-system alias mapping',()=>{
  const r=run();assert.equal(r.blockedAliasGroups.length,1);
  assert.equal(r.blockedAliasGroups[0].key[1],'BOSCH');
  assert.ok(r.blockedAliasGroups[0].sourceRows.every(n=>n<7));
});
