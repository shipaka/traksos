import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeDefectPage,decodeDefectDetail,filterDefectPage} from '../../web/src/screens/fleetDefectView.ts';
const uuid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={organizationId:uuid(1),vehicleId:uuid(2)};
const item={ownerId:scope.organizationId,vehicleId:scope.vehicleId,defectId:uuid(3),description:'Пневматика',status:'open',priority:'urgent',responsibleId:null,dueMs:10,overdue:true,lastEventAtMs:5,version:1,roadworthiness:'not_assessed'};
const page={scope,after:null,items:[item],nextAfter:null};
test('decode list and filter without implying global coverage',()=>{
  const decoded=decodeDefectPage(page,scope,null)!;
  assert.equal(decoded.items.length,1);
  assert.equal(filterDefectPage(decoded.items,{status:'all',priority:'urgent',overdue:true,query:'ПНЕВ'}).length,1);
  assert.equal(filterDefectPage(decoded.items,{status:'resolved',priority:'all',overdue:false,query:''}).length,0);
});
test('foreign scope, duplicates, malformed status and cursor are rejected',()=>{
  assert.equal(decodeDefectPage({...page,scope:{...scope,organizationId:uuid(5)}},scope,null),null);
  assert.equal(decodeDefectPage({...page,items:[item,item]},scope,null),null);
  assert.equal(decodeDefectPage({...page,items:[{...item,status:'unknown'}]},scope,null),null);
  assert.equal(decodeDefectPage({...page,nextAfter:item.defectId},scope,null),null);
});
test('detail requires matching scope and complete ordered history',()=>{
  const detail={scope:{...scope,defectId:item.defectId},version:1,defect:{...item,history:[{kind:'reported',atMs:5,description:item.description}]}};
  assert.equal(decodeDefectDetail(detail,scope,item.defectId)?.history.length,1);
  assert.equal(decodeDefectDetail(detail,scope,uuid(4)),null);
  assert.equal(decodeDefectDetail({...detail,version:2},scope,item.defectId),null);
});
