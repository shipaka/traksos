import test from 'node:test';
import assert from 'node:assert/strict';
import {clearTechScope,catalogYearGroup,exactSpnFmi,spnFmiInputHint,catalogTextMatches,techSearchHint,changeTechModel,isBrandOnlyMaterial} from '../../web/src/screens/techBaseSearchPresentation20261209.ts';
import {parseDiagnosticRows} from '../../web/src/screens/adminDiagnosticsFilters20261124.ts';
test('changing vehicle kind clears incompatible scope',()=>{
 const scope={kind:'truck' as const,make:'Scania',model:'R450',year:'2011'};
 assert.deepEqual(clearTechScope(scope,'component'),{kind:'component',make:'',model:'',year:''});
 assert.equal(clearTechScope(scope,'truck'),scope);
});
test('unknown year never counts as confirmed match when year selected',()=>{
 assert.equal(catalogYearGroup(2011,undefined,undefined),'unknown');
 assert.equal(catalogYearGroup(2011,2009,undefined),'unknown');
 assert.equal(catalogYearGroup(2011,2020,2024),'outside');
 assert.equal(catalogYearGroup(2011,2009,2015),'confirmed');
});
test('SPN:FMI exact notation bounds; missing model has visible reason',()=>{
 assert.equal(exactSpnFmi('110','0'),'110:0');
 assert.equal(exactSpnFmi('524288','0'),'');
 assert.equal(exactSpnFmi('110','32'),'');
 assert.equal(exactSpnFmi('P0087','0'),'');
 assert.match(techSearchHint(true,'Scania','',true,'P0087'),/модель/);
 assert.equal(techSearchHint(false,'Scania','',true,'P0087'),'');
});
test('malformed journal rows cannot be displayed or exported',()=>{
 assert.throws(()=>parseDiagnosticRows({rows:[{}]}));
 assert.throws(()=>parseDiagnosticRows({rows:null}));
 const entry={request_id:'12345678-1234-1234-1234-123456789012',occurred_at:'2026-12-09T05:00:00Z',category:'auth_sms_request_rejected',method:'POST',path:'/api/auth/sms',status:429,code:'rate_limit'};
 assert.deepEqual(parseDiagnosticRows({rows:[entry]}),[entry]);
 assert.throws(()=>parseDiagnosticRows({rows:[{...entry,occurred_at:'invalid'}]}));
 assert.throws(()=>parseDiagnosticRows({rows:[{...entry,status:'429'}]}));
});

test('manual overflow is rejected rather than truncated to another valid DTC',()=>{
 assert.equal(exactSpnFmi('110','100'),'');
 assert.match(spnFmiInputHint('110','100'),/FMI/);
 assert.equal(exactSpnFmi('1234567','0'),'');
 assert.match(spnFmiInputHint('1234567','0'),/SPN/);
 assert.equal(spnFmiInputHint('110','10'),'');
 assert.equal(exactSpnFmi('110','10'),'110:10');
});
test('catalog text includes applicability and exact spaced publication identifiers',()=>{
 assert.equal(catalogTextMatches('североамериканской','Ограничение: для североамериканской версии',false),true);
 assert.equal(catalogTextMatches('Скания','Scania R guide',true),true);
 assert.equal(catalogTextMatches('TP 15143','WABCO TP15143',false),true);
 assert.equal(catalogTextMatches('TP15143','WABCO TP 15143',false),true);
 assert.equal(catalogTextMatches('TP15143','WABCO TP151430',false),false);
 assert.equal(catalogTextMatches('TP15143','WABCO XTP15143',false),false);
 assert.equal(catalogTextMatches('TP15143','WABCO TP15144',false),false);
});

test('general brand materials are distinct from a selected model',()=>{
 assert.equal(isBrandOnlyMaterial('XT',[]),true);
 assert.equal(isBrandOnlyMaterial('XT',['R450']),false);
 assert.equal(isBrandOnlyMaterial('',[]),false);
});
test('changing model clears old year; formatting only preserves it',()=>{
 const scope={kind:'truck' as const,make:'Scania',model:'R450',year:'2022'};
 assert.equal(changeTechModel(scope,'R450 ').year,'2022');
 const next=changeTechModel(scope,'XT');assert.equal(next.year,'');
 assert.equal(changeTechModel(next,'R450').year,'');
});
