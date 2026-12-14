import test from 'node:test';
import assert from 'node:assert/strict';
import {techBaseDirectoryForRoles,TECHBASE_CATALOG,techBaseDtcLinkCandidates,techBaseModelReferencesForOrder} from '../src/domain/techbase.ts';
import {relatedTruckComponents} from '../../web/src/screens/techBaseRelatedComponents20261214.ts';

const id='maz-dch8167-1-can-reference';
const key=(name:string)=>name.trim().toLowerCase().replace(/^маз$/,'maz');
const scope={kind:'truck',make:'МАЗ',documentType:'',system:'',query:''};
test('related truck discovery is explicit, limited to master catalog and not fitment',()=>{
  const records=techBaseDirectoryForRoles(['master'],'master');
  const matches=relatedTruckComponents(records,scope,key);
  assert.deepEqual(matches.map(d=>d.id),[id]);
  assert.deepEqual(relatedTruckComponents(records,{...scope,make:'MAZ',query:'ДЧ8167-1'},key).map(d=>d.id),[id]);
  const d=TECHBASE_CATALOG.find(x=>x.id===id)!;
  assert.equal(d.vehicleMake,null);
  assert.equal(d.kind,'component');
  assert.equal(d.applicability,'component');
  assert.equal(d.modelYearFrom,undefined);
  assert.equal(d.modelYearTo,undefined);
  assert.ok(!techBaseDtcLinkCandidates(['master'],'master').some(x=>x.doc.id===id));
  assert.ok(!techBaseModelReferencesForOrder('МАЗ','5440А9',2014,'diagnostics').some(x=>x.id===id));
  for(const role of ['driver','client','tow','insurer']){
    assert.deepEqual(relatedTruckComponents(techBaseDirectoryForRoles([role]),scope,key),[]);
  }
});

test('related component search observes query and filters, never infers a relation from text',()=>{
  const records=techBaseDirectoryForRoles(['master'],'master');
  const record=records.find(d=>d.id===id)!;
  for(const delta of [{make:''},{make:'КАМАЗ'},{kind:'component'},{kind:'trailer'},{query:'несуществующий'},{system:'Двигатель'},{documentType:'parts'}]){
    assert.deepEqual(relatedTruckComponents(records,{...scope,...delta},key),[]);
  }
  assert.deepEqual(relatedTruckComponents([record,record],scope,key).map(d=>d.id),[id]);
  assert.deepEqual(relatedTruckComponents([{...record,relatedTruckMakes:undefined}],scope,key),[]);
  assert.deepEqual(relatedTruckComponents([{...record,audience:'driver'}],scope,key),[]);
  assert.deepEqual(relatedTruckComponents([{...record,vehicleMake:'МАЗ'}],scope,key),[]);
});
