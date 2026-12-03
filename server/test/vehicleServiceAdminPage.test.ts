import {test} from 'node:test';
import assert from 'node:assert/strict';
import {adminVehicleQueuePath,decodeAdminVehicleQueuePage} from '../../web/src/insuranceQueuePage.ts';
const id='a0000000-0000-4000-8000-000000000001';
const row={id,kind:'inspection',status:'completed',insurance_stage:null,brand:'DAF',model:'XF',plate:null,comment:null,staff_note:null,policy_expires_on:null,created_at:'2026-01-01T00:00:00Z',updated_at:'2026-01-01T00:00:00Z',assigned_to:id,has_partner_accrual:true,insurance_details:{private:'not needed'}};
const fixture={active:3,history:1,items:[row],page:1,pageSize:30};
test('administrative history page keeps ledger flags but strips unused fields',()=>{
 const d=decodeAdminVehicleQueuePage(fixture,'inspection','history',1);
 assert.equal(d.items[0].has_partner_accrual,true);assert.equal(d.items[0].assigned_to,id);
 assert.equal('insurance_details' in d.items[0],false);
 assert.equal(d.active,3);assert.equal(d.history,1);
});
test('reject invalid kind, state, assignment, finance evidence and page',()=>{
 for(const bad of [{...fixture,items:[{...row,kind:'insurance'}]},
   {...fixture,items:[{...row,status:'sent_to_partner'}]},
   {...fixture,items:[{...row,assigned_to:'not-a-uuid'}]},
   {...fixture,items:[{...row,has_partner_accrual:'true'}]},
   {...fixture,items:[]},{...fixture,page:2}]){
    assert.throws(()=>decodeAdminVehicleQueuePage(bad,'inspection','history',1));
 }
});
test('out-of-range page retains count and literal query',()=>{
 assert.equal(decodeAdminVehicleQueuePage({...fixture,items:[],page:2},'inspection','history',2).history,1);
 const url=new URL(adminVehicleQueuePath('inspection','history',2,' А% '),'http://localhost');
 assert.equal(url.searchParams.get('q'),'А%');assert.equal(url.searchParams.get('kind'),'inspection');
 assert.equal(url.searchParams.get('view'),'history');assert.equal(url.searchParams.get('page'),'2');
});
