import test from 'node:test';
import assert from 'node:assert/strict';
import {clearTechScope,catalogYearGroup,exactSpnFmi,techSearchHint,catalogTextMatches,changeTechModel,isBrandOnlyMaterial} from '../../web/src/screens/techBaseSearchPresentation20261209.ts';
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

test('material search uses make aliases, warnings and publication IDs without asserting fitment',()=>{
 const doc={title:'WABCO EBS TP15143',system:'EBS',source:'OEM',models:['R450'],vehicleMake:'Scania',componentMake:null,warning:'Для североамериканской версии'};
 for(const q of ['Скания','Scania','TP 15143','TP15143','североамериканской','  '])assert.equal(catalogTextMatches(q,doc),true,q);
 assert.equal(catalogTextMatches('Volvo',doc),false);
 assert.equal(catalogTextMatches('XT',doc),false);
 assert.equal(isBrandOnlyMaterial('XT',[]),true);
 assert.equal(isBrandOnlyMaterial('XT',['R450']),false);
 assert.equal(isBrandOnlyMaterial('',[]),false);
});
test('changing model clears old year and returning to model does not restore it',()=>{
 const scope={kind:'truck' as const,make:'Scania',model:'R450',year:'2022'};
 assert.equal(changeTechModel(scope,'R450 ').year,'2022');
 const next=changeTechModel(scope,'XT');assert.equal(next.year,'');
 assert.equal(changeTechModel(next,'R450').year,'');
 assert.equal(exactSpnFmi('110','100'),'');assert.equal(exactSpnFmi('1234567','10'),'');
});
