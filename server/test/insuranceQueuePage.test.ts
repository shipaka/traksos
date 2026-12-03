import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeInsuranceQueuePage,insuranceQueuePath,queueCount} from '../../web/src/insuranceQueuePage.ts';
const item={id:'a0000000-0000-4000-8000-000000000001',kind:'insurance',status:'sent_to_partner',insurance_stage:'received',brand:'DAF',model:'XF',plate:null,comment:null,staff_note:null,policy_expires_on:null,created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'};
const fixture={active:2,history:35,action:1,working:1,newRequests:1,issued:35,stages:{received:1,preparing:1},items:[item],page:1,pageSize:30};
test('queue filter uses server groups and complete search-scoped counts',()=>{
 const d=decodeInsuranceQueuePage(fixture,'action',1);
 assert.equal(queueCount(d,'all'),37);assert.equal(queueCount(d,'closed'),35);
 const path=new URL(insuranceQueuePath('active',2,' А% '),'http://localhost');
 assert.equal(path.searchParams.get('view'),'working');assert.equal(path.searchParams.get('q'),'А%');
 assert.equal(path.searchParams.get('page'),'2');
});
test('queue rejects mismatched scope, page counts, foreign kind and invalid grouping',()=>{
 for(const bad of [{...fixture,active:3},{...fixture,page:2},{...fixture,items:[]},
   {...fixture,items:[{...item,kind:'inspection'}]},{...fixture,items:[{...item,insurance_stage:'preparing'}]},
   {...fixture,stages:{received:1}},{...fixture,items:[{...item,created_at:'invalid'}]}])
   assert.throws(()=>decodeInsuranceQueuePage(bad,'action',1));
});
test('empty out-of-range history page is not evidence that the whole registry is empty',()=>{
 const d=decodeInsuranceQueuePage({...fixture,page:3,items:[]},'closed',3);
 assert.equal(queueCount(d,'closed'),35);
});

test('chat registry can reach old assigned cases using all and history pages',()=>{
 const old={...item,status:'completed',insurance_stage:'policy_sent'};
 const result=decodeInsuranceQueuePage({...fixture,history:1,issued:1,items:[old]},'closed',1);
 assert.equal(result.items[0].id,old.id);
 assert.equal(new URL(insuranceQueuePath('closed',1,'DAF'),'http://localhost').searchParams.get('view'),'history');
});
