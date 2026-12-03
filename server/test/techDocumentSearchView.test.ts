import assert from 'node:assert/strict';
import test from 'node:test';
import {makeDocumentSearch,decodeDocumentSearch,decodeDocumentSource,validDocumentVehicle,type SearchRow} from '../../web/src/screens/techDocumentSearchView.ts';
const fields={words:' Haldex Gen3 ',system:'',unit:'',componentMake:'',componentModel:''};
const vehicle={category:'truck' as const,brandKey:'renault',modelKey:'premium',year:2010};
const command=makeDocumentSearch('driver',fields,vehicle)!;
const row:SearchRow={id:'manual-1',title:'Руководство',kind:'truck',system:'Эксплуатация',type:'operation',
  source:'Производитель',language:'RU',access:'portal',reviewedOn:'2026-11-18',applicability:'model',
  match:'candidate',reasons:['model_name_match'],documentRevision:null,license:null,vinCompatibility:'unknown',
  ecuCompatibility:'unknown',warning:'Проверить модификацию'};
const response={page:1,pageSize:30,total:1,hasMore:false,coverage:'curated_catalog_only',records:[row],
  vehicleReference:'catalog_names_only',rights:'current_link_gate'};
const source={documentId:row.id,title:row.title,source:row.source,reviewedOn:row.reviewedOn,techbaseRevision:'r-2',
  recordSequence:5,documentRevision:null,license:null,rights:'current_link_gate',access:row.access,
  link:'https://example.com/manual',vinCompatibility:'unknown',ecuCompatibility:'unknown'};
test('canonical vehicle selection copied; free-form vehicle fields and partial component rejected',()=>{
  assert.deepEqual(command.vehicle,vehicle);assert.equal(command.words,'Haldex Gen3');
  assert.equal(validDocumentVehicle({...vehicle,vin:'example'}),false);
  assert.equal(makeDocumentSearch('driver',{...fields,componentMake:'Haldex'},vehicle),null);
  assert.equal(makeDocumentSearch('driver',{...fields,words:''},null),null);
});
test('strict search metadata accepts only authorized projection and page bounds',()=>{
  assert.ok(decodeDocumentSearch(response,command));
  for(const v of [{...response,total:129},{...response,hasMore:true},{...response,page:2},
    {...response,vehicleReference:'none'},{...response,records:[{...row,link:source.link}]},
    {...response,records:[{...row,vinCompatibility:'verified'}]},{...response,total:2,records:[row,row]}])
    assert.equal(decodeDocumentSearch(v,command),null);
});
test('source bound to selected row; no fake compatibility or evidence leak',()=>{
  assert.ok(decodeDocumentSource(source,row));
  for(const v of [{...source,documentId:'other'},{...source,title:'Changed'},{...source,recordSequence:0},
    {...source,documentRevision:'OEM-v2'},{...source,evidenceRef:'internal'},
    {...source,link:'javascript:alert(1)'},{...source,link:'https://127.0.0.1/x'},
    {...source,link:'https://user:pass@example.com/x'}])assert.equal(decodeDocumentSource(v,row),null);
});
