import test from 'node:test';
import assert from 'node:assert/strict';
import { gateCandidates } from '../scripts/buildSitrakReviewedCandidates.mjs';

const raw=[
 {system:'Bosch',spn:'100',fmi:'3',dtc:'P0100',description_ru:'Сигнал выше предела'},
 {system:'KNORREBS',spn:'7966',fmi:'0',dtc:'P1E1F00',description_ru:'Обрыв'},
 {system:'Bosch',spn:'102',fmi:'5',dtc:'P0102',description_ru:'Ток ниже нормы или включен'},
 {system:'PCU',spn:'516403',fmi:'0',dtc:'P1202F0',description_en:'P1202F0'},
 {system:'ECAS',spn:null,fmi:null,dtc:null,description_en:'None'},
 {system:'Bosch',spn:'110',fmi:'3',dtc:'P0110',description_ru:'A'},
 {system:'Bosch',spn:'111',fmi:'3',dtc:'P0110',description_ru:'B'},
];
const annotation=(row,flags,extra={})=>({row,system:raw[row-1].system,spn:raw[row-1].spn,fmi:raw[row-1].fmi,dtc:raw[row-1].dtc,flags,...extra});
const rows=[annotation(1,['missing_en']),annotation(2,['protocol_review']),annotation(3,['ru_candidate'],{ruCandidate:'Ток ниже нормы или обрыв цепи',reviewStatus:'linguistic_candidate_not_oem_verified'}),annotation(4,['missing_ru','code_only_description'])];
const audit={schema:1,sourceGitBlob:'02fab48dde533fb1f66ad1a03ddae6fca790b7d7',status:'audit_only_not_importable_not_oem_verified',inputRows:raw.length,flaggedRows:rows.length,counts:{missing_en:1,protocol_review:1,ru_candidate:1,missing_ru:1,code_only_description:1},rows};
const rec=(n)=>({protocol:'J1939',make:'SITRAK',ecu:raw[n-1].system.toUpperCase(),variant:'UNSPECIFIED',code:raw[n-1].spn+':'+raw[n-1].fmi,description:raw[n-1].description_ru??raw[n-1].description_en,source:'https://example.org/source',locator:'Row '+n+'; source',evidence:'candidate'});
const pack={schema:1,records:[1,2,3,4,6,7].map(rec),aliases:[{locator:'Row 1; source'}]};
const unresolved=[{row:5}];
const run=(q=audit,p=[pack],u=unresolved)=>gateCandidates(raw,q,p,u);

test('partitions every row, never rewrites or verifies candidates, withholds aliases',()=>{
 const r=run();assert.equal(r.manifest.candidateRows,1);assert.equal(r.manifest.heldRows,6);
 assert.deepEqual(r.packs[0].records,[rec(1)]);assert.deepEqual(r.packs[0].aliases,[]);
 assert.equal(r.review.find(x=>x.row===3).ruCandidate,'Ток ниже нормы или обрыв цепи');
 assert.equal(r.review.find(x=>x.row===3).original.description_ru,raw[2].description_ru);
});
test('protocol ambiguity and alias collisions hold both sides',()=>{
 const r=run();assert.ok(r.review.find(x=>x.row===2).reasons.includes('protocol_review'));
 for(const n of [6,7])assert.ok(r.review.find(x=>x.row===n).reasons.includes('identity_or_alias_collision'));
});
test('rejects source row mismatch and unknown flags',()=>{
 for(const patch of [{spn:'999'},{flags:['unrecognized']}])assert.throws(()=>run({...audit,rows:[{...rows[0],...patch},...rows.slice(1)]}),/Invalid audit row/);
});
test('rejects inconsistent counters or unreviewed translation status',()=>{
 assert.throws(()=>run({...audit,counts:{}}),/Audit counts/);
 assert.throws(()=>run({...audit,rows:rows.map(r=>r.row===3?{...r,reviewStatus:'verified'}:r)}),/Invalid translation/);
});
test('rejects incomplete coverage and duplicate source rows',()=>{
 assert.throws(()=>run(audit,[pack],[]),/Incomplete source coverage/);
 assert.throws(()=>run(audit,[{...pack,records:[...pack.records,rec(1)]}]),/Unexpected generated row/);
});
test('rejects verified rows, orphan aliases, and wrong audit source',()=>{
 assert.throws(()=>run(audit,[{...pack,records:[{...rec(1),evidence:'verified'},...pack.records.slice(1)]}]),/Unexpected generated row/);
 assert.throws(()=>run(audit,[{...pack,aliases:[{locator:'Row 99; source'}]}]),/Orphan source alias/);
 assert.throws(()=>run({...audit,sourceGitBlob:'wrong'}),/Invalid audit envelope/);
});
