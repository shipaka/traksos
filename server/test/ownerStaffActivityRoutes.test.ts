import test from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import {config} from '../src/config.ts';
import type {Db} from '../src/db/index.ts';
import {registerOwnerStaffActivity} from '../src/http/ownerStaffActivityRoutes.ts';
import {projectStaffActivity} from '../src/domain/ownerStaffActivity.ts';
import {decodeStaffActivity,elapsed} from '../../web/src/screens/ownerStaffActivityView.ts';
const base='/api/admin/owner-attention/staff-activity',start='2026-11-01',end='2026-12-01';
const w={startMs:Date.parse(start),endMs:Date.parse(end)};
test('disabled report route absent; owner only when enabled',()=>{
  const r=new Router();registerOwnerStaffActivity(r,{driver:'pg'} as Db);
  assert.ok(r.match('GET',base+'/availability'));assert.equal(r.match('POST',base+'/report'),null);
  const a=new Router();registerOwnerStaffActivity(a,{driver:'pg'} as Db,true);
  if(config.sandboxInstance)return;
  assert.deepEqual(a.match('POST',base+'/report')?.route.auth,['admin']);
  assert.equal(a.match('POST','/api/mod/owner-attention/staff-activity/report'),null);
});
test('strict date fields and calendar validation before reading',async()=>{
  if(config.sandboxInstance)return;
  const r=new Router();registerOwnerStaffActivity(r,{driver:'pg'} as Db,true);
  const h=r.match('POST',base+'/report')!.route.handler;
  for(const body of [{startDay:'2026-02-30',endDayExclusive:end},{startDay:start,endDayExclusive:end,actorId:'x'}])
    await assert.rejects(async()=>h({body,query:new URLSearchParams()}),{status:400});
});
test('empty source is retained observation, decoder rejects inconsistent or wrong-period report',()=>{
  const r=projectStaffActivity(w,{replies:[],decisions:[],repliesTruncated:false,decisionsTruncated:false});
  assert.equal(decodeStaffActivity(r,start,end).employees.length,0);
  assert.throws(()=>decodeStaffActivity({...r,qualityScore:100},start,end));
  assert.throws(()=>decodeStaffActivity(r,'2026-11-02',end));
  assert.throws(()=>decodeStaffActivity({...r,sources:{...r.sources,support:{...r.sources.support,scanned:1}}},start,end));
  assert.equal(elapsed(null),'—');
});
