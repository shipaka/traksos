import test from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
import {config} from '../src/config.ts';
import {observeStaffQueue,sourcesForRole,STAFF_SOURCES} from '../src/services/ownerUnifiedStaffOverview.ts';
import {registerOwnerUnifiedStaffOverview} from '../src/http/ownerUnifiedStaffOverviewRoutes.ts';
const policy={enabled:true,sources:{disputes:true,support:true,verification:true,paymentReview:true,invoiceReview:true}};
test('moderator source selection never includes finance, even when enabled for owner',()=>{
  assert.deepEqual(sourcesForRole('moderator',policy),['disputes','support','verification']);
  assert.deepEqual(sourcesForRole('admin',policy),STAFF_SOURCES);
  assert.deepEqual(sourcesForRole('admin',{...policy,enabled:false}),[]);
});
test('bounded observations distinguish unavailable, partial and genuinely empty observed slice',()=>{
  assert.deepEqual(observeStaffQueue('support',{items:[],coverage:'registered_support_tickets_only',truncated:false}),{coverage:'observed',observedCount:0});
  assert.deepEqual(observeStaffQueue('support',{items:[{private:'never return'}],coverage:'registered_support_tickets_only',truncated:true}),{coverage:'partial',observedCount:1});
  assert.deepEqual(observeStaffQueue('invoiceReview',{items:[],coverage:'partial',sourceScanTruncated:false}),{coverage:'partial',observedCount:0});
  assert.deepEqual(observeStaffQueue('disputes',{items:[],coverage:'unavailable'}),{coverage:'unavailable',observedCount:null});
  assert.deepEqual(observeStaffQueue('disputes',{items:Array(31).fill(null),coverage:'registered_disputes_only'}),{coverage:'unavailable',observedCount:null});
});
test('independent default-off routes and distinct role gates',()=>{
  const r=new Router();registerOwnerUnifiedStaffOverview(r,{driver:'pg'} as Db);
  assert.ok(r.match('GET','/api/mod/owner-attention/overview/capability'));
  assert.equal(r.match('GET','/api/admin/owner-attention/overview'),null);
  const enabled=new Router();registerOwnerUnifiedStaffOverview(enabled,{driver:'pg'} as Db,policy);
  if(config.sandboxInstance){assert.equal(enabled.match('GET','/api/admin/owner-attention/overview'),null);return;}
  assert.deepEqual(enabled.match('GET','/api/admin/owner-attention/overview')?.route.auth,['admin']);
  assert.deepEqual(enabled.match('GET','/api/mod/owner-attention/overview')?.route.auth,['moderator']);
  assert.equal(enabled.match('POST','/api/admin/owner-attention/overview'),null);
});
