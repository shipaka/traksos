import test from 'node:test';
import assert from 'node:assert/strict';
import { groupDtc,displayEcu } from '../src/domain/sharedDtcGroups.ts';
import { dtcRevision,publishedDtc,type DtcContent,type DtcApplicability } from '../src/domain/sharedDtcCatalog.ts';
const assoc:DtcApplicability={id:'a',vehicle_kind:'truck',vehicle_make:'TEST',vehicle_model:'T1',generation:'',year_from:null,year_to:null,component_variant:'A',system_name:'EBS',evidence_url:'https://example.invalid/evidence'};
const base:DtcContent={protocol:'OEM',make:'TEST ECU',ecu:'["ABS","A"]',code:'001',title_en:'Test',title_ru:'Тест',detail_en:null,detail_ru:null,source_url:'https://example.invalid',source_license:'test',review_state:'approved',applicability:[assoc]};
function published(d:DtcContent){return publishedDtc(d,{content_sha256:dtcRevision(d),audience:'driver',permission_basis:'test'},['driver'])!;}
test('groups by exact protocol, ECU variant and system without merging equal codes',()=>{
  const rows=[published(base),published({...base,ecu:'["ABS","B"]'}),published({...base,protocol:'UDS'})];
  assert.equal(groupDtc(rows).length,3);
  assert.ok(groupDtc(rows).every(g=>g.group.count===1));
});
test('selected model excludes system labels from other vehicles',()=>{
  const row=published({...base,applicability:[assoc,{...assoc,id:'b',vehicle_model:'T2',system_name:'ECAS'}]});
  const groups=groupDtc([row],{kind:'truck',make:'test',model:'t1'});
  assert.equal(groups.length,1);assert.equal(groups[0].group.system,'EBS');
});
test('multiple associations and duplicated rows do not inflate group counts',()=>{
  const row=published({...base,applicability:[assoc,{...assoc,id:'b',vehicle_model:'T2'}]});
  assert.equal(groupDtc([row,row])[0].group.count,1);
});
test('unknown system stays unknown; legacy ECU label remains opaque',()=>{
  assert.equal(groupDtc([published({...base,applicability:[]})])[0].group.system,null);
  assert.deepEqual(displayEcu('ABS-A'),{ecu:'ABS-A',variant:null});
  assert.deepEqual(displayEcu('["ABS","A"]'),{ecu:'ABS',variant:'A'});
  assert.equal(groupDtc([published({...base,applicability:[{...assoc,evidence_url:''}]})],{kind:'truck',make:'TEST',model:'T1'}).length,0);
});

test('explicit year and ECU variant constrain the same evidenced association',()=>{
  const row=published({...base,applicability:[
    {...assoc,year_from:2018,year_to:2022,component_variant:'A'},
    {...assoc,id:'new',year_from:2023,year_to:2026,component_variant:'B',system_name:'ECAS'},
    {...assoc,id:'unknown',year_from:null,year_to:null,component_variant:'A'}
  ]});
  const v={kind:'truck' as const,make:'TEST',model:'T1',year:2023};
  assert.equal(groupDtc([row],{...v,variant:'A'}).length,0);
  assert.equal(groupDtc([row],{...v,variant:'B'})[0].group.system,'ECAS');
});
